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
    sample = (1, 100, "member", "epoch", 0, 0, None)
    await store_samples([sample, sample])
    async with aiosqlite.connect(storage.DB_PATH) as db:
        assert await (await db.execute("SELECT count(*) FROM query_samples")).fetchone() == (1,)

def test_invalid_change_window():
    from routers.tracking import Change
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        Change(reference="migration", deployed=100, before_start=1, before_end=101, after_start=102, after_end=104)
