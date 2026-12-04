"""Collect one bounded snapshot of tracked statements from the active target."""
import asyncio
try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt
from contextlib import contextmanager
from pathlib import Path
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


RETENTION_SECONDS = 14 * 24 * 3600


def _lock_exclusive(handle):
    """Hold an exclusive, non-blocking lock on the open file for the life of the handle."""
    if fcntl is not None:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    else:
        handle.seek(0)
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)


@contextmanager
def collector_ownership():
    history = Path(storage.DB_PATH).resolve()
    with history.with_name(history.name + ".collector.lock").open("a") as lock:
        try:
            _lock_exclusive(lock)
        except OSError:  # BlockingIOError on POSIX, PermissionError from msvcrt
            raise RuntimeError("Another OptiSchema process owns this history database. Stop it or use a different DATABASE_PATH.") from None
        yield


def sample_matches_generation(sample, generation):
    return bool(sample["epoch"]) and json.loads(sample["epoch"])[1] == generation


async def prune_samples(now):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.execute("DELETE FROM query_samples WHERE at < ?", (now - RETENTION_SECONDS,))
        await db.commit()


def interval():
    return max(2, min(settings.polling_interval, 3600))


async def store_samples(samples):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        await db.executemany("""
            INSERT OR IGNORE INTO query_samples(track_id,at,member,epoch,calls,execution_ms,reason,cadence_seconds)
            SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(
                SELECT 1 FROM tracked_queries WHERE id=? AND generation=? AND generation % 2=0
            )
        """, samples)
        await db.commit()


async def collect(run, cadence):
    pool = await connection_manager.get_pool()
    if not pool:
        return
    identity = target_id(pool)
    if not identity:
        return
    tracked = [track for track in await tracks(identity) if track["generation"] % 2 == 0]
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
                       i.stats_reset::text, to_jsonb(s)->>'stats_since' AS since
                FROM pg_stat_statements s CROSS JOIN pg_stat_statements_info i
                WHERE s.dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
                  AND s.queryid=ANY($1::bigint[])
            """, [int(t["queryid"]) for t in tracked], timeout=5)
        by_key = {(r["queryid"], r["userid"], r["toplevel"]): r for r in rows}
        for t in tracked:
            r = by_key.get((t["queryid"], t["userid"], bool(t["toplevel"])))
            if r is None:
                samples.append((t["id"], at, None, None, None, None, "Statement missing or inaccessible", cadence, t["id"], t["generation"]))
                continue
            member = json.dumps([r["address"], r["port"], r["started"]])
            # stats_since (PG17+) marks a re-created entry. Older servers only expose dealloc, which
            # counts evictions of any statement, so it would split intervals on every busy server;
            # there a re-created entry shows as falling counters instead (outcomes.counter_discontinuity).
            epoch = json.dumps([run, t["generation"], r["stats_reset"], r["since"]])
            samples.append((t["id"], r["observed_at"], member, epoch, r["calls"], r["total_exec_time"], None, cadence, t["id"], t["generation"]))
    except Exception as exc:
        logger.warning("Query collection failed (%s)", type(exc).__name__)
        samples = [(t["id"], at, None, None, None, None, "Database statistics unavailable", cadence, t["id"], t["generation"]) for t in tracked]
    await store_samples(samples)


async def collection_loop():
    run = uuid.uuid4().hex
    next_prune = 0
    while True:
        cadence = interval()
        start = time.monotonic()
        try:
            if start >= next_prune:
                await prune_samples(time.time())
                next_prune = start + 3600
            await collect(run, cadence)
        except Exception as exc:
            logger.warning("Unable to collect query samples (%s)", type(exc).__name__)
        await asyncio.sleep(max(0, cadence - (time.monotonic() - start)))
