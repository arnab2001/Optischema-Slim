import json
import aiosqlite
import storage
import asyncpg
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, FiniteFloat, model_validator

from connection_manager import connection_manager
from services.tracking import save_track, target_name, tracks

router = APIRouter(prefix="/api/tracking", tags=["tracking"])


class TrackRequest(BaseModel):
    target: str
    queryid: str = Field(pattern=r"^-?[0-9]{1,19}$")
    userid: int = Field(ge=0, le=4294967295)
    toplevel: bool


@router.get("")
async def list_tracks():
    await connection_manager.get_pool()
    return {"target": target_name(), "tracks": await tracks(target_name())}


@router.post("")
async def track(request: TrackRequest):
    pool = await connection_manager.get_pool()
    if not pool or target_name() != request.target:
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
    await connection_manager.get_pool()
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        row = await (await db.execute("SELECT * FROM tracked_queries WHERE id=? AND target=?", (track_id, target_name()))).fetchone()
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
