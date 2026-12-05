"""Build a blocking forest from a single PostgreSQL activity snapshot.

Everything here is iterative: a migration queued in front of a thousand sessions
makes a chain a thousand deep (each queued waiter is blocked by everyone ahead of
it), and the page must still load during exactly that incident.
"""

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
        "cycles": cycles,
        "summary": {
            "blocked_sessions": sum(bool(s["blocked_by"]) for s in sessions.values()),
            "root_blockers": len(root_pids),
            "longest_wait_seconds": max((s.get("waiting_seconds") or 0 for s in sessions.values()), default=0),
            "idle_in_transaction_roots": sum(sessions[p].get("state") == "idle in transaction" for p in natural_roots),
        },
    }
