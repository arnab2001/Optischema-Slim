"""Persistent tracking identities, scoped to the active PostgreSQL target."""
import aiosqlite
import storage
from connection_manager import connection_manager


MAX_TRACKED_QUERIES = 50


class TrackLimitReached(Exception):
    pass


IDENTITY_NOTICE = "Tracking needs database identity access. Ask your DBA about EXECUTE on pg_catalog.pg_control_system()."


def target_id(pool):
    if pool is connection_manager.current_pool():
        config = connection_manager.get_connection_config() or {}
        return config.get("target_id")
    return None


def target_name():
    config = connection_manager.get_connection_config()
    if config:
        return f"{config['host']}:{config['port']}/{config['database']}"


async def save_track(target, queryid, userid, toplevel):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        key = (target, queryid, userid, toplevel)
        await db.execute("BEGIN IMMEDIATE")
        existing = await (await db.execute(
            "SELECT id FROM tracked_queries WHERE target=? AND queryid=? AND userid=? AND toplevel=?", key
        )).fetchone()
        if existing:
            return existing[0]
        count = await (await db.execute("SELECT count(*) FROM tracked_queries WHERE target=?", (target,))).fetchone()
        if count[0] >= MAX_TRACKED_QUERIES:
            raise TrackLimitReached()
        cursor = await db.execute(
            "INSERT INTO tracked_queries(target,queryid,userid,toplevel) VALUES(?,?,?,?)", key
        )
        await db.commit()
        return cursor.lastrowid


async def tracks(target):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        rows = await (await db.execute("SELECT * FROM tracked_queries WHERE target=? ORDER BY id", (target,))).fetchall()
        return [dict(row) for row in rows]
