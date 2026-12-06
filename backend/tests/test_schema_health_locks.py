"""The schema health scan skips locked tables instead of waiting on them."""

import asyncio
from contextlib import asynccontextmanager

import asyncpg

from services import schema_health_service as shs


class FakeConn:
    """Answers every check with no rows, except that queries about `locked` time out."""

    def __init__(self, locked):
        self.locked = locked
        self.executed = []
        self.open_transactions = 0

    @asynccontextmanager
    async def transaction(self):
        self.open_transactions += 1
        try:
            yield
        finally:
            self.open_transactions -= 1

    async def execute(self, sql, *args):
        self.executed.append((sql, self.open_transactions))

    def _maybe_lock(self, sql, args):
        if self.locked in sql or any(self.locked in str(a) for a in args):
            raise asyncpg.exceptions.LockNotAvailableError("canceling statement due to lock timeout")

    async def fetch(self, sql, *args):
        if sql is shs.TABLES_QUERY:
            return [
                {"schemaname": "public", "tablename": "orders", "total_bytes": 10},
                {"schemaname": "public", "tablename": "subscriptions", "total_bytes": 5},
            ]
        self._maybe_lock(sql, args)
        return []

    async def fetchrow(self, sql, *args):
        self._maybe_lock(sql, args)
        return None

    async def fetchval(self, sql, *args):
        self._maybe_lock(sql, args)
        return 0


class FakePool:
    def __init__(self, conn):
        self.conn = conn

    @asynccontextmanager
    async def acquire(self):
        yield self.conn


def run_scan(monkeypatch, conn):
    async def get_pool():
        return FakePool(conn)

    monkeypatch.setattr(shs.connection_manager, "get_pool", get_pool)
    return asyncio.run(shs.SchemaHealthService().analyze_database_schema())


def test_lock_timeout_inside_a_check_skips_the_table(monkeypatch):
    conn = FakeConn(locked="subscriptions")
    result = run_scan(monkeypatch, conn)

    assert result["success"] is True
    assert result["skipped"] == [{"table": "public.subscriptions", "reason": "locked"}]
    assert result["summary"]["skipped_tables"] == 1
    assert result["summary"]["total_tables"] == 2


def test_timeout_is_transaction_local(monkeypatch):
    conn = FakeConn(locked="nothing-is-locked")
    result = run_scan(monkeypatch, conn)

    assert result["skipped"] == []
    sets = [(sql, depth) for sql, depth in conn.executed if "lock_timeout" in sql]
    assert sets, "each check should set a lock timeout"
    # SET LOCAL inside a transaction: never a session-wide SET that could leak through a pooler.
    assert all(sql == f"SET LOCAL lock_timeout = '{shs.SCAN_LOCK_TIMEOUT}'" and depth == 1 for sql, depth in sets)


def test_table_list_takes_no_relation_locks():
    # pg_total_relation_size locks each table; the listing must use pg_class page counts.
    assert "pg_total_relation_size" not in shs.TABLES_QUERY
    assert "relpages" in shs.TABLES_QUERY
