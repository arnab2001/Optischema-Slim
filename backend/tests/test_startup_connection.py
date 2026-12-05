import pytest


@pytest.mark.asyncio
async def test_configured_connection_retries_until_postgres_accepts():
    """An always-on instance can start before its database. It must keep trying."""
    from main import connect_configured_database

    results = [(False, "refused"), (False, "refused"), (False, "refused"), (True, None)]
    calls, delays = [], []

    async def connect(url):
        calls.append(url)
        return results[len(calls) - 1]

    async def sleep(seconds):
        delays.append(seconds)

    await connect_configured_database("postgresql://db/app", connect=connect, sleep=sleep, max_delay=3)
    assert calls == ["postgresql://db/app"] * 4
    assert delays == [1, 2, 3]


@pytest.mark.asyncio
async def test_configured_connection_stops_after_success():
    from main import connect_configured_database

    calls = []

    async def connect(url):
        calls.append(url)
        return True, None

    async def sleep(seconds):
        raise AssertionError("no retry expected")

    await connect_configured_database("postgresql://db/app", connect=connect, sleep=sleep)
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_background_retry_waits_before_its_first_attempt():
    """Startup already tried once, so the background task backs off first."""
    from main import connect_configured_database

    events = []

    async def connect(url):
        events.append("connect")
        return True, None

    async def sleep(seconds):
        events.append(seconds)

    await connect_configured_database("postgresql://db/app", connect=connect, sleep=sleep, wait_first=True)
    assert events == [1, "connect"]


@pytest.mark.asyncio
async def test_a_users_connection_stops_the_startup_retry(monkeypatch):
    """The retry must not later replace a connection the user chose in the UI."""
    import main
    from connection_manager import ConnectionManager

    manager = ConnectionManager()
    monkeypatch.setattr(main, "connection_manager", manager)
    attempts = []

    async def fake_connect(self, connection_string):
        attempts.append(connection_string)
        if connection_string == "postgresql://chosen/app":
            self._pool, self._config = object(), {"connection_string": connection_string}
            return True, None
        return False, "refused"

    monkeypatch.setattr(ConnectionManager, "_connect", fake_connect)

    async def sleep(seconds):
        if len(attempts) == 1:  # while the retry waits, the user connects elsewhere
            assert await manager.connect("postgresql://chosen/app") == (True, None)

    import asyncio
    await asyncio.wait_for(main.connect_configured_database("postgresql://configured/app", sleep=sleep), timeout=5)
    assert attempts == ["postgresql://configured/app", "postgresql://chosen/app"]
    assert manager.get_connection_config()["connection_string"] == "postgresql://chosen/app"


@pytest.mark.asyncio
async def test_connect_refuses_a_stale_generation():
    from connection_manager import ConnectionManager

    manager = ConnectionManager()
    generation = manager.generation
    await manager.disconnect()  # any user action moves the generation on
    assert await manager.connect("postgresql://configured/app", only_if_generation=generation) == (False, None)


def test_liveness_does_not_touch_the_database(monkeypatch):
    from fastapi.testclient import TestClient
    import main

    async def stalled():
        raise AssertionError("liveness must not check the database")

    monkeypatch.setattr(main.connection_manager, "check_connection_health", stalled)
    response = TestClient(main.app).get("/api/health/live")
    assert response.status_code == 200 and response.json() == {"status": "alive"}
