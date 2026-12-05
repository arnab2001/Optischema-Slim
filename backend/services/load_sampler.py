"""Instance-wide active-session snapshots, scoped to the current tracking target."""
import asyncio
import logging
import time
from collections import defaultdict

import aiosqlite
import storage
from config import settings
from connection_manager import connection_manager
from services.tracking import target_id

logger = logging.getLogger(__name__)
BUCKET_SECONDS = {900: 15, 3600: 60, 21600: 360, 86400: 1440}
RETENTION_SECONDS = 7 * 24 * 3600
LOAD_QUERY = """
    SELECT COALESCE(wait_event_type, 'CPU') AS wait_class, count(*) AS sessions
    FROM pg_stat_activity
    WHERE state = 'active' AND backend_type = 'client backend'
      AND pid <> pg_backend_pid() AND COALESCE(application_name,'') <> 'optischema_slim'
    GROUP BY 1
"""


def bucket_samples(ticks, rows, window, now):
    """Average snapshots, including observed zeroes; unobserved buckets stay null.

    Include partial edge buckets, aligned to epoch boundaries. Peak is the largest
    total active-session count observed in a single tick, not a sum of class peaks.
    """
    size = BUCKET_SECONDS[window]
    first = int((now - window) // size) * size
    last = int(now // size) * size
    counts = {tick["at"]: {} for tick in ticks if now - window <= tick["at"] <= now}
    totals = defaultdict(int)
    for row in rows:
        if row["at"] in counts:
            counts[row["at"]][row["wait_class"]] = row["sessions"]
            totals[row["wait_class"]] += row["sessions"]
    classes = sorted(totals, key=lambda name: (-totals[name], name))
    grouped = defaultdict(list)
    for at, values in counts.items():
        grouped[int(at // size) * size].append(values)
    buckets = []
    for start in range(first, last + 1, size):
        samples = grouped[start]
        buckets.append(dict(
            start=start, samples=len(samples),
            aas={name: sum(s.get(name, 0) for s in samples) / len(samples)
                 for name in classes} if samples else None,
            peak=max(sum(s.values()) for s in samples) if samples else None,
        ))
    return dict(bucket_seconds=size, classes=classes, buckets=buckets,
                latest=counts[max(counts)] if counts else {},
                latest_at=max(counts) if counts else None)


class LoadSampler:
    def __init__(self):
        self.pool = None
        self.generation = None
        self.info = {}

    def metadata(self, pool, generation):
        if pool is self.pool and generation == self.generation:
            return self.info
        return dict(reads_all_sessions=None, max_connections=None)

    async def sample(self):
        pool = await connection_manager.get_pool()
        generation = connection_manager.generation
        target = target_id(pool) if pool else None
        if not target:
            return
        async with pool.acquire(timeout=3) as conn:
            if pool is not self.pool or generation != self.generation:
                info = await conn.fetchrow("""
                    SELECT pg_has_role(current_user, 'pg_read_all_stats', 'USAGE') AS reads_all_sessions,
                           current_setting('max_connections')::int AS max_connections
                """, timeout=5)
                if generation != connection_manager.generation or target_id(pool) != target:
                    return
                self.pool, self.generation, self.info = pool, generation, dict(info)
            at = time.time()
            rows = await conn.fetch(LOAD_QUERY, timeout=5)
        if generation != connection_manager.generation or target_id(pool) != target:
            return
        async with aiosqlite.connect(storage.DB_PATH) as db:
            await db.execute("INSERT INTO load_ticks VALUES (?, ?, ?)",
                             (target, at, settings.load_sample_interval))
            await db.executemany("INSERT INTO load_samples VALUES (?, ?, ?, ?)",
                                 [(target, at, r["wait_class"], r["sessions"]) for r in rows])
            await db.commit()


sampler = LoadSampler()


async def prune_samples(now):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        for table in ("load_samples", "load_ticks"):
            await db.execute(f"DELETE FROM {table} WHERE at < ?", (now - RETENTION_SECONDS,))
        await db.commit()


async def sampling_loop():
    next_prune = next_warning = 0
    while True:
        start = time.monotonic()
        try:
            if start >= next_prune:
                next_prune = start + 3600
                await prune_samples(time.time())
            await sampler.sample()
        except Exception as exc:
            if start >= next_warning:
                logger.warning("Database load sampling failed (%s)", type(exc).__name__)
                next_warning = start + 60
        await asyncio.sleep(max(0, settings.load_sample_interval - (time.monotonic() - start)))


async def read_load(target, window, now):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("BEGIN")
        params = (target, now - window, now)
        ticks = await (await db.execute(
            "SELECT at FROM load_ticks WHERE target=? AND at BETWEEN ? AND ? ORDER BY at", params
        )).fetchall()
        rows = await (await db.execute(
            "SELECT at,wait_class,sessions FROM load_samples WHERE target=? AND at BETWEEN ? AND ?", params
        )).fetchall()
    return bucket_samples(ticks, rows, window, now)
