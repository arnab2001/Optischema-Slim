"""Build a blocking forest from a single PostgreSQL activity snapshot.

Everything here is iterative: a migration queued in front of a thousand sessions
makes a chain a thousand deep (each queued waiter is blocked by everyone ahead of
it), and the page must still load during exactly that incident.
"""

from collections import deque

MAX_GRAPH_NODES = 400

# Nesting deeper than this is not readable; deeper waiters are counted, not nested.
MAX_DEPTH = 24


def _strongly_connected(children, order):
    """Tarjan's algorithm without recursion. Returns components with more than one pid."""
    index, low, on_stack, stack, components = {}, {}, set(), [], []
    for start in order:
        if start in index:
            continue
        work = [(start, 0)]
        while work:
            pid, i = work.pop()
            if i == 0:
                index[pid] = low[pid] = len(index)
                stack.append(pid)
                on_stack.add(pid)
            kids = children[pid]
            if i < len(kids):
                work.append((pid, i + 1))
                child = kids[i]
                if child not in index:
                    work.append((child, 0))
                elif child in on_stack:
                    low[pid] = min(low[pid], index[child])
                continue
            # All children done: fold their low-links in, then close the component.
            for child in kids:
                if child in on_stack:
                    low[pid] = min(low[pid], low[child])
            if low[pid] == index[pid]:
                component = []
                while True:
                    member = stack.pop()
                    on_stack.discard(member)
                    component.append(member)
                    if member == pid:
                        break
                if len(component) > 1:
                    components.append(sorted(component))
    return components


def _reachable(children, starts):
    seen, pending = set(starts), list(starts)
    while pending:
        for child in children[pending.pop()]:
            if child not in seen:
                seen.add(child)
                pending.append(child)
    return seen


def _blocked_totals(involved, children, cycle_by_pid):
    """Sessions transitively waiting on each pid, from one pass over the SCC condensation.

    Cycle members share a component, so each counts its partners as waiting on it, as a
    plain reachability walk would. Bitmasks keep a thousand-deep queue fast.
    """
    component = {pid: id(cycle_by_pid[pid]) if pid in cycle_by_pid else pid for pid in involved}
    bit = {pid: 1 << i for i, pid in enumerate(involved)}
    members, kids = {}, {}
    for pid in involved:
        c = component[pid]
        members[c] = members.get(c, 0) | bit[pid]
        kids.setdefault(c, set()).update(component[k] for k in children[pid]
                                         if k in component and component[k] != c)
    indegree = {c: 0 for c in members}
    for c in kids:
        for k in kids[c]:
            indegree[k] += 1
    order = [c for c, n in indegree.items() if n == 0]
    for c in order:
        for k in kids[c]:
            indegree[k] -= 1
            if indegree[k] == 0:
                order.append(k)
    below = {}
    for c in reversed(order):
        mask = 0
        for k in kids[c]:
            mask |= members[k] | below[k]
        below[c] = mask
    return {pid: bin(below[component[pid]] | members[component[pid]]).count("1") - 1
            for pid in involved}


def _build_graph(sessions, children, root_pids, cycle_by_pid):
    involved = {p for p, s in sessions.items() if children[p] or s["blocked_by"]}
    # Seed every root before visiting any descendants, including isolated cycles.
    pending = deque(dict.fromkeys(root_pids))
    seen = set(pending)
    kept = []
    while pending and len(kept) < MAX_GRAPH_NODES:
        pid = pending.popleft()
        kept.append(pid)
        for child in children[pid]:
            if child not in seen:
                seen.add(child)
                pending.append(child)
    fields = (
        "pid", "usename", "application_name", "client_addr", "datname", "state",
        "backend_type", "query", "transaction_age_seconds", "waiting_seconds",
        "locktype", "mode", "relation", "transactionid", "virtualxid",
    )
    blocked_total = _blocked_totals(involved, children, cycle_by_pid)
    nodes = []
    for pid in kept:
        session = sessions[pid]
        # A session of another role is in the snapshot, but without pg_read_all_stats
        # its details are masked; draw it like a blocker this role cannot see.
        masked = session.get("query") == "<insufficient privilege>"
        nodes.append(dict(
            {field: session.get(field) for field in fields},
            unknown=bool(session.get("unknown")) or masked,
            root=bool(children[pid]) and not session["blocked_by"],
            in_cycle=pid in cycle_by_pid,
            blocks=len(children[pid]),
            blocked_total=blocked_total[pid],
        ))
    retained = set(kept)
    # In a lock queue every waiter is blocked by everyone ahead of it, which would draw
    # O(n^2) arrows. Skip an arrow when another blocker of the same waiter already waits
    # on that blocker: the path through it shows the same dependency. Bitmasks keep this
    # linear in the number of arrows drawn.
    index = {pid: i for i, pid in enumerate(kept)}
    masks = {pid: sum(1 << index[b] for b in set(sessions[pid]["blocked_by"]) if b in index) for pid in kept}
    edges = []
    implied = 0
    for waiter in kept:
        session = sessions[waiter]
        target = (session.get("relation")
                  or (f"transaction {session['transactionid']}" if session.get("transactionid") else None)
                  or (f"virtual transaction {session['virtualxid']}" if session.get("virtualxid") else None)
                  or session.get("locktype"))
        blockers = [b for b in dict.fromkeys(session["blocked_by"]) if b in retained]
        # Only blockers outside the waiter's own cycle may imply an arrow: inside a
        # cycle each member "covers" the other, which would hide the arrow into it.
        own_cycle = cycle_by_pid.get(waiter)
        covered = 0
        for blocker in blockers:
            if own_cycle is None or cycle_by_pid.get(blocker) is not own_cycle:
                covered |= masks[blocker]
        direct = [b for b in blockers if b in cycle_by_pid or not covered >> index[b] & 1]
        if not direct:
            direct = blockers
        implied += len(blockers) - len(direct)
        for blocker in direct:
            edges.append({
                "from": blocker, "to": waiter, "mode": session.get("mode"),
                "locktype": session.get("locktype"), "target": target,
                "in_cycle": blocker in cycle_by_pid and
                cycle_by_pid[blocker] is cycle_by_pid.get(waiter),
            })
    return {"nodes": nodes, "edges": edges, "implied_edges": implied,
            "truncated": len(involved) - len(kept)}


def build_lock_tree(sessions):
    sessions = {s["pid"]: dict(s) for s in sessions}
    for pid, session in sessions.items():
        # A parallel query can report its own pid as a blocker; that is not a wait
        # on another session, and treating it as one would show a false deadlock.
        session["blocked_by"] = [b for b in dict.fromkeys(session.get("blocked_by") or []) if b != pid]
    # A blocker can be missing from the snapshot: a role the monitoring user cannot
    # see, a process that just exited, or a prepared transaction (pg_blocking_pids
    # reports those as pid 0). Keep its waiters visible under a placeholder root.
    for session in list(sessions.values()):
        for blocker in session["blocked_by"]:
            if blocker not in sessions:
                sessions[blocker] = {
                    "pid": blocker, "blocked_by": [], "unknown": True,
                    "state": "prepared transaction" if blocker == 0 else None,
                }
    children = {pid: [] for pid in sessions}
    for pid, session in sessions.items():
        for blocker in session["blocked_by"]:
            children[blocker].append(pid)
    for waiting in children.values():
        waiting.sort()

    cycles = sorted(_strongly_connected(children, sorted(sessions)))
    cycle_by_pid = {pid: cycle for cycle in cycles for pid in cycle}
    natural_roots = [pid for pid, s in sessions.items() if children[pid] and not s["blocked_by"]]
    # A cycle under a real root is already shown there; only a cycle nothing
    # reaches (a deadlock in progress) needs its own representative root.
    reached = _reachable(children, natural_roots)
    root_pids = natural_roots + [cycle[0] for cycle in cycles if cycle[0] not in reached]

    def rank(pid):
        subtree = _reachable(children, [pid])
        waits = [sessions[p].get("waiting_seconds") or 0 for p in subtree]
        return (-(len(subtree) - 1), -max(waits), pid)

    root_pids.sort(key=rank)
    expanded = set()

    def make(pid, parent):
        result = dict(sessions[pid], children=[])
        blockers = result["blocked_by"]
        if parent is not None and len(blockers) > 1:
            result["also_blocked_by"] = [p for p in blockers if p != parent]
        if pid in cycle_by_pid:
            result.update(in_cycle=True, cycle_pids=cycle_by_pid[pid])
        return result

    roots = []
    for root in root_pids:
        top = make(root, None)
        roots.append(top)
        work = [(top, root, 0)]
        while work:
            node, pid, depth = work.pop()
            if pid in expanded:
                node["expanded_elsewhere"] = True
                continue
            expanded.add(pid)
            if depth >= MAX_DEPTH and children[pid]:
                deeper = _reachable(children, [pid]) - {pid} - expanded
                node["deeper_waiting"] = len(deeper)
                expanded.update(deeper)
                continue
            # Children are expanded in order; pushing in reverse keeps that order.
            kids = [make(child, pid) for child in children[pid]]
            node["children"] = kids
            for kid, child in reversed(list(zip(kids, children[pid]))):
                work.append((kid, child, depth + 1))

    return {
        "roots": roots,
        "graph": _build_graph(sessions, children, root_pids, cycle_by_pid),
        "cycles": cycles,
        "summary": {
            "blocked_sessions": sum(bool(s["blocked_by"]) for s in sessions.values()),
            "root_blockers": len(root_pids),
            "longest_wait_seconds": max((s.get("waiting_seconds") or 0 for s in sessions.values()), default=0),
            "idle_in_transaction_roots": sum(sessions[p].get("state") == "idle in transaction" for p in natural_roots),
        },
    }
