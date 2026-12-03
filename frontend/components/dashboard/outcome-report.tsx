import { useEffect, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Interval = {start: number; end: number; mean_ms: number|null; calls_per_second: number|null; reason: string|null};
type Summary = {calls: number; mean_ms: number|null; samples: number; covered_seconds: number; intervals: Interval[]};
type Report = {
  status: string; reason: string|null; difference_ms: number|null; difference_pct: number|null;
  baseline: Summary; comparison: Summary; source: string; units: string;
  target_label: string;
  track: {target: string; queryid: string; id: number};
  change: {reference: string; before_start: number; before_end: number; after_start: number; after_end: number; deployed: number};
};
const show = (n: number|null) => {
  if (n == null) return "—";
  if (n !== 0 && Math.abs(n) < 0.001) return n.toLocaleString(undefined, {maximumSignificantDigits: 3});
  return n.toLocaleString(undefined, {maximumFractionDigits: 3});
};
const when = (t: number) => new Date(t * 1000).toLocaleString();

function markdown(report: Report) {
  const safe = (value: string) => value.replace(/[\\\x60*_{}\[\]<>|]/g, character => "\\" + character).replace(/\s+/g, " ");
  const iso = (time: number) => new Date(time * 1000).toISOString();
  const c = report.change;
  const lines = [
    "### PostgreSQL query outcome",
    "",
    "**" + report.status + "** · " + safe(c.reference),
    "",
    "Source: `" + report.source + "` · " + report.units + " · Deployed " + iso(c.deployed),
    "",
    "| Window (UTC) | Calls | Samples | Covered seconds | Mean " + report.units + " |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const [label, start, end, summary] of [
    ["Baseline", c.before_start, c.before_end, report.baseline],
    ["Comparison", c.after_start, c.after_end, report.comparison],
  ] as const) {
    lines.push("| " + label + " " + iso(start) + " → " + iso(end) + " | " +
      [summary.calls, summary.samples, show(summary.covered_seconds), show(summary.mean_ms)].join(" | ") + " |");
  }
  lines.push("", report.reason ? safe(report.reason) :
    "Observed change: " + show(report.difference_ms) + " " + report.units +
      (report.difference_pct == null ? "" : " (" + show(report.difference_pct) + "%)"));
  return lines.join("\n");
}

export function OutcomeReport({id, revision}: {id: number; revision: number}) {
  const [report, setReport] = useState<Report|null>(null);
  const [message, setMessage] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setReport(null);
    setMessage("Loading report…");
    setCopyStatus("");
    async function load() {
      try {
        const res = await fetch((import.meta.env.VITE_API_URL || "") + "/api/tracking/" + id + "/report", {signal: abort.signal});
        const data = await res.json();
        if (abort.signal.aborted) return;
        setReport(res.ok ? data : null);
        setMessage(res.ok ? "" : (data.message || data.detail || "Refresh and retry."));
      } catch { if (!abort.signal.aborted) { setReport(null); setMessage("Could not load the report. Refresh to retry."); } }
    }
    load();
    return () => abort.abort();
  }, [id, revision, refresh]);
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type: "application/json"}));
    const link = document.createElement("a");
    link.href = url; link.download = "query-outcome-" + id + ".json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const c = report?.change;
  const intervals = report && [...report.baseline.intervals, ...report.comparison.intervals];
  const points = report && c && [
    ...report.baseline.intervals.map(i => ({...i, time:i.end})),
    {time:c.deployed, mean_ms:null, calls_per_second:null},
    ...report.comparison.intervals.map(i => ({...i, time:i.end})),
  ];
  const verdictColor = report?.status === "Improvement" ? "text-emerald-800 dark:text-emerald-300"
    : report?.status === "Inconclusive" || report?.status === "Regression" ? "text-amber-800 dark:text-amber-300"
    : "text-slate-900 dark:text-slate-100";
  return <section aria-labelledby="observed-outcome" className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-3 sm:p-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <h2 id="observed-outcome" tabIndex={-1} className="text-sm font-medium text-slate-600 dark:text-slate-300">Observed query performance</h2>
    <p role="status" className={message ? "" : "sr-only"}>{message}</p>
    {report && c && points && intervals && <>
      <div className="space-y-1">
        <p className={`text-2xl font-semibold tracking-tight ${verdictColor}`}>{report.status}</p>
        <p>{report.reason || (report.difference_ms == null ? "Mean execution time is unavailable." :
          `${show(Math.abs(report.difference_ms))} ms/call ${report.difference_ms < 0 ? "faster" : report.difference_ms > 0 ? "slower" : "difference"}` +
          (report.difference_pct ? ` (${show(Math.abs(report.difference_pct))}%)` : ""))}</p>
        <p className="break-words text-slate-600 dark:text-slate-300">Deployment <strong>{c.reference}</strong></p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {([
          {label: "Baseline", summary: report.baseline},
          {label: "After deploy", summary: report.comparison},
        ]).map(({label, summary}) => <div key={label} className="min-w-0 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
          <h3 className="font-medium">{label}</h3>
          <dl className="mt-2 space-y-1 tabular-nums">
            <div>
              <dt className="text-xs text-slate-600 dark:text-slate-300">Mean execution time</dt>
              <dd className="text-lg font-semibold">{summary.mean_ms == null ? "Unavailable" : `${show(summary.mean_ms)} ms/call`}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt>Calls observed</dt><dd className="font-medium">{summary.calls.toLocaleString()}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt>Evidence coverage</dt><dd className="font-medium">{show(summary.covered_seconds)} s</dd>
            </div>
          </dl>
        </div>)}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="rounded-md bg-blue-700 px-3 py-2 font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(markdown(report));
              setCopyStatus("PR summary copied.");
            } catch { setCopyStatus("Clipboard unavailable. Export the JSON report instead."); }
          }}>Copy PR summary</button>
        <button type="button" className="underline" onClick={download}>Export report as JSON</button>
        <span role="status">{copyStatus}</span>
      </div>

      <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <summary className="cursor-pointer font-medium">Inspect sample intervals</summary>
        <div className="mt-3 space-y-3">
          <p>Deployed at {when(c.deployed)}. Times use {Intl.DateTimeFormat().resolvedOptions().timeZone}. Source <code>{report.source}</code>.</p>
          <dl className="space-y-2">
            {([
              {label: "Baseline", from: c.before_start, to: c.before_end, samples: report.baseline.samples},
              {label: "After deploy", from: c.after_start, to: c.after_end, samples: report.comparison.samples},
            ]).map(({label, from, to, samples}) => <div key={label}>
              <dt className="font-medium">{label}</dt>
              <dd>{when(from)} to {when(to)} · {samples} samples</dd>
            </div>)}
          </dl>
          <div className="h-56" aria-label="Latency and call rate over time">
            <ResponsiveContainer width="100%" height="100%"><LineChart data={points}>
              <CartesianGrid strokeDasharray="3 3"/><XAxis type="number" dataKey="time" domain={[c.before_start,c.after_end]} tickFormatter={t => new Date(t*1000).toLocaleTimeString()}/>
              <YAxis yAxisId="latency" unit=" ms" width={76}/><YAxis yAxisId="rate" orientation="right" unit="/s"/>
              <Legend />
              <Tooltip labelFormatter={t => when(Number(t))}/>
              <ReferenceArea yAxisId="latency" x1={c.before_start} x2={c.before_end} fill="#60a5fa" fillOpacity={0.12}/>
              <ReferenceArea yAxisId="latency" x1={c.after_start} x2={c.after_end} fill="#a78bfa" fillOpacity={0.12}/>
              <ReferenceLine yAxisId="latency" x={c.deployed} stroke="currentColor" label="Deployment"/>
              <Line yAxisId="latency" dataKey="mean_ms" name="Mean ms/call" stroke="#2563eb" isAnimationActive={false}/>
              <Line yAxisId="rate" dataKey="calls_per_second" name="Calls/s" stroke="#a855f7" strokeDasharray="4 3" isAnimationActive={false}/>
            </LineChart></ResponsiveContainer>
          </div>
          <div className="max-h-72 overflow-auto" tabIndex={0} aria-label="Sample intervals">
            <table className="w-full text-left [&_td]:px-2 [&_td]:py-1 [&_th]:px-2">
              <thead><tr>{["Start","End","Mean ms/call","Calls/s","Evidence"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>{intervals.map(i => <tr key={i.start}><td>{when(i.start)}</td><td>{when(i.end)}</td><td>{show(i.mean_ms)}</td><td>{show(i.calls_per_second)}</td><td>{i.reason || "Observed"}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </details>
    </>}
    <button type="button" className="underline" onClick={() => setRefresh(n => n + 1)}>Refresh report</button>
  </section>;
}
