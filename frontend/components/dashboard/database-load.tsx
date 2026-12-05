import type { LockSummary } from "@/hooks/useLockTree";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { queryMetricsApi } from "@/hooks/useQueryMetrics";
import { useConnectionStore } from "@/store/connectionStore";
import { useAppStore } from "@/store/appStore";
import { chartTheme, tooltipStyle } from "@/lib/chart-theme";

type Load = {
  target: string;
  interval_seconds: number;
  max_connections: number | null;
  reads_all_sessions: boolean | null;
  classes: string[];
  buckets: { start: number; samples: number; aas: Record<string, number> | null; peak: number | null }[];
  latest: Record<string, number>;
  latest_at: number | null;
};
const colors: Record<string, string> = {
  CPU: "#29975d", IO: "#3984cf", Lock: "#d64b50", LWLock: "#d48830",
  IPC: "#9966cc", Client: "#808891", Timeout: "#269e9c",
  Activity: "#85946c", BufferPin: "#aa8292", Extension: "#8a8bb0",
};
const color = (name: string) => colors[name] ?? "#889694";
const windows = [[900, "15m"], [3600, "1h"], [21600, "6h"], [86400, "24h"]] as const;
const timeLabel = (at: number) => new Date(at * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});

export function DatabaseLoad({onLocksChange}: {onLocksChange?: (summary: LockSummary | null) => void}) {
  const connected = useConnectionStore(s => s.isConnected);
  const host = useConnectionStore(s => s.host);
  const database = useConnectionStore(s => s.database);
  const savedConnectionId = useConnectionStore(s => s.savedConnectionId);
  const isDark = useAppStore(s => s.theme) === "dark";
  const [windowSeconds, setWindowSeconds] = useState(3600);
  const [data, setData] = useState<Load | null>(null);
  const [error, setError] = useState("");
  const theme = chartTheme(isDark);

  useEffect(() => {
    setData(null);
    setError("");
    onLocksChange?.(null);
    if (!connected) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let interval = 10;
    async function refresh() {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden || disposed) return;
      const request = new AbortController();
      controller = request;
      if (onLocksChange) {
        void fetch(`${queryMetricsApi}/api/locks/tree`, {signal: request.signal})
          .then(async response => {
            if (!response.ok) throw new Error("Lock snapshot unavailable");
            const tree = await response.json();
            if (!disposed && !request.signal.aborted) onLocksChange(tree.summary);
          })
          .catch(() => {
            if (!disposed && !request.signal.aborted) onLocksChange(null);
          });
      }
      try {
        const response = await fetch(`${queryMetricsApi}/api/metrics/load?window=${windowSeconds}`, {signal: request.signal});
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || result.detail || "Could not refresh database load.");
        if (disposed || request.signal.aborted) return;
        interval = result.interval_seconds;
        setData(result);
        setError("");
      } catch (err) {
        if (!disposed && !request.signal.aborted) {
          setData(null);
          setError(err instanceof Error ? err.message : "Could not refresh database load.");
        }
      } finally {
        if (!disposed && !request.signal.aborted && !document.hidden) timer = setTimeout(refresh, interval * 1000);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("optischema:refresh", refresh);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("optischema:refresh", refresh);
    };
  }, [connected, host, database, savedConnectionId, windowSeconds, onLocksChange]);

  const hasSamples = data?.buckets.some(b => b.samples > 0);
  const fresh = data?.latest_at != null && Date.now() / 1000 - data.latest_at <= data.interval_seconds * 2;
  const current = Object.values(data?.latest ?? {}).reduce((a, b) => a + b, 0);
  const yMax = Math.max(1, Math.ceil(Math.max(...(data?.buckets.map(b => Object.values(b.aas ?? {}).reduce((a, v) => a + v, 0)) ?? [0])) * 1.1));
  const bars = data?.buckets.map(b => ({...b, ...Object.fromEntries(data.classes.map(c => [c, b.aas === null ? null : b.aas[c] ?? 0]))}));

  return <section aria-labelledby="database-load-title" className="wb-surface min-w-0 p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="database-load-title" className="text-sm font-semibold">Database load</h2>
        <p className="wb-muted mt-1 text-xs">Whole instance · active sessions by wait class</p>
        <p className="mt-2 font-mono text-sm tabular-nums">{fresh ? `now: ${current} active sessions` : "now: unavailable"}</p>
      </div>
      <div role="group" aria-label="Database load window" className="flex flex-wrap gap-1">
        {windows.map(([seconds, label]) => <button key={seconds} type="button" className="wb-control"
          aria-pressed={windowSeconds === seconds} onClick={() => setWindowSeconds(seconds)}>{label}</button>)}
      </div>
    </div>
    {data?.reads_all_sessions === false && <p className="wb-muted mt-3 text-xs">
      Sessions of other roles are hidden. Ask your DBA to grant pg_monitor. {" "}
      <a className="wb-link underline" href="https://github.com/arnab2001/Optischema-Slim/blob/main/docs/connect-database.md#permissions" target="_blank" rel="noreferrer">Permissions guide</a>
    </p>}
    {!connected || error || !data || !hasSamples ? <p role="status" className="wb-muted flex min-h-48 items-center justify-center text-center text-sm">
      {!connected ? "Connect a database to view load." : error || `Collecting load samples every ${data?.interval_seconds ?? 10} s`}
    </p> : <>
      <div className="mt-4 h-64 min-w-0 w-full" role="img" aria-label="Average active sessions over time, stacked by wait class">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{top: 8, right: 8, left: 4, bottom: 0}} barCategoryGap="10%">
            <CartesianGrid vertical={false} stroke={theme.grid} />
            <XAxis dataKey="start" tickFormatter={timeLabel} minTickGap={45} stroke={theme.axis} fontSize={10} tickLine={false} axisLine={false} />
            <YAxis domain={[0, yMax]} width={48} stroke={theme.axis} fontSize={10} tickLine={false} axisLine={false}
              label={{value: "Average active sessions", angle: -90, position: "insideLeft", fill: theme.text, fontSize: 10}} />
            <Tooltip cursor={{fill: theme.cursor}} content={({active, payload}) => {
              const bucket = payload?.[0]?.payload as Load["buckets"][number] | undefined;
              if (!active || !bucket) return null;
              return <div style={tooltipStyle(isDark)}>
                <p>{new Date(bucket.start * 1000).toLocaleString()}</p>
                <p>{bucket.samples} samples</p>
                {bucket.aas === null ? <p>No samples</p> : data.classes.filter(c => (bucket.aas?.[c] ?? 0) > 0).map(c => <p key={c}>{c}: {(bucket.aas?.[c] ?? 0).toFixed(2)} AAS</p>)}
                {bucket.peak !== null && <p>Peak: {bucket.peak} active sessions</p>}
              </div>;
            }} />
            {data.classes.map(c => <Bar key={c} dataKey={c} stackId="load" fill={color(c)} isAnimationActive={false} />)}
            {data.max_connections !== null && data.max_connections <= yMax && <ReferenceLine y={data.max_connections}
              stroke={theme.text} strokeDasharray="4 4" label={{value: "max_connections", fill: theme.text, position: "insideTopRight", fontSize: 10}} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul aria-label="Wait classes" className="wb-muted mt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs">
        {data.classes.map(c => <li key={c} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{backgroundColor: color(c)}} />{c}</li>)}
      </ul>
    </>}
  </section>;
}
