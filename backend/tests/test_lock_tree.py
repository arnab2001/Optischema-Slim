from contextlib import asynccontextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from connection_manager import connection_manager
from routers.locks import router
from services.lock_tree import build_lock_tree


def session(pid, blocked_by=(), wait=None, **fields):
    return dict(pid=pid, blocked_by=list(blocked_by), waiting_seconds=wait,
                state="active", **fields)


def test_chain():
    result = build_lock_tree([session(1), session(2, [1], 12), session(3, [2], 5)])
    root, = result["roots"]
    assert root["pid"] == 1
    assert root["children"][0]["pid"] == 2
    assert root["children"][0]["children"][0]["pid"] == 3
    assert result["summary"] == dict(blocked_sessions=2, root_blockers=1,
                                     longest_wait_seconds=12, idle_in_transaction_roots=0)


def test_roots_rank_by_distinct_descendants_then_wait():
    rows = [session(1), session(2, [1], 100), session(3), session(4, [3], 5),
            session(5, [4], 2), session(6), session(7, [6], 200)]
    rows[2]["state"] = "idle in transaction"
    result = build_lock_tree(rows)
    assert [n["pid"] for n in result["roots"]] == [3, 6, 1]
    assert result["summary"]["idle_in_transaction_roots"] == 1


def test_multiple_blockers_expand_only_once_without_mutating_input():
    rows = [session(1), session(2), session(3, [1, 2, 2], 4), session(4, [3], 2)]
    result = build_lock_tree(rows)
    first, second = result["roots"]
    a, b = first["children"][0], second["children"][0]
    assert a["also_blocked_by"] == [2]
    assert a["children"][0]["pid"] == 4
    assert b["also_blocked_by"] == [1]
    assert b["children"] == [] and b["expanded_elsewhere"] is True
    assert result["summary"]["blocked_sessions"] == 2
    assert "children" not in rows[0]


def test_queued_waiter_appears_under_holder_and_earlier_waiter():
    result = build_lock_tree([session(10), session(20, [10], 8),
                              session(30, [10, 20], 4), session(40, [30], 2)])
    root, = result["roots"]
    second, third = root["children"]
    queued = second["children"][0]
    assert queued["pid"] == 30
    assert queued["also_blocked_by"] == [10]
    assert queued["children"][0]["pid"] == 40
    assert third["pid"] == 30 and third["also_blocked_by"] == [20]
    assert third["expanded_elsewhere"] is True and third["children"] == []
    assert result["summary"]["blocked_sessions"] == 3


@pytest.mark.parametrize("pids", [[1, 2], [1, 2, 3]])
def test_cycles_have_one_representative_and_finite_children(pids):
    rows = [session(pid, [pids[i - 1]], 3) for i, pid in enumerate(pids)]
    result = build_lock_tree(rows)
    assert result["cycles"] == [pids]
    root, = result["roots"]
    assert root["pid"] == 1 and root["in_cycle"] is True
    node = root
    for _ in pids:
        node, = node["children"]
    assert node["pid"] == 1 and node["children"] == []
    assert result["summary"]["blocked_sessions"] == len(pids)


def test_empty():
    assert build_lock_tree([]) == dict(roots=[], cycles=[], graph=dict(nodes=[], edges=[], implied_edges=0, truncated=0), summary=dict(
        blocked_sessions=0, root_blockers=0, longest_wait_seconds=0, idle_in_transaction_roots=0))


class Pool:
    def __init__(self, rows, swap=False):
        self.rows = rows
        self.calls = 0
        self.swap = swap

    @asynccontextmanager
    async def acquire(self):
        yield self

    async def fetchval(self, query):
        return "180007"

    async def fetch(self, query):
        self.queries = getattr(self, "queries", []) + [query]
        self.calls += 1
        if self.swap:
            connection_manager.generation += 1
        return self.rows


def client_for(monkeypatch, pool):
    monkeypatch.setattr(connection_manager, "_pool", pool)
    monkeypatch.setattr(connection_manager, "generation", 1)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def test_endpoint_snapshot(monkeypatch):
    pool = Pool([dict(session(1), reads_all_sessions=True),
                 dict(session(2, [1], 4, relation="t", mode="AccessShareLock"), reads_all_sessions=True)])
    with client_for(monkeypatch, pool) as client:
        response = client.get("/api/locks/tree")
    assert response.status_code == 200
    data = response.json()
    assert data["reads_all_sessions"] is True
    assert data["roots"][0]["children"][0]["relation"] == "t"
    assert data["summary"]["blocked_sessions"] == 1
    assert data["graph"]["edges"] == [dict(**{"from": 1, "to": 2}, mode="AccessShareLock",
                                         locktype=None, target="t", in_cycle=False)]
    assert pool.calls == 1


def test_empty_snapshot_retains_permissions(monkeypatch):
    with client_for(monkeypatch, Pool([dict(pid=None, reads_all_sessions=False)])) as client:
        data = client.get("/api/locks/tree").json()
    assert data["reads_all_sessions"] is False
    assert data["roots"] == []


def test_disconnected(monkeypatch):
    with client_for(monkeypatch, None) as client:
        response = client.get("/api/locks/tree")
    assert response.status_code == 409
    assert "Connect" in response.json()["detail"]


def test_connection_changed_during_snapshot(monkeypatch):
    with client_for(monkeypatch, Pool([], swap=True)) as client:
        assert client.get("/api/locks/tree").status_code == 409


def test_blocker_missing_from_snapshot_becomes_placeholder_root():
    from services.lock_tree import build_lock_tree
    tree = build_lock_tree([
        {"pid": 20, "blocked_by": [999], "waiting_seconds": 5},
        {"pid": 21, "blocked_by": [0], "waiting_seconds": 2},
    ])
    roots = {root["pid"]: root for root in tree["roots"]}
    assert roots[999]["unknown"] is True and [c["pid"] for c in roots[999]["children"]] == [20]
    assert roots[0]["state"] == "prepared transaction" and [c["pid"] for c in roots[0]["children"]] == [21]
    assert tree["summary"]["blocked_sessions"] == 2


def test_wait_start_uses_pg_locks_waitstart_from_postgres_14():
    from routers.locks import snapshot_sql
    assert "waitstart AS waitstart" in snapshot_sql("140000")
    assert "COALESCE(l.waitstart, state_change)" in snapshot_sql("140000")
    old = snapshot_sql("130012")
    assert "NULL::timestamptz AS waitstart" in old and "{waitstart}" not in old


def test_thousand_deep_queue_does_not_hit_recursion_limit():
    from services.lock_tree import MAX_DEPTH, build_lock_tree
    # Each queued waiter is blocked by the holder and by everyone ahead of it.
    n = 1200
    sessions = [{"pid": 1, "blocked_by": [], "state": "idle in transaction"}]
    sessions += [{"pid": p, "blocked_by": list(range(1, p))[-3:], "waiting_seconds": 1} for p in range(2, n + 1)]
    tree = build_lock_tree(sessions)
    assert tree["summary"]["blocked_sessions"] == n - 1 and tree["summary"]["root_blockers"] == 1
    depth, node = 0, tree["roots"][0]
    while node["children"]:
        node, depth = node["children"][0], depth + 1
    assert depth == MAX_DEPTH and node["deeper_waiting"] > 0
    import json
    json.dumps(tree)  # serialises without hitting a nesting limit


def test_self_pid_is_not_a_deadlock():
    from services.lock_tree import build_lock_tree
    tree = build_lock_tree([{"pid": 5, "blocked_by": [5]}])
    assert tree["cycles"] == [] and tree["summary"]["blocked_sessions"] == 0


def test_cycle_under_a_natural_root_adds_no_extra_root():
    from services.lock_tree import build_lock_tree
    tree = build_lock_tree([
        {"pid": 1, "blocked_by": []},
        {"pid": 2, "blocked_by": [3, 1]},
        {"pid": 3, "blocked_by": [2]},
    ])
    assert [r["pid"] for r in tree["roots"]] == [1]
    assert tree["summary"]["root_blockers"] == 1 and tree["cycles"] == [[2, 3]]

def test_graph_chain_and_counts():
    graph = build_lock_tree([session(1), session(2, [1], 12, mode="ShareLock", relation="orders"),
                             session(3, [2], 5), session(99, [99])])["graph"]
    nodes = {n["pid"]: n for n in graph["nodes"]}
    assert set(nodes) == {1, 2, 3}
    assert [(nodes[p]["blocks"], nodes[p]["blocked_total"]) for p in (1, 2, 3)] == [(1, 2), (1, 1), (0, 0)]
    assert [nodes[p]["root"] for p in (1, 2, 3)] == [True, False, False]
    assert graph["edges"][0] == dict(**{"from": 1, "to": 2}, mode="ShareLock", locktype=None, target="orders", in_cycle=False)


def test_graph_multiple_blockers_and_distinct_descendants():
    graph = build_lock_tree([session(1), session(2, [1]), session(3, [1, 2, 2]),
                             session(4, [3])])["graph"]
    # 1 -> 3 is implied by 1 -> 2 -> 3, so it is not drawn.
    assert {(e["from"], e["to"]) for e in graph["edges"]} == {(1, 2), (2, 3), (3, 4)}
    assert graph["implied_edges"] == 1
    assert {n["pid"]: n["blocked_total"] for n in graph["nodes"]} == {1: 3, 2: 2, 3: 1, 4: 0}


def test_graph_lock_queue_draws_one_arrow_per_waiter():
    # Each queued waiter is blocked by everyone ahead of it.
    sessions = [session(1)] + [session(p, list(range(1, p))) for p in range(2, 301)]
    graph = build_lock_tree(sessions)["graph"]
    assert {(e["from"], e["to"]) for e in graph["edges"]} == {(p - 1, p) for p in range(2, 301)}
    assert graph["implied_edges"] == sum(range(1, 299))


def test_graph_independent_blockers_both_drawn():
    graph = build_lock_tree([session(1), session(2), session(3, [1, 2])])["graph"]
    assert {(e["from"], e["to"]) for e in graph["edges"]} == {(1, 3), (2, 3)}
    assert graph["implied_edges"] == 0


def test_graph_cycle_edges_only_within_same_cycle():
    graph = build_lock_tree([session(1), session(2, [1, 3]), session(3, [2]),
                             session(4, [3, 5]), session(5, [4])])["graph"]
    assert {(e["from"], e["to"]) for e in graph["edges"] if e["in_cycle"]} == {(2, 3), (3, 2), (4, 5), (5, 4)}
    assert {n["pid"]: n["blocked_total"] for n in graph["nodes"]} == {1: 4, 2: 3, 3: 3, 4: 1, 5: 1}


@pytest.mark.parametrize("fields,target", [
    ({"relation": "orders"}, "orders"),
    ({"transactionid": "42"}, "transaction 42"),
    ({"virtualxid": "3/7"}, "virtual transaction 3/7"),
    ({"locktype": "advisory"}, "advisory"),
])
def test_graph_placeholders_and_targets(fields, target):
    graph = build_lock_tree([session(10, [999, 0], **fields)])["graph"]
    nodes = {n["pid"]: n for n in graph["nodes"]}
    assert nodes[999]["unknown"] and nodes[999]["root"]
    assert nodes[0]["unknown"] and nodes[0]["state"] == "prepared transaction"
    assert {e["target"] for e in graph["edges"]} == {target}
    assert len(graph["edges"]) == 2


def test_graph_cap_preserves_roots_and_breadth_first_neighbors():
    rows = [session(1)] + [session(p, [p - 1]) for p in range(2, 1201)]
    rows += [session(2000), session(2001, [2000])]
    graph = build_lock_tree(rows)["graph"]
    pids = {n["pid"] for n in graph["nodes"]}
    assert len(pids) == 400 and graph["truncated"] == 802
    assert {1, 2, 2000, 2001} <= pids
    assert 399 not in pids
    assert all(e["from"] in pids and e["to"] in pids for e in graph["edges"])
    assert next(n for n in graph["nodes"] if n["pid"] == 1)["blocked_total"] == 1199


def test_graph_rootless_cycle_and_disconnected_sessions():
    graph = build_lock_tree([session(1, [2]), session(2, [1]), session(3, [2]),
                             session(9)])["graph"]
    assert {n["pid"] for n in graph["nodes"]} == {1, 2, 3}
    assert not any(n["root"] for n in graph["nodes"])
    assert {n["pid"]: n["blocked_total"] for n in graph["nodes"]} == {1: 2, 2: 2, 3: 0}
    assert graph["truncated"] == 0


def test_graph_keeps_arrows_into_a_cycle():
    graph = build_lock_tree([session(1), session(2, [1, 3]), session(3, [1, 2])])["graph"]
    pairs = {(e["from"], e["to"]) for e in graph["edges"]}
    assert {(1, 2), (1, 3), (2, 3), (3, 2)} <= pairs
    assert {n["pid"]: n["blocked_total"] for n in graph["nodes"]}[1] == 2


def test_graph_marks_masked_sessions_hidden():
    graph = build_lock_tree([session(1, query="<insufficient privilege>"), session(2, [1])])["graph"]
    nodes = {n["pid"]: n for n in graph["nodes"]}
    assert nodes[1]["unknown"] and not nodes[2]["unknown"]


def test_graph_full_queue_counts_are_fast():
    import time
    sessions = [session(1)] + [session(p, list(range(1, p))) for p in range(2, 1201)]
    start = time.perf_counter()
    graph = build_lock_tree(sessions)["graph"]
    assert time.perf_counter() - start < 5
    totals = {n["pid"]: n["blocked_total"] for n in graph["nodes"]}
    assert totals[1] == 1199 and totals[2] == 1198
    assert graph["truncated"] == 800
