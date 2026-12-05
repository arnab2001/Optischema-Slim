"""Dimension aggregation over successful active-session snapshots."""
from collections import defaultdict

import aiosqlite
import storage

BUCKET_SECONDS = {900: 15, 3600: 60, 21600: 360, 86400: 1440}
DIMENSIONS = dict(waits="wait_event", sql="query_key", users="usename", hosts="client",
                  applications="application", databases="datname", session_types="backend_type")


def describe(key, dimension, statements):
    result = dict(key=key, label=key)
    if dimension == "sql":
        statement = statements.get(key, {})
        text = statement.get("text", key)
        result.update(label=text[:120], text=text, query_id=statement.get("query_id"))
    elif dimension == "waits":
        result["wait_class"] = key.split(":", 1)[0]
    return result


def filtered(rows, dimension, value):
    return [r for r in rows if dimension is None or r[DIMENSIONS[dimension]] == value]


def bucket_samples(ticks, rows, window, now, slice="waits", filter_dimension=None,
                   filter_value=None, statements=None):
    size = BUCKET_SECONDS[window]
    first, last = int((now - window) // size) * size, int(now // size) * size
    counts = {t["at"]: defaultdict(int) for t in ticks if now - window <= t["at"] <= now}
    totals = defaultdict(int)
    for row in filtered(rows, filter_dimension, filter_value):
        if row["at"] in counts:
            key = row[DIMENSIONS[slice]]
            counts[row["at"]][key] += row["sessions"]
            totals[key] += row["sessions"]
    keys = sorted(totals, key=lambda k: (-totals[k], k))[:8]
    series = [describe(k, slice, statements or {}) for k in keys]
    if len(totals) > 8:
        series.append(dict(key="other", label="Other"))
    grouped = defaultdict(list)
    for at, values in counts.items():
        merged = defaultdict(int)
        for key, value in values.items():
            merged[key if key in keys else "other"] += value
        counts[at] = dict(merged)
        grouped[int(at // size) * size].append(merged)
    buckets = []
    for start in range(first, last + 1, size):
        samples = grouped[start]
        buckets.append(dict(start=start, samples=len(samples),
                            aas={s["key"]: sum(v.get(s["key"], 0) for v in samples) / len(samples)
                                 for s in series} if samples else None,
                            peak=max(sum(v.values()) for v in samples) if samples else None))
    return dict(bucket_seconds=size, series=series, buckets=buckets, slice=slice,
                filter=dict(dimension=filter_dimension, value=filter_value) if filter_dimension else None,
                latest=counts[max(counts)] if counts else {}, latest_at=max(counts) if counts else None,
                total_aas=sum(totals.values()) / len(counts) if counts else 0)


async def read_window(target, window, now):
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("BEGIN")
        params = (target, now - window, now)
        async def fetch(query, args=params):
            return [dict(r) for r in await (await db.execute(query, args)).fetchall()]
        ticks = await fetch("SELECT at FROM load_ticks WHERE target=? AND at BETWEEN ? AND ? ORDER BY at")
        rows = await fetch("SELECT * FROM load_activity WHERE target=? AND at BETWEEN ? AND ?")
        statements = await fetch("SELECT * FROM load_statements WHERE target=?", (target,))
        stats = await fetch("SELECT * FROM load_statement_stats WHERE target=? AND at BETWEEN ? AND ? ORDER BY at")
    return ticks, rows, {s["query_key"]: s for s in statements}, stats


async def read_load(target, window, now, slice="waits", filter_dimension=None, filter_value=None):
    ticks, rows, statements, _ = await read_window(target, window, now)
    return bucket_samples(ticks, rows, window, now, slice, filter_dimension, filter_value, statements)


def statement_rates(snapshots):
    if len(snapshots) < 2 or snapshots[-1]["at"] - snapshots[0]["at"] < 60:
        return None
    # An intermediate reset also invalidates an otherwise positive endpoint delta.
    for before, after in zip(snapshots, snapshots[1:]):
        if any(after[k] < before[k] for k in ("calls", "rows", "total_exec_time")):
            return None
    first, last = snapshots[0], snapshots[-1]
    seconds = last["at"] - first["at"]
    calls = last["calls"] - first["calls"]
    return dict(calls_per_sec=calls / seconds, rows_per_sec=(last["rows"] - first["rows"]) / seconds,
                avg_latency_ms=(last["total_exec_time"] - first["total_exec_time"]) / calls if calls else None)


async def read_top(target, window, now, dimension="sql", filter_dimension=None, filter_value=None,
                   rates_note=None):
    ticks, activity, statements, stats = await read_window(target, window, now)
    totals, waits = defaultdict(int), defaultdict(lambda: defaultdict(int))
    tick_times = {t["at"] for t in ticks}
    for row in filtered(activity, filter_dimension, filter_value):
        if row["at"] not in tick_times:
            continue
        key = row[DIMENSIONS[dimension]]
        totals[key] += row["sessions"]
        waits[key][row["wait_event"].split(":", 1)[0]] += row["sessions"]
    snapshots = defaultdict(list)
    for stat in stats:
        snapshots[stat["query_id"]].append(stat)
    rows, available = [], False
    for key in sorted(totals, key=lambda k: (-totals[k], k))[:25]:
        row = describe(key, dimension, statements)
        row.update(aas=totals[key] / len(ticks),
                   by_wait_class={k: v / len(ticks) for k, v in waits[key].items()})
        if dimension == "sql":
            rates = statement_rates(snapshots[row["query_id"]])
            row.update(rates or dict(calls_per_sec=None, rows_per_sec=None, avg_latency_ms=None))
            available |= rates is not None
        rows.append(row)
    note = None
    if dimension == "sql" and not available:
        note = rates_note or ("SQL rates require PostgreSQL 14+ and non-zero query IDs."
                             if rows and not any(r.get("query_id") for r in rows)
                             else "Not enough snapshots yet: SQL rates need at least 60 seconds without a statistics reset.")
    return dict(target=target, window=window, dimension=dimension, ticks=len(ticks), rows=rows,
                rates_available=available, rates_note=note)
