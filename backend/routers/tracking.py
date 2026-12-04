import json
import time
import aiosqlite
import storage
import asyncpg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, FiniteFloat, model_validator

from connection_manager import connection_manager
from services.outcomes import compare, summarize
from services.tracking import IDENTITY_NOTICE, TrackLimitReached, save_track, target_id, target_name, tracks

router = APIRouter(prefix="/api/tracking", tags=["tracking"])


class TrackRequest(BaseModel):
    target: str
    queryid: str = Field(pattern=r"^-?[0-9]{1,19}$")
    userid: int = Field(ge=0, le=4294967295)
    toplevel: bool


@router.get("")
async def list_tracks():
    pool = await connection_manager.get_pool()
    identity = target_id(pool)
    return {"target": identity, "tracks": await tracks(identity) if identity else []}


@router.post("")
async def track(request: TrackRequest):
    pool = await connection_manager.get_pool()
    identity = target_id(pool)
    if pool and not identity:
        raise HTTPException(409, IDENTITY_NOTICE)
    if not pool or identity != request.target:
        raise HTTPException(409, "Connection changed. Refresh the query list.")
    try:
        async with pool.acquire() as conn:
            exists = await conn.fetchval("""
                SELECT EXISTS(SELECT FROM pg_stat_statements
                    WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
                    AND queryid::text=$1 AND userid=$2 AND toplevel=$3)
            """, request.queryid, request.userid, request.toplevel)
            if not exists:
                raise HTTPException(409, "Statement is no longer visible. Refresh the query list.")
    except asyncpg.PostgresError:
        raise HTTPException(409, "Ask your DBA to enable and preload pg_stat_statements 1.9 or later and grant statistics visibility.")
    try:
        track_id = await save_track(request.target, request.queryid, request.userid, request.toplevel)
    except TrackLimitReached:
        raise HTTPException(409, "This database has reached its limit of 50 tracked queries.") from None
    return {"id": track_id}


class Change(BaseModel):
    reference: str = Field(min_length=1, max_length=200)
    deployed: FiniteFloat
    before_start: FiniteFloat | None = None
    before_end: FiniteFloat | None = None
    after_start: FiniteFloat | None = None
    after_end: FiniteFloat | None = None

    @model_validator(mode="after")
    def ordered_windows(self):
        if not self.reference.strip():
            raise ValueError("Enter a deployment reference.")
        bounds = (self.before_start, self.before_end, self.after_start, self.after_end)
        if all(value is None for value in bounds):
            return self
        if any(value is None for value in bounds) or not self.before_start < self.before_end <= self.deployed <= self.after_start < self.after_end:
            raise ValueError("Baseline must end by deployment and comparison must start at or after deployment.")
        return self


async def active_track(track_id):
    pool = await connection_manager.get_pool()
    identity = target_id(pool)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        row = await (await db.execute("SELECT * FROM tracked_queries WHERE id=? AND target=?", (track_id, identity))).fetchone()
    if not row:
        raise HTTPException(404, "Tracked query unavailable on the active connection.")
    return dict(row)


async def recent_samples(track_id, start=None, end=None, earliest=False):
    """Two samples in [start, end], oldest first: the latest two, or the first two with earliest=True."""
    order = "ASC" if earliest else "DESC"
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        rows = await (await db.execute(f"""SELECT * FROM query_samples
            WHERE track_id=? AND at BETWEEN ? AND ? ORDER BY at {order} LIMIT 2""",
            (track_id, start if start is not None else -float("inf"), end if end is not None else float("inf")))).fetchall()
        return rows if earliest else rows[::-1]


async def database_now():
    """Seconds since the epoch on the database clock. Samples are stamped with that clock,
    so their age must be measured with it too; falls back to this machine's clock."""
    pool = await connection_manager.get_pool()
    if pool:
        try:
            async with pool.acquire(timeout=3) as conn:
                return await conn.fetchval("SELECT extract(epoch FROM clock_timestamp())::float8", timeout=3)
        except (asyncpg.PostgresError, OSError, TimeoutError):
            pass
    return time.time()


class TrackingState(BaseModel):
    enabled: bool


@router.put("/{track_id}/state")
async def set_tracking_state(track_id: int, state: TrackingState):
    track = await active_track(track_id)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.execute("""UPDATE tracked_queries SET generation=generation+1
            WHERE id=? AND target=? AND generation % 2=?""",
            (track_id, track["target"], int(state.enabled)))
        await db.commit()
    return {"enabled": state.enabled}


@router.get("/{track_id}/status")
async def tracking_status(track_id: int):
    from services.collector import sample_matches_generation

    track = await active_track(track_id)
    if track["generation"] % 2:
        return {"state": "Paused", "detail": "Earlier evidence is still available.", "last_sample": None}
    rows = await recent_samples(track_id)
    if not rows:
        return {"state": "Collecting", "detail": "Waiting for the first statistics sample.", "last_sample": None}
    latest = rows[-1]
    at = latest["at"]
    if latest["reason"]:
        state, detail = "Unavailable", latest["reason"]
    elif track["generation"] and not sample_matches_generation(latest, track["generation"]):
        state, detail = "Collecting", "Waiting for samples after collection resumed."
    elif latest["cadence_seconds"] and await database_now() - at > 2 * latest["cadence_seconds"]:
        state, detail = "Stale", "No recent samples. Check the database connection and collector."
    else:
        evidence = summarize(rows, (rows[0]["at"], at))
        state = "Collecting" if evidence["reason"] else "Ready"
        detail = evidence["reason"] or "A usable baseline is available."
    return {"state": state, "detail": detail, "last_sample": at}


@router.get("/{track_id}/change")
async def get_change(track_id: int):
    await active_track(track_id)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        row = await (await db.execute("SELECT payload FROM tracked_changes WHERE track_id=?", (track_id,))).fetchone()
        return json.loads(row[0]) if row else None


@router.put("/{track_id}/change")
async def save_change(track_id: int, change: Change):
    await active_track(track_id)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.execute("""INSERT INTO tracked_changes(track_id,payload) VALUES(?,?)
            ON CONFLICT(track_id) DO UPDATE SET payload=excluded.payload""", (track_id, change.model_dump_json()))
        await db.commit()
    return change


class Deployment(BaseModel):
    reference: str = Field(min_length=1, max_length=200)


@router.post("/{track_id}/deployment")
async def mark_deployment(track_id: int, deployment: Deployment):
    tracked = await active_track(track_id)
    pool = await connection_manager.get_pool()
    if not pool:
        raise HTTPException(409, "Connect to the tracked database to mark a deployment.")
    try:
        async with pool.acquire(timeout=3) as conn:
            now = await conn.fetchval("SELECT extract(epoch FROM clock_timestamp())::float8", timeout=3)
    except (asyncpg.PostgresError, OSError, TimeoutError):
        raise HTTPException(409, "Could not read the database clock. Check the connection.") from None
    if abs(now - time.time()) > 2:
        raise HTTPException(409, "Database and application clocks differ by more than two seconds. Synchronize them before marking now.")
    await active_track(track_id)
    reference = deployment.reference.strip()
    if not reference:
        raise HTTPException(422, "Enter a deployment reference.")
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.execute("BEGIN IMMEDIATE")
        row = await (await db.execute("SELECT payload FROM tracked_changes WHERE track_id=?", (track_id,))).fetchone()
        if row:
            change = Change.model_validate_json(row[0])
            change.reference = reference
        else:
            baseline = await recent_samples(track_id, end=now)
            if (tracked["generation"] % 2 or len(baseline) < 2
                or summarize(baseline, (baseline[0]["at"], now))["reason"]):
                raise HTTPException(409, "Wait for a usable baseline before marking a deployment.")
            change = Change(reference=reference, deployed=now)
        await db.execute("""INSERT INTO tracked_changes(track_id,payload) VALUES(?,?)
            ON CONFLICT(track_id) DO UPDATE SET payload=excluded.payload""", (track_id, change.model_dump_json()))
        await db.commit()
    return change


@router.get("/{track_id}/suggestions")
async def suggest_windows(track_id: int, warmup: int = Query(default=0, ge=0, le=86400)):
    change = await get_change(track_id)
    if not change:
        return {"windows": None, "detail": "Mark the deployment to suggest windows."}
    marker = change["deployed"]
    before = await recent_samples(track_id, end=marker)
    # The first samples after warmup, so the bridge back to the baseline stays short.
    after = await recent_samples(track_id, start=marker + warmup, earliest=True)
    for label, samples in (("Baseline", before), ("Comparison", after)):
        if len(samples) < 2:
            return {"windows": None, "detail": f"{label} needs at least two samples."}
        evidence = summarize(samples, (samples[0]["at"], samples[-1]["at"]))
        if evidence["reason"]:
            return {"windows": None, "detail": f"{label}: {evidence['reason']}"}
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        bridge = await read_bridge(db, track_id, before[-1]["at"], after[0]["at"])
    result = compare(before, after, (before[0]["at"], before[-1]["at"]),
                     (after[0]["at"], after[-1]["at"]), bridge)
    if result["reason"]:
        return {"windows": None, "detail": result["reason"]}
    return {"windows": {"before_start": before[0]["at"], "before_end": before[-1]["at"],
                        "after_start": after[0]["at"], "after_end": after[-1]["at"]}, "detail": None}


async def read_bridge(db, track_id, start, end):
    bridge = await (await db.execute("""SELECT * FROM query_samples
        WHERE track_id=? AND at > ? AND at < ? ORDER BY at LIMIT 10001""",
        (track_id, start, end))).fetchall()
    if len(bridge) > 10000:
        raise HTTPException(422, "Choose windows with a shorter gap between them.")
    return bridge


@router.get("/{track_id}/report")
async def report(track_id: int):
    from services.collector import RETENTION_SECONDS
    identity = await active_track(track_id)
    change = await get_change(track_id)
    if not change or change.get("before_start") is None:
        raise HTTPException(409, "Save the deployment and comparison windows to see a result.")
    windows = [(change["before_start"], change["before_end"]), (change["after_start"], change["after_end"])]
    samples = []
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("BEGIN")
        for start, end in windows:
            rows = await (await db.execute("""SELECT * FROM query_samples
                WHERE track_id=? AND at BETWEEN ? AND ? ORDER BY at LIMIT 10001""", (track_id, start, end))).fetchall()
            if len(rows) > 10000:
                raise HTTPException(422, "Choose shorter windows, up to 10,000 samples per window.")
            samples.append(rows)
        bridge = []
        if samples[0] and samples[1]:
            bridge = await read_bridge(db, track_id, samples[0][-1]["at"], samples[1][0]["at"])
    result = compare(*samples, *windows, bridge=bridge)
    if result["reason"] and any(len(rows) < 2 and start < time.time() - RETENTION_SECONDS
                                for rows, (start, _) in zip(samples, windows)):
        result["reason"] = "Samples needed by this report have passed the 14-day retention limit."
    report_track = {key: identity[key] for key in ("id", "target", "queryid", "userid", "toplevel")}
    return {**result, "track": report_track, "target_label": target_name(), "change": change}
