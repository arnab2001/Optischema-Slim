import json
import aiosqlite
import storage
import asyncpg
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, FiniteFloat, model_validator

from connection_manager import connection_manager
from services.tracking import IDENTITY_NOTICE, save_track, target_id, target_name, tracks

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
    return {"id": await save_track(request.target, request.queryid, request.userid, request.toplevel)}


class Change(BaseModel):
    reference: str = Field(min_length=1, max_length=200)
    deployed: FiniteFloat
    before_start: FiniteFloat
    before_end: FiniteFloat
    after_start: FiniteFloat
    after_end: FiniteFloat

    @model_validator(mode="after")
    def ordered_windows(self):
        if not self.reference.strip():
            raise ValueError("Enter a deployment reference.")
        if not self.before_start < self.before_end <= self.deployed <= self.after_start < self.after_end:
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


@router.get("/{track_id}/report")
async def report(track_id: int):
    from services.outcomes import compare
    identity = await active_track(track_id)
    change = await get_change(track_id)
    if not change:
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
            bridge = await (await db.execute("""SELECT * FROM query_samples
                WHERE track_id=? AND at > ? AND at < ? ORDER BY at LIMIT 10001""",
                (track_id, samples[0][-1]["at"], samples[1][0]["at"]))).fetchall()
            if len(bridge) > 10000:
                raise HTTPException(422, "Choose windows with a shorter gap between them.")
    return {**compare(*samples, *windows, bridge=bridge), "track": identity, "target_label": target_name(), "change": change}
