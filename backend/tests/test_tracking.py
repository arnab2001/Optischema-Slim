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
