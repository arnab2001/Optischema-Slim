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
                   filter_value=None, statements=None, top=None):
    """Average snapshots per bucket; unobserved buckets stay null.

    `top` is (keys, has_other) when SQL already picked the top series and merged the
    rest into "other"; rows are then pre-filtered, so the filter is not applied again.
    """
    size = BUCKET_SECONDS[window]
    first, last = int((now - window) // size) * size, int(now // size) * size
    counts = {t["at"]: defaultdict(int) for t in ticks if now - window <= t["at"] <= now}
    totals = defaultdict(int)
    for row in rows if top else filtered(rows, filter_dimension, filter_value):
        if row["at"] in counts:
            key = row[DIMENSIONS[slice]]
            counts[row["at"]][key] += row["sessions"]
            totals[key] += row["sessions"]
    keys = top[0] if top else sorted(totals, key=lambda k: (-totals[k], k))[:8]
    series = [describe(k, slice, statements or {}) for k in keys]
    if (top[1] if top else len(totals) > 8):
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


def _where(filter_dimension, filter_value):
    clause = "target=? AND at BETWEEN ? AND ?"
    if filter_dimension:
        clause += f" AND {DIMENSIONS[filter_dimension]}=?"
    return clause, ((filter_value,) if filter_dimension else ())


WAIT_CLASS = "CASE WHEN instr(wait_event, ':') > 0 THEN substr(wait_event, 1, instr(wait_event, ':') - 1) ELSE wait_event END"


async def read_load(target, window, now, slice="waits", filter_dimension=None, filter_value=None):
    """Aggregate in SQLite: a day of samples can hold hundreds of thousands of rows."""
    column = DIMENSIONS[slice]  # validated names only; never user text
    where, extra = _where(filter_dimension, filter_value)
    params = (target, now - window, now, *extra)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("BEGIN")
        ticks = await (await db.execute(
            "SELECT at FROM load_ticks WHERE target=? AND at BETWEEN ? AND ? ORDER BY at",
            (target, now - window, now))).fetchall()
        ranked = await (await db.execute(
            f"SELECT {column} AS k FROM load_activity WHERE {where} GROUP BY k ORDER BY sum(sessions) DESC, k LIMIT 9",
            params)).fetchall()
        keys = [r["k"] for r in ranked[:8]]
        marks = ",".join("?" * len(keys)) or "NULL"
        rows = await (await db.execute(
            f"SELECT at, CASE WHEN {column} IN ({marks}) THEN {column} END AS k, sum(sessions) AS sessions "
            f"FROM load_activity WHERE {where} GROUP BY at, k", (*keys, *params))).fetchall()
        statements = {}
        if slice == "sql" and keys:
            found = await (await db.execute(
                f"SELECT * FROM load_statements WHERE target=? AND query_key IN ({marks})",
                (target, *keys))).fetchall()
            statements = {r["query_key"]: dict(r) for r in found}
    rows = [{"at": r["at"], column: "other" if r["k"] is None else r["k"], "sessions": r["sessions"]} for r in rows]
    return bucket_samples(ticks, rows, window, now, slice, filter_dimension, filter_value,
                          statements, top=(keys, len(ranked) > 8))


async def read_top(target, window, now, dimension="sql", filter_dimension=None, filter_value=None,
                   rates_note=None):
    column = DIMENSIONS[dimension]
    where, extra = _where(filter_dimension, filter_value)
    params = (target, now - window, now, *extra)
    async with aiosqlite.connect(storage.DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("BEGIN")
        ticks = (await (await db.execute(
            "SELECT count(*) FROM load_ticks WHERE target=? AND at BETWEEN ? AND ?",
            (target, now - window, now))).fetchone())[0]
        ranked = await (await db.execute(
            f"SELECT {column} AS k FROM load_activity WHERE {where} GROUP BY k ORDER BY sum(sessions) DESC, k LIMIT 25",
            params)).fetchall()
        keys = [r["k"] for r in ranked]
        marks = ",".join("?" * len(keys)) or "NULL"
        split = await (await db.execute(
            f"SELECT {column} AS k, {WAIT_CLASS} AS wait_class, sum(sessions) AS sessions FROM load_activity "
            f"WHERE {where} AND {column} IN ({marks}) GROUP BY k, wait_class", (*params, *keys))).fetchall()
        statements, snapshots = {}, defaultdict(list)
        if dimension == "sql" and keys:
            found = await (await db.execute(
                f"SELECT * FROM load_statements WHERE target=? AND query_key IN ({marks})", (target, *keys))).fetchall()
            statements = {r["query_key"]: dict(r) for r in found}
            ids = [s["query_id"] for s in statements.values() if s["query_id"]]
            if ids:
                stats = await (await db.execute(
                    f"SELECT * FROM load_statement_stats WHERE target=? AND at BETWEEN ? AND ? "
                    f"AND query_id IN ({','.join('?' * len(ids))}) ORDER BY at",
                    (target, now - window, now, *ids))).fetchall()
                for stat in stats:
                    snapshots[stat["query_id"]].append(dict(stat))
    totals, waits = defaultdict(int), defaultdict(lambda: defaultdict(int))
    for r in split:
        totals[r["k"]] += r["sessions"]
        waits[r["k"]][r["wait_class"]] += r["sessions"]
    rows, available = [], False
    for key in keys if ticks else []:
        row = describe(key, dimension, statements)
        row.update(aas=totals[key] / ticks, by_wait_class={k: v / ticks for k, v in waits[key].items()})
        if dimension == "sql":
            rates = statement_rates(snapshots[row["query_id"]]) if row.get("query_id") else None
            row.update(rates or dict(calls_per_sec=None, rows_per_sec=None, avg_latency_ms=None))
            available |= rates is not None
        rows.append(row)
    note = None
    if dimension == "sql" and not available:
        note = rates_note or ("SQL rates require PostgreSQL 14+ and non-zero query IDs."
                             if rows and not any(r.get("query_id") for r in rows)
                             else "Not enough snapshots yet: SQL rates need at least 60 seconds without a statistics reset.")
    return dict(target=target, window=window, dimension=dimension, ticks=ticks, rows=rows,
                rates_available=available, rates_note=note)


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
