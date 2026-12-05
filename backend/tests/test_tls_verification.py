"""Certificate verification: clear messages for TLS failures, and saved connections
that keep sslmode and sslrootcert instead of downgrading to sslmode=require.

The tests marked `live` start PostgreSQL with TLS in Docker. They run only with
OPTISCHEMA_TLS_TEST=1 (CI sets it); the rest run everywhere."""
import os
import shutil
import ssl
import subprocess
import time
import uuid

import asyncpg
import pytest

import storage
from connection_manager import ConnectionManager, describe_connection_error

DSN = "postgresql://u:p@db.example.com:5432/app?sslmode=verify-full&sslrootcert=/certs/ca.pem"


def verification_error(code, message):
    error = ssl.SSLCertVerificationError(1, f"[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: {message}")
    error.verify_code, error.verify_message = code, message
    return error


def test_hostname_mismatch_names_the_host():
    message = describe_connection_error(
        verification_error(62, "Hostname mismatch, certificate is not valid for 'db.example.com'."), DSN)
    assert "not valid for db.example.com" in message
    assert "verify-ca" in message


def test_ip_address_mismatch_names_the_address():
    dsn = DSN.replace("db.example.com", "10.0.0.5")
    message = describe_connection_error(
        verification_error(64, "IP address mismatch, certificate is not valid for '10.0.0.5'."), dsn)
    assert "not valid for 10.0.0.5" in message


@pytest.mark.parametrize("code", [2, 18, 19, 20, 21])
def test_untrusted_issuer_points_at_sslrootcert(code):
    message = describe_connection_error(verification_error(code, "unable to get local issuer certificate"), DSN)
    assert "not signed by a certificate authority in sslrootcert" in message
    assert "/certs/ca.pem" in message


def test_expired_certificate():
    assert "expired" in describe_connection_error(verification_error(10, "certificate has expired"), DSN)


def test_missing_ca_file_is_not_reported_as_unreachable():
    message = describe_connection_error(FileNotFoundError(2, "No such file or directory"), DSN)
    assert "/certs/ca.pem" in message
    assert "could not reach" not in message


def test_verify_full_without_root_certificate():
    error = asyncpg.exceptions.ClientConfigurationError(
        'root certificate file "/home/app/.postgresql/root.crt" does not exist or cannot be accessed')
    message = describe_connection_error(error, DSN.split("&")[0])
    assert "sslrootcert" in message


def test_malformed_url_still_gets_a_message():
    """urlparse raises on unbalanced IPv6 brackets; that must not escape as a server error."""
    message = describe_connection_error(OSError("refused"), "postgresql://u:p@[::1:5432/app")
    assert message.startswith("The OptiSchema server could not reach PostgreSQL")


@pytest.mark.asyncio
async def test_connecting_with_a_malformed_url_returns_an_error():
    ok, message = await ConnectionManager()._connect("postgresql://u:p@[::1:5432/app")
    assert ok is False and message


def test_other_tls_failures_keep_the_general_message():
    message = describe_connection_error(ssl.SSLError(1, "wrong version number"), DSN)
    assert message.startswith("TLS negotiation failed")


@pytest.mark.parametrize("mode,expected", [
    ("disable", False), ("prefer", True), ("require", True), ("verify-ca", True), ("verify-full", True)])
def test_parsed_config_reports_tls_and_mode(mode, expected):
    config = ConnectionManager()._parse_connection_string(f"postgresql://u:p@h:5432/d?sslmode={mode}&sslrootcert=/c.pem")
    assert config["ssl"] is expected
    assert config["sslmode"] == mode
    assert config["sslrootcert"] == "/c.pem"


@pytest.mark.asyncio
async def test_saved_connection_keeps_verification_settings(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    connection_id = await storage.save_connection(
        "rds", "db.example.com", "5432", "app", "monitor", "secret", ssl=True,
        sslmode="verify-full", sslrootcert="/certs/ca.pem")
    saved = await storage.get_connection_with_password(connection_id)
    assert (saved["sslmode"], saved["sslrootcert"]) == ("verify-full", "/certs/ca.pem")


@pytest.mark.asyncio
async def test_switching_to_a_saved_connection_keeps_verify_full(tmp_path, monkeypatch):
    from routers import connection as router
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    connection_id = await storage.save_connection(
        "rds", "db.example.com", "5432", "app", "monitor", "s3cret/+", ssl=True,
        sslmode="verify-full", sslrootcert="/certs/rds ca.pem")
    seen = []

    async def connect(dsn, prefer_workload=False):
        seen.append(dsn)
        return True, None

    monkeypatch.setattr(router.connection_manager, "connect", connect)
    await router.switch_to_saved_connection(connection_id)
    dsn = seen[0]
    assert "sslmode=verify-full" in dsn and "sslmode=require" not in dsn
    assert "sslrootcert=%2Fcerts%2Frds+ca.pem" in dsn or "sslrootcert=/certs/rds%20ca.pem" in dsn


@pytest.mark.asyncio
async def test_saving_the_current_connection_copies_its_verification_settings(tmp_path, monkeypatch):
    from routers import connection as router
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    monkeypatch.setattr(router.connection_manager, "get_connection_config", lambda: {
        "connection_string": "postgresql://monitor:secret@db.example.com:5432/app?sslmode=verify-full&sslrootcert=/certs/ca.pem",
        "host": "db.example.com", "port": "5432", "database": "app", "username": "monitor"})
    result = await router.save_current_connection(router.SaveConnectionRequest(
        name="rds", host="db.example.com", port="5432", database="app", username="monitor", password="", ssl=True))
    saved = await storage.get_connection_with_password(result["connection_id"])
    assert (saved["sslmode"], saved["sslrootcert"]) == ("verify-full", "/certs/ca.pem")


def test_unknown_sslmode_is_rejected():
    from pydantic import ValidationError
    from routers.connection import SaveConnectionRequest
    with pytest.raises(ValidationError):
        SaveConnectionRequest(name="x", host="h", port="5432", database="d", username="u", password="p", sslmode="verify-everything")


# --- Live checks against PostgreSQL with TLS -----------------------------------------

live = pytest.mark.skipif(os.environ.get("OPTISCHEMA_TLS_TEST") != "1" or not shutil.which("docker"),
                          reason="set OPTISCHEMA_TLS_TEST=1 with Docker available")
PG_IMAGE = os.environ.get("PG_IMAGE", "postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328")


def openssl(*args, cwd):
    subprocess.run(["openssl", *args], cwd=cwd, check=True, capture_output=True)


@pytest.fixture(scope="module")
def tls_server(tmp_path_factory):
    """PostgreSQL whose certificate names db.internal and localhost, signed by a test CA."""
    certs = tmp_path_factory.mktemp("certs")
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.crt",
            "-days", "2", "-subj", "/CN=OptiSchema Test CA", cwd=certs)
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "other-ca.key", "-out", "other-ca.crt",
            "-days", "2", "-subj", "/CN=Unrelated CA", cwd=certs)
    openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "server.key", "-out", "server.csr",
            "-subj", "/CN=db.internal", cwd=certs)
    (certs / "ext.cnf").write_text("subjectAltName=DNS:db.internal,DNS:localhost\n")
    openssl("x509", "-req", "-in", "server.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial",
            "-out", "server.crt", "-days", "2", "-extfile", "ext.cnf", cwd=certs)
    for name in ("server.crt", "server.key"):
        os.chmod(certs / name, 0o644)  # readable inside the container; copied and locked down there
    name = f"optischema-tls-{uuid.uuid4().hex[:8]}"
    subprocess.run([
        "docker", "run", "-d", "--name", name, "-p", "127.0.0.1::5432", "-v", f"{certs}:/certs:ro",
        "-e", "POSTGRES_PASSWORD=tls-test-only", PG_IMAGE, "bash", "-c",
        "cp /certs/server.crt /certs/server.key /tmp/ && chown postgres /tmp/server.* && chmod 600 /tmp/server.key"
        " && exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/server.crt -c ssl_key_file=/tmp/server.key",
    ], check=True, capture_output=True)
    try:
        port = subprocess.run(["docker", "port", name, "5432/tcp"], check=True, capture_output=True,
                              text=True).stdout.split(":")[-1].strip()
        for _ in range(60):
            ready = subprocess.run(["docker", "exec", name, "pg_isready", "-q", "-h", "127.0.0.1", "-U", "postgres"])
            if ready.returncode == 0:
                break
            time.sleep(1)
        time.sleep(1)  # the entrypoint restarts the server once after initdb
        yield {"port": port, "certs": certs}
    finally:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True)


def live_dsn(server, host, mode="verify-full", ca="ca.crt"):
    return (f"postgresql://postgres:tls-test-only@{host}:{server['port']}/postgres"
            f"?sslmode={mode}&sslrootcert={server['certs'] / ca}")


async def try_connect(dsn):
    manager = ConnectionManager()
    for _ in range(10):  # tolerate the entrypoint's restart after initdb
        ok, message = await manager._connect(dsn)
        if ok or "could not reach" not in (message or ""):
            break
        time.sleep(1)
    if ok:
        async with manager._pool.acquire() as conn:
            tls = await conn.fetchval("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
        await manager.disconnect()
        return True, tls
    return False, message


@live
@pytest.mark.asyncio
async def test_live_correct_ca_and_hostname_succeeds(tls_server):
    assert await try_connect(live_dsn(tls_server, "localhost")) == (True, True)


@live
@pytest.mark.asyncio
async def test_live_hostname_mismatch_names_the_address(tls_server):
    ok, message = await try_connect(live_dsn(tls_server, "127.0.0.1"))
    assert not ok
    assert "not valid for 127.0.0.1" in message


@live
@pytest.mark.asyncio
async def test_live_verify_ca_accepts_the_address(tls_server):
    assert await try_connect(live_dsn(tls_server, "127.0.0.1", mode="verify-ca")) == (True, True)


@live
@pytest.mark.asyncio
async def test_live_wrong_ca_is_untrusted(tls_server):
    ok, message = await try_connect(live_dsn(tls_server, "localhost", ca="other-ca.crt"))
    assert not ok
    assert "not signed by a certificate authority in sslrootcert" in message


@live
@pytest.mark.asyncio
async def test_live_missing_ca_file_is_named(tls_server):
    ok, message = await try_connect(live_dsn(tls_server, "localhost", ca="missing.crt"))
    assert not ok
    assert "missing.crt" in message
