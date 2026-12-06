"""Instance-wide active sessions; only normalized statement text is persisted."""
import asyncio
import hashlib
import logging
import re
import time

import aiosqlite
import storage
from config import settings
from connection_manager import connection_manager
from services.tracking import target_id
from services.load_queries import BUCKET_SECONDS, DIMENSIONS, bucket_samples, read_load, read_top

logger = logging.getLogger(__name__)
RETENTION_SECONDS = 7 * 24 * 3600
LOAD_QUERY = """
    SELECT COALESCE(wait_event_type || ':' || wait_event, 'CPU') AS wait_event,
           {query_id} AS query_id, query,
           COALESCE(usename, 'unknown') AS usename,
           COALESCE(host(client_addr), 'local') AS client,
           COALESCE(NULLIF(application_name, ''), 'unnamed') AS application,
           COALESCE(datname, 'unknown') AS datname, backend_type, count(*) AS sessions
    FROM pg_stat_activity
    WHERE state = 'active' AND backend_type IN ('client backend', 'parallel worker', 'autovacuum worker')
      AND pid <> pg_backend_pid() AND COALESCE(application_name, '') <> 'optischema_slim'
    GROUP BY 1,2,3,4,5,6,7,8
"""


def load_query(version):
    return LOAD_QUERY.format(query_id="query_id" if version >= 140000 else "NULL::bigint")


# Tokenize before replacing so quoted identifiers and parameter numbers survive.
_SQL_TOKEN = re.compile(
    r'(?P<comment>--[^\n]*|/\*)'
    r'|(?P<quoted>"(?:""|[^"])*")'
    r"|(?P<string>(?<![\w$])[eEbBxXnN]?'(?:''|\\.|[^'\\])*(?:'|$))"
    r'|(?P<dollar>\$(?:[A-Za-z_]\w*)?\$)'
    # Numbers, including PostgreSQL 16's 0o/0b prefixes and _ digit separators (1_000_000).
    r'|(?P<number>(?<![\w$])(?:0[xX][0-9a-fA-F](?:_?[0-9a-fA-F])*|0[oO][0-7](?:_?[0-7])*|0[bB][01](?:_?[01])*'
    r'|\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?(?![\w$]))',
    re.DOTALL,
)


def normalize_sql(text):
    """Remove literals and comments before hashing or storing activity text."""
    text = text or ""
    parts, pos = [], 0
    while match := _SQL_TOKEN.search(text, pos):
        parts.append(text[pos:match.start()])
        kind, token = match.lastgroup, match.group()
        pos = match.end()
        if kind == "comment":
            if token == "/*":
                depth = 1
                while pos < len(text) and depth:
                    if text.startswith("/*", pos):
                        depth += 1
                        pos += 2
                    elif text.startswith("*/", pos):
                        depth -= 1
                        pos += 2
                    else:
                        pos += 1
            parts.append(" ")
        elif kind == "dollar":
            end = text.find(token, pos)
            pos = len(text) if end < 0 else end + len(token)
            parts.append("?")
        else:
            parts.append(token if kind == "quoted" else "?")
    parts.append(text[pos:])
    result = "".join(parts)
    result = re.sub(r"\b(IN)\s*\(\s*(?:\?|\$\d+)(?:\s*,\s*(?:\?|\$\d+))*\s*\)",
                    r"\1 (?)", result, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", result).strip()[:2000]


def statement_key(query_id, text):
    return f"q:{query_id}" if query_id else "t:" + hashlib.sha1(text.encode()).hexdigest()[:16]


class LoadSampler:
    def __init__(self):
        self.pool = None
        self.generation = None
        self.info = {}
        # Normalized activity text -> query ID seen for it. A session sampled before
        # PostgreSQL assigns its query_id reports NULL; reuse the known ID for that text.
        self.known_ids = {}
        self.last_stats = None
        self.next_warning = 0
        self.rates_note = None

    def metadata(self, pool, generation):
        if pool is self.pool and generation == self.generation:
            return {k: self.info[k] for k in ("reads_all_sessions", "max_connections")}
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
                           current_setting('max_connections')::int AS max_connections,
                           current_setting('server_version_num')::int AS server_version_num
                """, timeout=5)
                if generation != connection_manager.generation or target_id(pool) != target:
                    return
                self.pool, self.generation, self.info = pool, generation, dict(info)
                self.last_stats, self.rates_note = None, None
                self.known_ids = {}
            at = time.time()
            rows = await conn.fetch(load_query(self.info["server_version_num"]), timeout=5)
        if generation != connection_manager.generation or target_id(pool) != target:
            return
        async with aiosqlite.connect(storage.DB_PATH) as db:
            await db.execute("INSERT INTO load_ticks VALUES (?, ?, ?)",
                             (target, at, settings.load_sample_interval))
            # Rows with a query ID first, so a NULL-ID row in the same tick can reuse it.
            for r in sorted(rows, key=lambda row: not row["query_id"]):
                text = normalize_sql(r["query"])
                query_id = r["query_id"] or self.known_ids.get(text)
                if r["query_id"]:
                    if len(self.known_ids) >= 5000:
                        self.known_ids.clear()
                    self.known_ids[text] = r["query_id"]
                key = statement_key(query_id, text)
                await db.execute("INSERT INTO load_activity VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                                 (target, at, r["wait_event"], key, r["usename"], r["client"],
                                  r["application"], r["datname"], r["backend_type"], r["sessions"]))
                await db.execute("""INSERT INTO load_statements VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(target, query_key) DO UPDATE SET last_seen=excluded.last_seen""",
                                 (target, key, str(query_id) if query_id else None, text, at))
            await db.commit()
        if self.info["server_version_num"] < 140000:
            self.rates_note = "SQL rates require PostgreSQL 14+ and non-zero query IDs."
        elif self.last_stats is None or at - self.last_stats >= 60:
            self.last_stats = at
            try:
                await self.snapshot_stats(pool, generation, target, at)
            except Exception as exc:
                self.rates_note = "pg_stat_statements is not installed or its statistics are not accessible."
                if at >= self.next_warning:
                    logger.warning("Database load statement snapshot failed (%s)", type(exc).__name__)
                    self.next_warning = at + 60

    async def snapshot_stats(self, pool, generation, target, at):
        async with aiosqlite.connect(storage.DB_PATH) as db:
            ids = await (await db.execute("""SELECT substr(query_key, 3) FROM load_activity
                WHERE target=? AND at BETWEEN ? AND ? AND query_key LIKE 'q:%'
                GROUP BY query_key ORDER BY max(at) DESC LIMIT 500""", (target, at - 3600, at))).fetchall()
        async with pool.acquire(timeout=3) as conn:
            installed = await conn.fetchval("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_stat_statements')", timeout=5)
            if not installed:
                self.rates_note = "pg_stat_statements is not installed in the connected database."
                return
            if not ids:
                self.rates_note = "SQL rates require non-zero query IDs; check compute_query_id."
                return
            rows = await conn.fetch("""SELECT queryid, sum(calls) AS calls, sum(rows) AS rows,
                sum(total_exec_time) AS total_exec_time, min(query) AS query
                FROM pg_stat_statements WHERE queryid = ANY($1) GROUP BY queryid""",
                                    [int(r[0]) for r in ids], timeout=5)
        if generation != connection_manager.generation or target_id(pool) != target:
            return
        async with aiosqlite.connect(storage.DB_PATH) as db:
            for row in rows:
                await db.execute("INSERT INTO load_statement_stats VALUES (?, ?, ?, ?, ?, ?)",
                                 (target, at, str(row["queryid"]), float(row["calls"]), float(row["rows"]), float(row["total_exec_time"])))
                if row["query"]:
                    await db.execute("UPDATE load_statements SET text=? WHERE target=? AND query_key=?",
                                     (normalize_sql(row["query"]), target, f"q:{row['queryid']}"))
            await db.commit()
        self.rates_note = None


sampler = LoadSampler()


async def prune_samples(now):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        for table in ("load_samples", "load_ticks", "load_activity", "load_statement_stats"):
            await db.execute(f"DELETE FROM {table} WHERE at < ?", (now - RETENTION_SECONDS,))
        await db.execute("DELETE FROM load_statements WHERE last_seen < ?", (now - RETENTION_SECONDS,))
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
