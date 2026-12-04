"""measure_visibility: what share of statement time the Monitor can list, and why the rest is missing."""

import asyncio

import asyncpg
import pytest

from connection_manager import connection_manager, with_database
from llm.openai_compatible import OpenAICompatibleProvider
from services import metric_service
from services.metric_service import busiest_other_database, measure_visibility


class FakeConn:
    def __init__(self, rows, database="postgres", role="app", fallback=None):
        self.rows, self.identity, self.fallback, self.sql = rows, (database, role), fallback, []

    async def fetch(self, sql):
        self.sql.append(sql)
        if "pg_stat_database" in sql:
            return self.fallback
        if self.rows is None:
            raise asyncpg.UndefinedTableError("relation pg_stat_statements does not exist")
        return self.rows

    async def fetchrow(self, _sql):
        return self.identity


def row(database, role, hidden, ms, can_connect=True, template=False):
    return {"database": database, "role": role, "hidden": hidden, "ms": ms, "can_connect": can_connect, "template": template}


def measure(rows, **kw):
    return asyncio.run(measure_visibility(FakeConn(rows, **kw)))


def test_points_at_busier_database_when_connected_to_default():
    v = measure([
        row("orders", "app", False, 850), row("orders", "otel", True, 30),
        row("postgres", "otel", True, 110), row("postgres", "app", False, 10),
    ])
    assert v["elsewhere"] == {"database": "orders", "share": 0.88, "visible_share": round(850 / 880, 4)}
    assert v["here_share"] == 0.12
    assert v["hidden_share"] == round(110 / 120, 4)
    assert v["significant"] and v["grant_sql"] == 'GRANT pg_read_all_stats TO "app";'


def test_no_suggestion_when_connected_database_is_busiest():
    v = measure([row("app", "app", False, 900), row("other", "app", False, 100)], database="app")
    assert v["elsewhere"] is None


def test_skips_unreachable_and_template_databases_but_still_finds_a_reachable_one():
    v = measure([
        row("postgres", "app", False, 10),
        row("secret", "x", True, 500, can_connect=False),
        row("template_x", "x", True, 900, template=True),
        row("orders", "app", False, 800),
    ])
    assert v["elsewhere"]["database"] == "orders"


def test_small_hidden_share_is_not_significant():
    v = measure([row("app", "app", False, 970), row("app", "otel", True, 30)], database="app")
    assert v["hidden_share"] == 0.03 and not v["significant"] and v["grant_sql"] is None
    assert v["hidden_roles"] == ["otel"]


def test_grant_sql_escapes_quotes_in_role_names():
    v = measure([row("app", 'we"ird', True, 100), row("app", "x", False, 1)], database="app", role='we"ird')
    assert v["grant_sql"] == 'GRANT pg_read_all_stats TO "we""ird";'


def test_empty_statistics():
    v = measure([])
    assert v["here_share"] == 1.0 and v["hidden_share"] == 0.0 and v["elsewhere"] is None


@pytest.mark.parametrize("version,column,toplevel", [(120000, "total_time", False), (130000, "total_exec_time", False), (160000, "total_exec_time", True)])
def test_statement_time_sql_matches_server_version(monkeypatch, version, column, toplevel):
    monkeypatch.setattr(connection_manager, "_pg_version", version)
    sql = metric_service._statement_time_sql()
    assert f"s.{column}" in sql and "pg_stat_statements(false)" in sql
    assert ("s.toplevel" in sql) is toplevel


def test_falls_back_to_transaction_counts_without_pg_stat_statements():
    fallback = [
        {"database": "postgres", "value": 50.0, "template": False, "here": True, "can_connect": True},
        {"database": "orders", "value": 950.0, "template": False, "here": False, "can_connect": True},
    ]
    target = asyncio.run(busiest_other_database(FakeConn(None, fallback=fallback)))
    assert target == {"database": "orders", "share": 0.95}


def test_with_database_keeps_query_parameters_and_encodes_the_name():
    url = with_database("postgresql://u:p%40ss@db:5432/postgres?sslmode=require", "my db/x")
    assert url == "postgresql://u:p%40ss@db:5432/my%20db%2Fx?sslmode=require"


@pytest.mark.parametrize("content,ok", [('{"a": 1}', True), ('```json\n{"a": 1}\n```', True), (None, False), ("[1]", False)])
def test_llm_json_parsing_rejects_empty_and_non_objects(content, ok):
    if ok:
        assert OpenAICompatibleProvider._parse(content) == {"a": 1}
    else:
        with pytest.raises(ValueError):
            OpenAICompatibleProvider._parse(content)
