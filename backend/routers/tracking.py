import asyncpg
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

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
