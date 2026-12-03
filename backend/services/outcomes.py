"""Compare observed counter deltas within two explicit time windows."""
def summarize(rows, bounds, cadence):
    summary = dict(samples=len(rows), calls=0, execution_ms=0, covered_seconds=0,
                   mean_ms=None, intervals=[], reason=None)
    if len(rows) < 2:
        summary["reason"] = "Collect at least two samples inside this window."
        return summary
    for left, right in zip(rows, rows[1:]):
        duration = right["at"] - left["at"]
        reason = left["reason"] or right["reason"]
        if not reason and (left["member"], left["epoch"]) != (right["member"], right["epoch"]):
            reason = "Collector, member or statistics epoch changed."
        if not reason and duration > 2 * cadence:
            reason = "Collection gap exceeds two polling intervals."
        if not reason:
            calls = right["calls"] - left["calls"]
            elapsed = right["execution_ms"] - left["execution_ms"]
            if calls < 0 or elapsed < 0:
                reason = "Statement counters reset."
        point = dict(start=left["at"], end=right["at"], calls_per_second=None, mean_ms=None, reason=reason)
        if reason:
            summary["reason"] = summary["reason"] or reason
        else:
            summary["calls"] += calls
            summary["execution_ms"] += elapsed
            summary["covered_seconds"] += duration
            point.update(calls_per_second=calls/duration, mean_ms=elapsed/calls if calls else None)
        summary["intervals"].append(point)
    if not summary["reason"]:
        if rows[0]["at"] - bounds[0] > cadence or bounds[1] - rows[-1]["at"] > cadence:
            summary["reason"] = "Samples do not cover the window boundaries."
        elif not summary["calls"]:
            summary["reason"] = "Zero calls observed in this window."
        else:
            summary["mean_ms"] = summary["execution_ms"] / summary["calls"]
    return summary


def compare(before, after, baseline_bounds, comparison_bounds, cadence):
    baseline = summarize(before, baseline_bounds, cadence)
    comparison = summarize(after, comparison_bounds, cadence)
    reason = baseline["reason"] or comparison["reason"]
    if not reason and (before[-1]["member"], before[-1]["epoch"]) != (after[0]["member"], after[0]["epoch"]):
        reason = "The two windows have different collection or statistics epochs."
    result = dict(status="Inconclusive", reason=reason, baseline=baseline, comparison=comparison,
                  difference_ms=None, difference_pct=None, units="ms/call", source="pg_stat_statements")
    if not reason:
        delta = comparison["mean_ms"] - baseline["mean_ms"]
        result["status"] = "Improvement" if delta < 0 else "Regression" if delta > 0 else "No observed change"
        result["difference_ms"] = delta
        if baseline["mean_ms"]:
            result["difference_pct"] = 100 * delta / baseline["mean_ms"]
    return result
