import pytest
from services import load_sampler as load

@pytest.mark.parametrize("sql,expected", [
    ("select t1, col23 from t1 where a=123 and b=1.5e-2", "select t1, col23 from t1 where a=? and b=?"),
    ("select 'secret', E'it\\'s private', 'a''b'", "select ?, ?, ?"),
    ("select $$secret$$, $tag$private$tag$, '1'::int", "select ?, ?, ?::int"),
    ("select * from t1 where id IN (1, 2, 3)", "select * from t1 where id IN (?)"),
    ("select * from t1 where id in ($1, $2)", "select * from t1 where id in (?)"),
    # PostgreSQL 16 literal forms: digit separators and octal/binary prefixes.
    ("select 1_234_567_890, 1_000.000_1, 1e1_0", "select ?, ?, ?"),
    ("select 0x1F_FF, 0o17, 0b1010_0101, 0XAB", "select ?, ?, ?, ?"),
    ("select x1_2, t_1 from t1_2 where c = 5.", "select x1_2, t_1 from t1_2 where c = ?"),
])
def test_normalize(sql, expected):
    assert load.normalize_sql(sql) == expected


def activity(at=1, **kwargs):
    return dict(at=at, wait_event="CPU", query_key="q:1", usename="alice", client="local",
                application="app", datname="db", backend_type="client backend", sessions=2, **kwargs)


def test_top_eight_filter_and_peak():
    rows = [dict(activity(), usename=f"user{i}", sessions=i+1) for i in range(10)]
    result = load.bucket_samples([dict(at=1), dict(at=2)], rows, 900, 900, "users")
    assert len(result["series"]) == 9
    assert result["series"][-1] == {"key": "other", "label": "Other"}
    assert result["buckets"][0]["aas"]["other"] == 1.5
    assert result["total_aas"] == 27.5
    filtered = load.bucket_samples([dict(at=1), dict(at=2)], rows, 900, 900, "waits", "users", "user9")
    assert filtered["buckets"][0]["peak"] == 10
    assert filtered["buckets"][0]["aas"] == {"CPU": 5}

@pytest.mark.parametrize("dimension,column", [("waits","wait_event"),("sql","query_key"),("hosts","client"),("applications","application"),("databases","datname"),("session_types","backend_type")])
def test_slices(dimension, column):
    row = activity()
    result = load.bucket_samples([dict(at=1)], [row], 900, 900, dimension)
    assert result["series"][0]["key"] == row[column]
    assert result["total_aas"] == 2

@pytest.mark.parametrize("version,expression", [(130000, "NULL::bigint AS query_id"), (140000, "query_id AS query_id"), (170000, "query_id AS query_id")])
def test_version_sql(version, expression):
    assert expression in load.load_query(version)
    assert "parallel worker" in load.load_query(version)
    assert "autovacuum worker" in load.load_query(version)


def test_normalize_comments_identifiers_limit_and_keys():
    assert load.normalize_sql("select /* private /* nested */ secret */ 1 -- private\n, \"t123\"") == "select ? , \"t123\""
    assert len(load.normalize_sql("x " * 2000)) == 2000
    assert load.statement_key(42, "select ?") == "q:42"
    assert load.statement_key(0, "select ?") == load.statement_key(None, "select ?")
    assert len(load.statement_key(None, "select ?")) == 18


@pytest.mark.parametrize("path", ["load", "load/top"])
def test_route_dimensions_validation(path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.metrics import router
    from connection_manager import connection_manager
    app = FastAPI()
    app.include_router(router)
    monkeypatch.setattr(connection_manager, "_pool", None)
    with TestClient(app) as client:
        param = "slice" if path == "load" else "dimension"
        for query in (f"{param}=invalid", "filter_dimension=invalid&filter_value=x", "filter_dimension=users", "filter_value=x", "window=42"):
            response = client.get(f"/api/metrics/{path}?{query}")
            assert response.status_code == 422
        assert client.get(f"/api/metrics/{path}").status_code == 409


@pytest.mark.asyncio
async def test_top_aas_wait_classes_and_rates(tmp_path, monkeypatch):
    import sqlite3
    import storage
    from services.load_queries import read_top
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    with sqlite3.connect(storage.DB_PATH) as db:
        db.executemany("INSERT INTO load_ticks VALUES (?, ?, 10)", [("a", 100), ("a", 110), ("a", 200)])
        for at, event, sessions in [(100, "CPU", 3), (100, "Lock:relation", 6), (110, "CPU", 3)]:
            db.execute("INSERT INTO load_activity VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       ("a", at, event, "q:1", "alice", "local", "app", "db", "client backend", sessions))
        db.execute("INSERT INTO load_statements VALUES (?, ?, ?, ?, ?)", ("a", "q:1", "1", "select $1", 200))
        db.executemany("INSERT INTO load_statement_stats VALUES (?, ?, ?, ?, ?, ?)",
                       [("a", 100, "1", 10, 20, 100), ("a", 200, "1", 30, 100, 200)])
        # Other targets and out-of-window snapshots must not affect rates.
        db.execute("INSERT INTO load_statement_stats VALUES (?, ?, ?, ?, ?, ?)", ("b", 200, "1", 900, 900, 900))
        db.execute("INSERT INTO load_statement_stats VALUES (?, ?, ?, ?, ?, ?)", ("a", 1000, "1", 900, 900, 900))
    result = await read_top("a", 900, 900)
    row = result["rows"][0]
    assert result["ticks"] == 3
    assert row["aas"] == 4
    assert row["by_wait_class"] == {"CPU": 2, "Lock": 2}
    assert row["calls_per_sec"] == .2
    assert row["rows_per_sec"] == .8
    assert row["avg_latency_ms"] == 5
    assert row["text"] == "select $1"
    assert result["rates_available"] and result["rates_note"] is None
    result = await read_top("a", 900, 900, "users", "waits", "CPU")
    assert result["rows"][0]["aas"] == 2
    assert result["rows"][0]["by_wait_class"] == {"CPU": 2}
    assert not (await read_top("a", 900, 900, "users", "users", "missing"))["rows"]


@pytest.mark.parametrize("span,calls,expected", [(59, 20, None), (60, 5, None), (60, 10, 0), (60, 70, 1)])
def test_rate_spans_reset_and_zero_calls(span, calls, expected):
    from services.load_queries import statement_rates
    result = statement_rates([dict(at=0, calls=10, rows=10, total_exec_time=100),
                              dict(at=span, calls=calls, rows=20, total_exec_time=200)])
    if expected is None:
        assert result is None
    else:
        assert result["calls_per_sec"] == expected
        assert result["avg_latency_ms"] == (100 / 60 if calls == 70 else None)


@pytest.mark.asyncio
async def test_snapshot_cadence_failure_and_generation(tmp_path, monkeypatch, caplog):
    import sqlite3
    import storage
    from contextlib import asynccontextmanager
    from connection_manager import connection_manager
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    class Pool:
        snapshots = 0
        fail = False
        swap = False
        installed = True
        metadata_calls = 0
        @asynccontextmanager
        async def acquire(self, **kwargs):
            yield self
        async def fetchrow(self, query, **kwargs):
            self.metadata_calls += 1
            return dict(reads_all_sessions=True, max_connections=100, server_version_num=140000)
        async def fetchval(self, query, **kwargs):
            return self.installed
        async def fetch(self, query, *args, **kwargs):
            if "FROM pg_stat_activity" in query:
                assert "query_id AS query_id" in query
                return [dict(wait_event="CPU", query_id=42, query="select 'sensitive'", usename="alice", client="local", application="app", datname="db", backend_type="client backend", sessions=1)]
            self.snapshots += 1
            assert args == ([42],)
            if self.fail:
                raise RuntimeError("private error")
            if self.swap:
                connection_manager.generation += 1
            from decimal import Decimal
            return [dict(queryid=42, calls=Decimal(100), rows=Decimal(200), total_exec_time=1000, query="select $1")]
    pool = Pool()
    monkeypatch.setattr(connection_manager, "_pool", pool)
    monkeypatch.setattr(connection_manager, "generation", 1)
    monkeypatch.setattr(load, "target_id", lambda p: "a")
    now = [100]
    monkeypatch.setattr(load.time, "time", lambda: now[0])
    sampler = load.LoadSampler()
    for at in (100, 110, 160):
        now[0] = at
        await sampler.sample()
    assert pool.snapshots == 2 and pool.metadata_calls == 1
    with sqlite3.connect(storage.DB_PATH) as db:
        assert db.execute("SELECT text FROM load_statements").fetchone() == ("select $1",)
        assert db.execute("SELECT count(*) FROM load_samples").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM load_statement_stats").fetchone() == (2,)
    pool.fail = True
    for at in (220, 230):
        now[0] = at
        await sampler.sample()
    assert pool.snapshots == 3
    assert len(caplog.records) == 1
    assert "private error" not in caplog.text
    assert "not accessible" in sampler.rates_note
    pool.fail, pool.swap = False, True
    now[0] = 280
    await sampler.sample()
    with sqlite3.connect(storage.DB_PATH) as db:
        assert db.execute("SELECT count(*) FROM load_ticks").fetchone() == (6,)
        assert db.execute("SELECT count(*) FROM load_statement_stats").fetchone() == (2,)
    pool.swap, pool.installed = False, False
    now[0] = 290
    await sampler.sample()
    assert "not installed" in sampler.rates_note
    assert pool.metadata_calls == 2


@pytest.mark.asyncio
async def test_null_query_id_reuses_known_id_for_same_text(tmp_path, monkeypatch):
    import sqlite3
    import storage
    from contextlib import asynccontextmanager
    from connection_manager import connection_manager
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    row = dict(wait_event="CPU", usename="u", client="local", application="a", datname="d",
               backend_type="client backend", sessions=1)
    class Pool:
        @asynccontextmanager
        async def acquire(self, **kwargs):
            yield self
        async def fetchrow(self, query, **kwargs):
            return dict(reads_all_sessions=True, max_connections=100, server_version_num=180000)
        async def fetchval(self, query, **kwargs):
            return False
        async def fetch(self, query, *args, **kwargs):
            # NULL row listed first: the sampler must still map it to the ID seen this tick.
            return [dict(row, query_id=None, query="UPDATE t SET a = 2 WHERE id = 9"),
                    dict(row, query_id=77, query="UPDATE t SET a = 1 WHERE id = 5"),
                    dict(row, query_id=None, query="SELECT 'other'")]
    monkeypatch.setattr(connection_manager, "_pool", Pool())
    monkeypatch.setattr(connection_manager, "generation", 1)
    monkeypatch.setattr(load, "target_id", lambda p: "a")
    await load.LoadSampler().sample()
    with sqlite3.connect(storage.DB_PATH) as db:
        keys = [k for (k,) in db.execute("SELECT query_key FROM load_activity ORDER BY query_key")]
    assert keys[:2] == ["q:77", "q:77"] and keys[2].startswith("t:")


@pytest.mark.asyncio
@pytest.mark.parametrize("slice,filter_dimension,filter_value", [
    ("sql", None, None), ("waits", None, None), ("users", "applications", "app2"), ("waits", "sql", "q:3"),
])
async def test_sql_aggregation_matches_python_bucketing(tmp_path, monkeypatch, slice, filter_dimension, filter_value):
    import random
    import sqlite3
    import storage
    from services.load_queries import bucket_samples, read_load, read_top
    monkeypatch.setattr(storage, "DB_PATH", str(tmp_path / "load.sqlite"))
    await storage.init_db()
    rng = random.Random(7)
    ticks = [dict(at=float(at)) for at in range(10, 900, 10)]
    rows = []
    for tick in ticks:
        for _ in range(rng.randint(0, 12)):
            k = rng.randint(0, 14)
            rows.append(dict(at=tick["at"], wait_event=rng.choice(["CPU", "Lock:relation", "IO:DataFileRead"]),
                             query_key=f"q:{k}", usename=f"user{k % 11}", client="local",
                             application=f"app{k % 4}", datname="db", backend_type="client backend",
                             sessions=rng.randint(1, 3)))
    with sqlite3.connect(storage.DB_PATH) as db:
        db.executemany("INSERT INTO load_ticks VALUES ('a', ?, 10)", [(t["at"],) for t in ticks])
        db.executemany("INSERT INTO load_activity VALUES ('a', :at, :wait_event, :query_key, :usename, :client, "
                       ":application, :datname, :backend_type, :sessions)", rows)
    expected = bucket_samples(ticks, rows, 900, 900, slice, filter_dimension, filter_value, {})
    actual = await read_load("a", 900, 900, slice, filter_dimension, filter_value)
    assert [s["key"] for s in actual["series"]] == [s["key"] for s in expected["series"]]
    assert actual["buckets"] == expected["buckets"]
    assert actual["latest"] == expected["latest"] and actual["total_aas"] == pytest.approx(expected["total_aas"])
    top = await read_top("a", 900, 900, slice, filter_dimension, filter_value)
    selected = [r for r in rows if filter_dimension is None or r[load.DIMENSIONS[filter_dimension]] == filter_value]
    column = load.DIMENSIONS[slice]
    for row in top["rows"]:
        total = sum(r["sessions"] for r in selected if r[column] == row["key"])
        assert row["aas"] == pytest.approx(total / len(ticks))
