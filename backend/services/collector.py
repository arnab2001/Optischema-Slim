"""Collect one bounded snapshot of tracked statements from the active target."""
import asyncio
import json
import logging
import time
import uuid

import aiosqlite
import storage
from config import settings
from connection_manager import connection_manager
from services.tracking import target_id, tracks

logger = logging.getLogger(__name__)


def interval():
    return max(2, min(settings.polling_interval, 3600))


async def store_samples(samples):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.executemany("""
            INSERT OR IGNORE INTO query_samples(track_id,at,member,epoch,calls,execution_ms,reason,cadence_seconds)
            VALUES(?,?,?,?,?,?,?,?)
        """, samples)
        await db.commit()


async def collect(run, cadence):
    pool = await connection_manager.get_pool()
    if not pool:
        return
    identity = target_id(pool)
    if not identity:
        return
    tracked = await tracks(identity)
    if not tracked:
        return
    at = time.time()
    samples = []
    try:
        async with pool.acquire(timeout=3) as conn:
            at = time.time()
            rows = await conn.fetch("""
                SELECT s.queryid::text AS queryid, s.userid, s.toplevel, s.calls, s.total_exec_time,
                       extract(epoch FROM statement_timestamp())::float8 AS observed_at,
                       inet_server_addr()::text AS address, inet_server_port() AS port,
                       pg_postmaster_start_time()::text AS started,
                       i.stats_reset::text, i.dealloc, to_jsonb(s)->>'stats_since' AS since
                FROM pg_stat_statements s CROSS JOIN pg_stat_statements_info i
                WHERE s.dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
                  AND s.queryid=ANY($1::bigint[])
            """, [int(t["queryid"]) for t in tracked], timeout=5)
        by_key = {(r["queryid"], r["userid"], r["toplevel"]): r for r in rows}
        for t in tracked:
            r = by_key.get((t["queryid"], t["userid"], bool(t["toplevel"])))
            if r is None:
                samples.append((t["id"], at, None, None, None, None, "Statement missing or inaccessible", cadence))
                continue
            member = json.dumps([r["address"], r["port"], r["started"]])
            epoch = json.dumps([run, r["stats_reset"], r["since"] or r["dealloc"]])
            samples.append((t["id"], r["observed_at"], member, epoch, r["calls"], r["total_exec_time"], None, cadence))
    except Exception as exc:
        logger.warning("Query collection failed (%s)", type(exc).__name__)
        samples = [(t["id"], at, None, None, None, None, "Database statistics unavailable", cadence) for t in tracked]
    await store_samples(samples)


async def collection_loop():
    run = uuid.uuid4().hex
    while True:
        cadence = interval()
        start = time.monotonic()
        try:
            await collect(run, cadence)
        except Exception as exc:
            logger.warning("Unable to collect query samples (%s)", type(exc).__name__)
        await asyncio.sleep(max(0, cadence - (time.monotonic() - start)))
