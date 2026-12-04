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
