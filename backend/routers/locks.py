"""Read-only, current-connection lock snapshots."""

from fastapi import APIRouter, HTTPException

from connection_manager import connection_manager
from services.lock_tree import build_lock_tree

router = APIRouter(prefix="/api/locks", tags=["locks"])

SNAPSHOT_SQL = """
WITH activity AS MATERIALIZED (
    SELECT pid, usename, application_name, client_addr::text, datname, state,
           wait_event_type, wait_event, backend_type, xact_start, query_start,
           state_change, left(query, 2000) AS query,
           pg_blocking_pids(pid) AS blocked_by, now() AS server_now
    FROM pg_stat_activity
    WHERE pid <> pg_backend_pid()
), involved AS (
    SELECT * FROM activity
    WHERE cardinality(blocked_by) > 0
       OR pid IN (SELECT unnest(blocked_by) FROM activity)
), snapshot AS (
    SELECT a.*,
           extract(epoch FROM server_now - xact_start)::double precision AS transaction_age_seconds,
           -- pg_locks.waitstart (PostgreSQL 14+) is when the lock wait began; state_change
           -- is when the query started, which overstates waits after long work.
           CASE WHEN wait_event_type = 'Lock'
                THEN extract(epoch FROM server_now - COALESCE(l.waitstart, state_change))::double precision END AS waiting_seconds,
           extract(epoch FROM server_now - query_start)::double precision AS query_age_seconds,
           l.locktype, l.mode, l.relation, l.transactionid, l.virtualxid
    FROM involved a
    LEFT JOIN LATERAL (
        SELECT locktype, mode,
               CASE WHEN a.datname = current_database() THEN relation::regclass::text
                    ELSE relation::text END AS relation,
               transactionid::text, virtualxid, {waitstart} AS waitstart
        FROM pg_locks
        WHERE NOT granted AND pid = a.pid
        ORDER BY locktype, mode, relation, transactionid, virtualxid
        LIMIT 1
    ) l ON cardinality(a.blocked_by) > 0
)
SELECT s.*, m.reads_all_sessions
FROM (SELECT pg_has_role(current_user, 'pg_read_all_stats', 'USAGE') AS reads_all_sessions) m
LEFT JOIN snapshot s ON true
ORDER BY s.pid
"""


def snapshot_sql(server_version_num) -> str:
    """pg_locks.waitstart exists from PostgreSQL 14; older servers fall back to state_change."""
    has_waitstart = int(server_version_num) >= 140000
    return SNAPSHOT_SQL.replace("{waitstart}", "waitstart" if has_waitstart else "NULL::timestamptz")


@router.get("/tree")
async def get_lock_tree():
    pool = await connection_manager.get_pool()
    generation = connection_manager.generation
    if pool is None:
        raise HTTPException(409, "Connect to a database to view its lock tree.")
    async with pool.acquire() as connection:
        rows = await connection.fetch(snapshot_sql(await connection.fetchval("SHOW server_version_num")))
    if generation != connection_manager.generation:
        raise HTTPException(409, "The connected database changed. Refresh to view its lock tree.")
    sessions = [{k: v for k, v in dict(row).items() if k != "reads_all_sessions"}
                for row in rows if row["pid"] is not None]
    return dict(build_lock_tree(sessions),
                reads_all_sessions=rows[0]["reads_all_sessions"] if rows else False)
