import sqlite3
from contextlib import asynccontextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import storage
from connection_manager import connection_manager
from services import load_sampler as load
from routers.metrics import router


def test_buckets_average_zero_ticks_gaps_and_order():
    ticks = [dict(at=1), dict(at=11), dict(at=31)]
    rows = [dict(at=1, wait_event="CPU", sessions=2),
            dict(at=1, wait_event="Lock", sessions=4)]
    result = load.bucket_samples(ticks, rows, window=900, now=900)
    assert [s["key"] for s in result["series"]] == ["Lock", "CPU"]
    assert result["buckets"][0] == dict(start=0, samples=2, aas={"Lock": 2, "CPU": 1}, peak=6)
    assert result["buckets"][1] == dict(start=15, samples=0, aas=None, peak=None)
    assert result["buckets"][2]["aas"] == {"Lock": 0, "CPU": 0}
    assert result["latest"] == {}
    assert len(result["buckets"]) == 61


@pytest.mark.parametrize("window", [900, 3600, 21600, 86400])
def test_bucket_sizes(window):
    result = load.bucket_samples([], [], window, now=100000)
    assert result["bucket_seconds"] == window // 60
    assert all(b["aas"] is None for b in result["buckets"])


def test_window_validation_and_disconnected(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    monkeypatch.setattr(connection_manager, "_pool", None)
    with TestClient(app) as client:
        assert client.get("/api/metrics/load?window=42").status_code == 422
        assert client.get("/api/metrics/load?window=no").status_code == 422
        for window in (900, 3600, 21600, 86400):
            assert client.get(f"/api/metrics/load?window={window}").status_code == 409


class Pool:
    def __init__(self):
        self.rows = [dict(wait_event="CPU", query_id=None, query="select 1", usename="user", client="local", application="app", datname="db", backend_type="client backend", sessions=2)]
        self.metadata_calls = 0
        self.swap = False

    @asynccontextmanager
    async def acquire(self, **kwargs):
        yield self

    async def fetchrow(self, query, **kwargs):
        self.metadata_calls += 1
        return dict(reads_all_sessions=False, max_connections=100, server_version_num=130000)

    async def fetch(self, query, **kwargs):
        assert "backend_type IN ('client backend', 'parallel worker', 'autovacuum worker')" in query
        assert "datname =" not in query
        assert "pid <> pg_backend_pid()" in query
        if self.swap:
            connection_manager.generation += 1
        return self.rows


@pytest.mark.asyncio
async def test_sampler_storage_zero_ticks_and_generation(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    pool = Pool()
    monkeypatch.setattr(connection_manager, "_pool", pool)
    monkeypatch.setattr(connection_manager, "generation", 1)
    monkeypatch.setattr(load, "target_id", lambda p: "target")
    sampler = load.LoadSampler()
    await sampler.sample()
    pool.rows = []
    await sampler.sample()
    assert pool.metadata_calls == 1
    assert sampler.metadata(pool, 1) == dict(reads_all_sessions=False, max_connections=100)
    pool.swap = True
    await sampler.sample()
    assert sampler.metadata(pool, 2) == dict(reads_all_sessions=None, max_connections=None)
    with sqlite3.connect(storage.DB_PATH) as db:
        assert db.execute("SELECT wait_event,sessions FROM load_activity").fetchall() == [("CPU", 2)]
        assert db.execute("SELECT count(*) FROM load_ticks").fetchone() == (2,)
    pool.swap = False
    await sampler.sample()
    assert pool.metadata_calls == 2


@pytest.mark.parametrize("value,expected", [(-1, 1), (0, 1), (10, 10), (400, 300)])
def test_interval_clamped(value, expected):
    from config import Settings
    assert Settings(load_sample_interval=value).load_sample_interval == expected


@pytest.mark.asyncio
async def test_read_load_isolates_targets_and_prunes_both_tables(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    now = load.RETENTION_SECONDS + 1000
    with sqlite3.connect(storage.DB_PATH) as db:
        db.executemany("INSERT INTO load_ticks VALUES (?, ?, 10)",
                       [("a", now - 10), ("b", now - 10), ("a", 1)])
        db.executemany("INSERT INTO load_activity VALUES (?, ?, 'CPU', 'q:1', 'user', 'local', 'app', 'db', 'client backend', ?)",
                       [("a", now - 10, 2), ("b", now - 10, 99), ("a", 1, 1)])
    await load.prune_samples(now)
    result = await load.read_load("a", 900, now)
    assert result["latest"] == {"CPU": 2}
    assert result["latest_at"] == now - 10
    assert sum(b["samples"] for b in result["buckets"]) == 1
    with sqlite3.connect(storage.DB_PATH) as db:
        assert db.execute("SELECT count(*) FROM load_ticks").fetchone() == (2,)
        assert db.execute("SELECT count(*) FROM load_activity").fetchone() == (2,)


@pytest.mark.asyncio
async def test_missing_identity_skips_sampling(tmp_path, monkeypatch):
    pool = Pool()
    monkeypatch.setattr(connection_manager, "_pool", pool)
    monkeypatch.setattr(load, "target_id", lambda p: None)
    await load.LoadSampler().sample()
    assert pool.metadata_calls == 0


@pytest.mark.asyncio
async def test_endpoint_success_and_connection_switch(tmp_path, monkeypatch):
    from routers.metrics import get_load
    from fastapi import HTTPException
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    pool = Pool()
    monkeypatch.setattr(connection_manager, "_pool", pool)
    monkeypatch.setattr(connection_manager, "generation", 1)
    monkeypatch.setattr("routers.metrics.target_id", lambda p: "target")
    monkeypatch.setattr(load, "target_id", lambda p: "target")
    sampler = load.LoadSampler()
    monkeypatch.setattr(load, "sampler", sampler)
    await sampler.sample()
    result = await get_load(3600)
    assert result["target"] == "target"
    assert result["latest"] == {"CPU": 2}
    assert result["max_connections"] == 100
    assert result["reads_all_sessions"] is False
    original = load.read_load

    async def switch(*args):
        result = await original(*args)
        connection_manager.generation += 1
        return result

    monkeypatch.setattr(load, "read_load", switch)
    with pytest.raises(HTTPException) as error:
        await get_load(3600)
    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_loop_throttles_warnings_retries_and_cancels(monkeypatch, caplog):
    import asyncio
    from unittest.mock import AsyncMock
    times = iter([0, 0, 10, 10, 60, 60])
    from types import SimpleNamespace
    monkeypatch.setattr(load, "time", SimpleNamespace(monotonic=lambda: next(times), time=lambda: 1000))
    monkeypatch.setattr(load, "prune_samples", AsyncMock())
    monkeypatch.setattr(load.sampler, "sample", AsyncMock(side_effect=RuntimeError("failed")))
    sleeps = 0

    async def sleep(delay):
        nonlocal sleeps
        sleeps += 1
        if sleeps == 3:
            raise asyncio.CancelledError

    monkeypatch.setattr(load.asyncio, "sleep", sleep)
    with pytest.raises(asyncio.CancelledError):
        await load.sampling_loop()
    assert load.sampler.sample.await_count == 3
    assert load.prune_samples.await_count == 1
    assert len([r for r in caplog.records if "load sampling failed" in r.message]) == 2
