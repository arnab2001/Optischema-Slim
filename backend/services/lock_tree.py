"""Build a blocking forest from a single PostgreSQL activity snapshot."""


def build_lock_tree(sessions):
    sessions = {s["pid"]: dict(s) for s in sessions}
    # A blocker can be missing from the snapshot: a role the monitoring user cannot
    # see, a process that just exited, or a prepared transaction (pg_blocking_pids
    # reports those as pid 0). Keep its waiters visible under a placeholder root.
    for session in list(sessions.values()):
        for blocker in session.get("blocked_by") or []:
            if blocker not in sessions:
                sessions[blocker] = {
                    "pid": blocker, "blocked_by": [], "unknown": True,
                    "state": "prepared transaction" if blocker == 0 else None,
                }
    children = {pid: [] for pid in sessions}
    for pid, session in sessions.items():
        session["blocked_by"] = list(dict.fromkeys(session.get("blocked_by") or []))
        for blocker in session["blocked_by"]:
            if blocker in children:
                children[blocker].append(pid)
    for waiting in children.values():
        waiting.sort()

    # Tarjan's strongly connected components distinguish cycles from shared children.
    indices, low, stack, on_stack, cycles = {}, {}, [], set(), []

    def connect(pid):
        indices[pid] = low[pid] = len(indices)
        stack.append(pid)
        on_stack.add(pid)
        for child in children[pid]:
            if child not in indices:
                connect(child)
                low[pid] = min(low[pid], low[child])
            elif child in on_stack:
                low[pid] = min(low[pid], indices[child])
        if low[pid] == indices[pid]:
            component = []
            while True:
                member = stack.pop()
                on_stack.remove(member)
                component.append(member)
                if member == pid:
                    break
            if len(component) > 1 or pid in children[pid]:
                cycles.append(sorted(component))

    for pid in sorted(sessions):
        if pid not in indices:
            connect(pid)
    cycles.sort()
    cycle_by_pid = {pid: cycle for cycle in cycles for pid in cycle}
    natural_roots = [pid for pid, s in sessions.items() if children[pid] and not s["blocked_by"]]
    root_pids = natural_roots + [cycle[0] for cycle in cycles]

    def rank(pid):
        reached, pending = {pid}, list(children[pid])
        while pending:
            child = pending.pop()
            if child not in reached:
                reached.add(child)
                pending.extend(children[child])
        waits = [sessions[p].get("waiting_seconds") or 0 for p in reached]
        return (-(len(reached) - 1), -max(waits), pid)

    root_pids.sort(key=rank)
    expanded = set()

    def node(pid, parent=None):
        result = dict(sessions[pid], children=[])
        blockers = result["blocked_by"]
        if parent is not None and len(blockers) > 1:
            result["also_blocked_by"] = [p for p in blockers if p != parent]
        if pid in cycle_by_pid:
            result.update(in_cycle=True, cycle_pids=cycle_by_pid[pid])
        if pid in expanded:
            result["expanded_elsewhere"] = True
            return result
        expanded.add(pid)
        result["children"] = [node(child, pid) for child in children[pid]]
        return result

    return {
        "roots": [node(pid) for pid in root_pids],
        "cycles": cycles,
        "summary": {
            "blocked_sessions": sum(bool(s["blocked_by"]) for s in sessions.values()),
            "root_blockers": len(root_pids),
            "longest_wait_seconds": max((s.get("waiting_seconds") or 0 for s in sessions.values()), default=0),
            "idle_in_transaction_roots": sum(sessions[p].get("state") == "idle in transaction" for p in natural_roots),
        },
    }
