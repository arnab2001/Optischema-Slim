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

@pytest.mark.parametrize("before,after,status,pct", [(120,45,"Improvement",-62.5), (45,120,"Regression",166.67), (45,45,"No observed change",0), (0,45,"Regression",None)])
def test_observed_change(before, after, status, pct):
    from services.outcomes import compare
    def rows(t, ms):
        return [dict(at=t+i, calls=c, execution_ms=c*ms, epoch="epoch", member="member", reason=None)
                for i,c in [(0,0),(1,1),(2,10)]]
    result = compare(rows(0,before), rows(4,after), (0,2), (4,6), 1)
    assert result["status"] == status
    assert result["difference_ms"] == after-before
    assert (round(result["difference_pct"], 2) if result["difference_pct"] is not None else None) == pct

@pytest.mark.parametrize("case,reason", [("missing","missing"), ("restart","epoch"), ("reset","reset"), ("idle","Zero calls"), ("gap","gap"), ("short","two samples")])
def test_inconclusive_evidence(case, reason):
    from services.outcomes import summarize
    left = dict(at=1, calls=10, execution_ms=10, epoch="a", member="m", reason=None)
    right = dict(left, at=2, calls=20, execution_ms=20)
    changes = dict(missing={"reason":"Statement missing"}, restart={"epoch":"b"}, reset={"calls":1},
                   idle={"calls":10, "execution_ms":10}, gap={"at":10}, short={})
    right.update(changes[case])
    rows = [left] if case == "short" else [left,right]
    result = summarize(rows, (1,right["at"]), 1)
    assert reason in result["reason"]
    assert result["mean_ms"] is None
