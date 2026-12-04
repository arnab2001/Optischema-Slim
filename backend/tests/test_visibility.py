"""measure_visibility: what share of statement time the Monitor can list, and why the rest is missing."""

import asyncio

from services.metric_service import measure_visibility


class FakeConn:
    def __init__(self, rows, database="postgres", role="app"):
        self.rows = rows
        self.identity = (database, role)

    async def fetch(self, _sql):
        return self.rows

    async def fetchrow(self, _sql):
        return self.identity


def row(database, role, hidden, ms, can_connect=True):
    return {"database": database, "role": role, "hidden": hidden, "ms": ms, "can_connect": can_connect}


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


def test_ignores_databases_the_role_cannot_connect_to_and_templates():
    v = measure([
        row("postgres", "app", False, 10),
        row("secret", "x", True, 900, can_connect=False),
        row("template1", "x", True, 900),
    ])
    assert v["elsewhere"] is None


def test_small_hidden_share_is_not_significant():
    v = measure([row("app", "app", False, 970), row("app", "otel", True, 30)], database="app")
    assert v["hidden_share"] == 0.03 and not v["significant"] and v["grant_sql"] is None
    assert v["hidden_roles"] == ["otel"]


def test_empty_statistics():
    v = measure([])
    assert v["here_share"] == 1.0 and v["hidden_share"] == 0.0 and v["elsewhere"] is None
