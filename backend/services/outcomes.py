"""Compare observed counter deltas within two explicit time windows."""
def counter_discontinuity(left, right):
    if left["reason"] or right["reason"]:
        return left["reason"] or right["reason"]
    if (left["member"], left["epoch"]) != (right["member"], right["epoch"]):
        return "Collector, member or statistics epoch changed."
    if right["calls"] < left["calls"] or right["execution_ms"] < left["execution_ms"]:
        return "Statement counters reset."
    return None


def summarize(rows, bounds):
    summary = dict(samples=len(rows), calls=0, execution_ms=0, covered_seconds=0,
                   mean_ms=None, intervals=[], reason=None)
    if len(rows) < 2:
        summary["reason"] = "Collect at least two samples inside this window."
        return summary
    for left, right in zip(rows, rows[1:]):
        duration = right["at"] - left["at"]
        reason = counter_discontinuity(left, right)
        if not reason:
            if not left["cadence_seconds"] or not right["cadence_seconds"]:
                reason = "Sampling cadence was not recorded. Collect a fresh window."
            elif duration > 2 * left["cadence_seconds"]:
                reason = "Collection gap exceeds two polling intervals."
        point = dict(start=left["at"], end=right["at"], calls_per_second=None, mean_ms=None, reason=reason)
        if reason:
            summary["reason"] = summary["reason"] or reason
        else:
            calls = right["calls"] - left["calls"]
            elapsed = right["execution_ms"] - left["execution_ms"]
            summary["calls"] += calls
            summary["execution_ms"] += elapsed
            summary["covered_seconds"] += duration
            point.update(calls_per_second=calls/duration, mean_ms=elapsed/calls if calls else None)
        summary["intervals"].append(point)
    if not summary["reason"]:
        if rows[0]["at"] - bounds[0] > rows[0]["cadence_seconds"] or bounds[1] - rows[-1]["at"] > rows[-1]["cadence_seconds"]:
            summary["reason"] = "Samples do not cover the window boundaries."
        elif not summary["calls"]:
            summary["reason"] = "Zero calls observed in this window."
        else:
            summary["mean_ms"] = summary["execution_ms"] / summary["calls"]
    return summary


def compare(before, after, baseline_bounds, comparison_bounds, bridge=()):
    baseline = summarize(before, baseline_bounds)
    comparison = summarize(after, comparison_bounds)
    reason = baseline["reason"] or comparison["reason"]
    if not reason:
        boundary = [before[-1], *bridge, after[0]]
        for left, right in zip(boundary, boundary[1:]):
            discontinuity = counter_discontinuity(left, right)
            if discontinuity:
                reason = f"Between baseline and comparison: {discontinuity}"
                break
    result = dict(status="Inconclusive", reason=reason, baseline=baseline, comparison=comparison,
                  difference_ms=None, difference_pct=None, units="ms/call", source="pg_stat_statements")
    if not reason:
        delta = comparison["mean_ms"] - baseline["mean_ms"]
        result["status"] = "Improvement" if delta < 0 else "Regression" if delta > 0 else "No observed change"
        result["difference_ms"] = delta
        if baseline["mean_ms"]:
            result["difference_pct"] = 100 * delta / baseline["mean_ms"]
    return result
