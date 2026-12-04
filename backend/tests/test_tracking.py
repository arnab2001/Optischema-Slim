import pytest
import storage
from services.tracking import save_track

@pytest.mark.asyncio
async def test_target_identity_and_retry(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    first = await save_track("primary/db-a", "17", 10, True)
    assert await save_track("primary/db-a", "17", 10, True) == first
    assert await save_track("primary/db-b", "17", 10, True) != first

@pytest.mark.asyncio
async def test_duplicate_sample(tmp_path, monkeypatch):
    from services.collector import store_samples
    import aiosqlite
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    track_id = await save_track("target", "17", 10, True)
    sample = (track_id, 100, "member", "epoch", 0, 0, None, 30, track_id, 0)
    await store_samples([sample, sample])
    async with aiosqlite.connect(storage.DB_PATH) as db:
        assert await (await db.execute("SELECT count(*) FROM query_samples")).fetchone() == (1,)

def test_invalid_change_window():
    from routers.tracking import Change
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        Change(reference="migration", deployed=100, before_start=1, before_end=101, after_start=102, after_end=104)

@pytest.mark.parametrize("before,after,status,pct", [(120,45,"Improvement",-62.5), (45,120,"Regression",166.67), (45,45,"No observed change",0), (0,45,"Regression",None)])
def test_observed_change(before, after, status, pct):
    from services.outcomes import compare
    def rows(t, ms, start_calls=0, start_ms=0):
        return [dict(at=t+i, calls=start_calls+c, execution_ms=start_ms+c*ms, epoch="epoch", member="member", reason=None, cadence_seconds=1)
                for i,c in [(0,0),(1,1),(2,10)]]
    result = compare(rows(0,before), rows(4,after, 10, 10*before), (0,2), (4,6))
    assert result["status"] == status
    assert result["difference_ms"] == after-before
    assert (round(result["difference_pct"], 2) if result["difference_pct"] is not None else None) == pct

@pytest.mark.parametrize("case,reason", [("missing","missing"), ("restart","epoch"), ("reset","reset"), ("idle","Zero calls"), ("gap","gap"), ("short","two samples")])
def test_inconclusive_evidence(case, reason):
    from services.outcomes import summarize
    left = dict(at=1, calls=10, execution_ms=10, epoch="a", member="m", reason=None, cadence_seconds=1)
    right = dict(left, at=2, calls=20, execution_ms=20)
    changes = dict(missing={"reason":"Statement missing"}, restart={"epoch":"b"}, reset={"calls":1},
                   idle={"calls":10, "execution_ms":10}, gap={"at":10}, short={})
    right.update(changes[case])
    rows = [left] if case == "short" else [left,right]
    result = summarize(rows, (1,right["at"]))
    assert reason in result["reason"]
    assert result["mean_ms"] is None


@pytest.mark.parametrize("reset_calls,reset_ms", [(1, 4201), (101, 4.2), (1, 4.2)])
def test_compare_rejects_counter_drop_between_windows(reset_calls, reset_ms):
    from services.outcomes import compare

    def sample(at, calls, ms):
        return dict(at=at, calls=calls, execution_ms=ms, member="pg", epoch="same",
                    cadence_seconds=30, reason=None)

    before = [sample(0, 0, 0), sample(30, 100, 4200)]
    after = [sample(60, reset_calls, reset_ms), sample(90, reset_calls + 1, reset_ms + 4.2)]
    result = compare(before, after, (0, 30), (60, 90))
    assert result["status"] == "Inconclusive"
    assert result["reason"] == "Between baseline and comparison: Statement counters reset."
    assert result["difference_pct"] is None


def test_sample_coverage_uses_stored_cadence():
    from services.outcomes import summarize

    start = dict(at=0, calls=0, execution_ms=0, member="pg", epoch="same",
                 cadence_seconds=30, reason=None)
    end = dict(start, at=30, calls=10, execution_ms=100)
    assert summarize([start, end], (0, 30))["mean_ms"] == 10
    end["cadence_seconds"] = None
    assert "cadence was not recorded" in summarize([start, end], (0, 30))["reason"]


@pytest.mark.asyncio
async def test_migrate_existing_sample_history(tmp_path, monkeypatch):
    import sqlite3

    path = str(tmp_path / "legacy.sqlite")
    monkeypatch.setattr(storage, "DB_PATH", path)
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE query_samples (track_id, at, member, epoch, calls, execution_ms, reason)")
        db.execute("INSERT INTO query_samples VALUES (1, 30, 'pg', 'epoch', 10, 10, NULL)")
    await storage.init_db()
    await storage.init_db()
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT calls,cadence_seconds FROM query_samples").fetchone() == (10, None)


def test_compare_checks_samples_in_the_warmup_gap():
    from services.outcomes import compare

    def sample(at, calls, ms):
        return dict(at=at, calls=calls, execution_ms=ms, member="pg", epoch="same",
                    cadence_seconds=30, reason=None)

    before = [sample(0, 0, 0), sample(30, 100, 4200)]
    warmup = [sample(60, 1, 4.2)]
    after = [sample(90, 500, 5000), sample(120, 600, 5420)]
    report = compare(before, after, (0, 30), (90, 120), bridge=warmup)
    assert report["status"] == "Inconclusive"
    assert "Statement counters reset" in report["reason"]


@pytest.mark.asyncio
async def test_collection_rejects_old_generation_and_prunes(tmp_path, monkeypatch):
    import aiosqlite
    from services.collector import RETENTION_SECONDS, prune_samples, store_samples

    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    track = await save_track("target", "42", 10, True)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.execute("UPDATE tracked_queries SET generation=2 WHERE id=?", (track,))
        await db.commit()
    await store_samples([
        (track, 200, "member", "epoch", 10, 30, None, 30, track, 0),
        (track, 100, "member", "epoch", 10, 30, None, 30, track, 2),
        (track, 300, "member", "epoch", 20, 40, None, 30, track, 2),
    ])
    await prune_samples(RETENTION_SECONDS + 150)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        rows = await (await db.execute("SELECT at FROM query_samples")).fetchall()
        assert rows == [(300,)]


def test_two_collectors_cannot_own_same_history(tmp_path, monkeypatch):
    from services.collector import collector_ownership

    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    with collector_ownership():
        with pytest.raises(RuntimeError, match="owns this history"):
            with collector_ownership():
                pytest.fail("Second collector acquired the lock")
    with collector_ownership():
        pass


def test_redacted_tracking_preview():
    from services.metric_service import tracking_preview

    assert tracking_preview("SELECT 'secret' FROM orders -- private comment") == "SELECT · orders"
    assert tracking_preview("SET PASSWORD = 'secret'") is None


@pytest.mark.asyncio
async def test_window_samples_after_deployment_are_the_earliest(tmp_path, monkeypatch):
    """Comparison windows start right after warmup, so the bridge to the baseline stays short."""
    from routers.tracking import recent_samples
    from services.collector import store_samples
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    track_id = await save_track("target", "17", 10, True)
    await store_samples([(track_id, at, "m", "e", at, at, None, 30, track_id, 0) for at in (10, 20, 30, 40)])
    assert [r["at"] for r in await recent_samples(track_id, start=15, earliest=True)] == [20, 30]
    assert [r["at"] for r in await recent_samples(track_id, start=15)] == [30, 40]


@pytest.mark.parametrize("site,origin,status", [
    ("cross-site", "https://evil.example", 403), ("same-site", "http://localhost:3000", 403),
    ("same-origin", None, 200), ("same-site", "http://localhost:5173", 200)])
def test_browser_writes_from_other_sites_are_refused(site, origin, status):
    from fastapi.testclient import TestClient
    from main import app
    headers = {"sec-fetch-site": site, **({"origin": origin} if origin else {})}
    response = TestClient(app).post("/api/does-not-exist", headers=headers)
    assert (response.status_code == 403) is (status == 403)


@pytest.mark.asyncio
async def test_fresh_samples_are_not_stale_when_the_app_clock_runs_ahead(monkeypatch):
    """Samples carry the database clock; an app clock 120 s ahead must not make them look stale."""
    import time
    from routers import tracking
    db_now = time.time() - 120
    rows = [dict(at=db_now - 40, calls=10, execution_ms=100.0, epoch='["r", 0, null, null]', member="m", reason=None, cadence_seconds=30),
            dict(at=db_now - 10, calls=20, execution_ms=200.0, epoch='["r", 0, null, null]', member="m", reason=None, cadence_seconds=30)]

    async def fake_track(_):
        return {"generation": 0}

    async def fake_samples(*_args, **_kwargs):
        return rows

    async def fake_now():
        return db_now

    monkeypatch.setattr(tracking, "active_track", fake_track)
    monkeypatch.setattr(tracking, "recent_samples", fake_samples)
    monkeypatch.setattr(tracking, "database_now", fake_now)
    assert (await tracking.tracking_status(1))["state"] == "Ready"


def test_collector_imports_without_fcntl(monkeypatch):
    """Windows has no fcntl; the collector must still import and use msvcrt for its lock."""
    import builtins, importlib, sys, types
    real_import = builtins.__import__

    def no_fcntl(name, *args, **kwargs):
        if name == "fcntl":
            raise ImportError("no fcntl")
        return real_import(name, *args, **kwargs)

    monkeypatch.setitem(sys.modules, "msvcrt", types.SimpleNamespace(LK_NBLCK=2, locking=lambda *a: None))
    monkeypatch.delitem(sys.modules, "services.collector", raising=False)
    monkeypatch.setattr(builtins, "__import__", no_fcntl)
    collector = importlib.import_module("services.collector")
    assert collector.fcntl is None
    monkeypatch.setattr(builtins, "__import__", real_import)
    monkeypatch.delitem(sys.modules, "services.collector", raising=False)


@pytest.mark.asyncio
async def test_startup_removes_the_legacy_plaintext_connection(tmp_path, monkeypatch):
    import aiosqlite
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "history.sqlite"))
    await storage.init_db()
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.execute("INSERT INTO settings(key, value) VALUES('active_connection', 'postgresql://u:secret@h/db')")
        await db.commit()
    await storage.init_db()
    async with aiosqlite.connect(storage.DB_PATH) as db:
        assert await (await db.execute("SELECT count(*) FROM settings WHERE key='active_connection'")).fetchone() == (0,)
