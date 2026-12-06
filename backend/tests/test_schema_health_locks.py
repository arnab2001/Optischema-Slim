"""The schema health scan skips locked tables instead of waiting on them."""

import asyncio
from contextlib import asynccontextmanager

import asyncpg

from services import schema_health_service as shs


class FakeConn:
    def __init__(self, locked):
        self.locked = locked
        self.executed = []

    async def execute(self, sql):
        self.executed.append(sql)

    async def fetch(self, sql, *args):
        if sql is shs.TABLES_QUERY:
            return [
                {"schemaname": "public", "tablename": "orders", "total_bytes": 10},
                {"schemaname": "public", "tablename": "subscriptions", "total_bytes": 5},
            ]
        return []

    async def fetchrow(self, sql, *args):
        return None

    async def fetchval(self, sql, *args):
        return None


class FakePool:
    def __init__(self, conn):
        self.conn = conn

    @asynccontextmanager
    async def acquire(self):
        yield self.conn


def test_locked_table_is_skipped_and_reported(monkeypatch):
    conn = FakeConn(locked="public.subscriptions")

    async def get_pool():
        return FakePool(conn)

    async def analyze_table(self, c, table_name, table_bytes):
        if table_name == c.locked:
            raise asyncpg.exceptions.LockNotAvailableError("canceling statement due to lock timeout")
        return [{"severity": "P1", "table": table_name}]

    monkeypatch.setattr(shs.connection_manager, "get_pool", get_pool)
    monkeypatch.setattr(shs.SchemaHealthService, "_analyze_table", analyze_table)

    result = asyncio.run(shs.SchemaHealthService().analyze_database_schema())

    assert result["success"] is True
    assert result["skipped"] == [{"table": "public.subscriptions", "reason": "locked"}]
    assert result["summary"]["skipped_tables"] == 1
    assert result["summary"]["tables_with_issues"] == 1
    assert [i["table"] for i in result["issues"]] == ["public.orders"]
    assert conn.executed[0] == f"SET lock_timeout = '{shs.SCAN_LOCK_TIMEOUT}'"
    assert conn.executed[-1] == "RESET lock_timeout"


def test_table_list_takes_no_relation_locks():
    # pg_total_relation_size locks each table; the listing must use pg_class page counts.
    assert "pg_total_relation_size" not in shs.TABLES_QUERY
    assert "relpages" in shs.TABLES_QUERY
