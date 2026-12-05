import { useEffect, useState } from "react";
import { Area, Bar, ComposedChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { queryMetricsApi } from "@/hooks/useQueryMetrics";
import { useConnectionStore } from "@/store/connectionStore";
import { useAppStore } from "@/store/appStore";
import { chartTheme, tooltipStyle } from "@/lib/chart-theme";

import { Dimension, dimensions, dimensionLabel, Load, LoadBucket, LoadFilter, TopLoad, seriesColor } from "./load-types";
import { LoadDimensions } from "./load-dimensions";

const windows = [[900, "15m"], [3600, "1h"], [21600, "6h"], [86400, "24h"]] as const;
const timeLabel = (at: number) => new Date(at * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});

export function DatabaseLoad() {
  const connected = useConnectionStore(s => s.isConnected);
  const host = useConnectionStore(s => s.host);
  const database = useConnectionStore(s => s.database);
  const isDark = useAppStore(s => s.theme) === "dark";
  const [windowSeconds, setWindowSeconds] = useState(3600);
  const [slice, setSlice] = useState<Dimension>("waits");
  const [dimension, setDimension] = useState<Dimension>("sql");
  const [mode, setMode] = useState<"Bar" | "Line">("Bar");
  const [filter, setFilter] = useState<LoadFilter>(null);
  const [top, setTop] = useState<TopLoad | null>(null);
  const [topError, setTopError] = useState("");
  const [data, setData] = useState<Load | null>(null);
  const [error, setError] = useState("");
  const theme = chartTheme(isDark);

  useEffect(() => {
    setFilter(null);
    setTop(null);
    setTopError("");
    setData(null);
    setError("");
  }, [connected, host, database]);
  // Switching slice, tab or filter keeps the previous result on screen until the new one arrives.
  useEffect(() => { setTop(null); }, [dimension]);

  useEffect(() => {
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
      try {
        const params = new URLSearchParams({window: String(windowSeconds)});
        if (filter) {
          params.set("filter_dimension", filter.dimension);
          params.set("filter_value", filter.value);
        }
        async function read(path: string) {
          const response = await fetch(`${queryMetricsApi}/api/metrics/${path}`, {signal: request.signal});
          const result = await response.json();
          if (!response.ok) throw new Error(result.message || result.detail || "Could not refresh database load.");
          return result;
        }
        // Like Performance Insights, a row picked in a tab filters the chart, not its own table.
        const topParams = new URLSearchParams(params);
        if (filter?.dimension === dimension) {
          topParams.delete("filter_dimension");
          topParams.delete("filter_value");
        }
        const [chartResult, topResult] = await Promise.allSettled([
          read(`load?${params}&slice=${slice}`), read(`load/top?${topParams}&dimension=${dimension}`),
        ]);
        if (disposed || request.signal.aborted) return;
        if (topResult.status === "fulfilled") { setTop(topResult.value); setTopError(""); }
        else { setTop(null); setTopError(topResult.reason instanceof Error ? topResult.reason.message : "Could not refresh dimensions."); }
        if (chartResult.status === "rejected") throw chartResult.reason;
        interval = chartResult.value.interval_seconds;
        setData(chartResult.value);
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
  }, [connected, host, database, windowSeconds, slice, dimension, filter]);

  const hasSamples = data?.buckets.some(b => b.samples > 0);
  const fresh = data?.latest_at != null && Date.now() / 1000 - data.latest_at <= data.interval_seconds * 2;
  const current = Object.values(data?.latest ?? {}).reduce((a, b) => a + b, 0);
  const yMax = Math.max(1, Math.ceil(Math.max(...(data?.buckets.map(b => Object.values(b.aas ?? {}).reduce((a, v) => a + v, 0)) ?? [0])) * 1.1));
  const bars = data?.buckets.map(b => ({...b, values: data.series.map(s => b.aas === null ? null : b.aas[s.key] ?? 0)}));

  return <section aria-labelledby="database-load-title" className="wb-surface min-w-0 max-w-full overflow-hidden p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="database-load-title" className="text-sm font-semibold">Database load</h2>
        <p className="wb-muted mt-1 text-xs">Average active sessions (AAS) · sliced by {dimensionLabel(slice)}</p>
        <p className="mt-2 font-mono text-sm tabular-nums">{fresh ? `now: ${current} active sessions` : "now: unavailable"}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs">Sliced by
          <select className="wb-control" value={slice} onChange={event => setSlice(event.target.value as Dimension)}>
            {dimensions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Chart type" className="flex gap-1">
          {(["Bar", "Line"] as const).map(value => <button key={value} type="button" className="wb-control" aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}
        </div>
        <div role="group" aria-label="Database load window" className="flex flex-wrap gap-1">
          {windows.map(([seconds, label]) => <button key={seconds} type="button" className="wb-control"
            aria-pressed={windowSeconds === seconds} onClick={() => setWindowSeconds(seconds)}>{label}</button>)}
        </div>
      </div>
    </div>
    {data?.reads_all_sessions === false && <p className="wb-muted mt-3 text-xs">
      Sessions of other roles are hidden. Ask your DBA to grant pg_monitor. {" "}
      <a className="wb-link underline" href="https://github.com/arnab2001/Optischema-Slim/blob/main/docs/connect-database.md#permissions" target="_blank" rel="noreferrer">Permissions guide</a>
    </p>}
    {filter && <div className="mt-3 flex min-w-0 items-center gap-2 text-xs">
      <span className="truncate" title={filter.label}>Filtered to {dimensionLabel(filter.dimension)}: {filter.label}</span>
      <button type="button" className="wb-control shrink-0" aria-label="Clear load filter" onClick={() => setFilter(null)}>×</button>
    </div>}
    {!connected || error || !data || !hasSamples ? <p role="status" className="wb-muted flex min-h-48 items-center justify-center text-center text-sm">
      {!connected ? "Connect a database to view load." : error || `Collecting load samples every ${data?.interval_seconds ?? 10} s`}
    </p> : <div className="mt-4 grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_12rem]">
      <div className="h-64 min-w-0 w-full" role="img" aria-label={`Average active sessions over time, stacked by ${dimensionLabel(slice)}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={bars} margin={{top: 8, right: 8, left: 4, bottom: 0}} barCategoryGap="10%">
            <CartesianGrid vertical={false} stroke={theme.grid} />
            <XAxis dataKey="start" tickFormatter={timeLabel} minTickGap={45} stroke={theme.axis} fontSize={10} tickLine={false} axisLine={false} />
            <YAxis domain={[0, yMax]} width={48} stroke={theme.axis} fontSize={10} tickLine={false} axisLine={false}
              label={{value: "Average active sessions", angle: -90, position: "insideLeft", fill: theme.text, fontSize: 10}} />
            <Tooltip cursor={{fill: theme.cursor}} content={({active, payload}) => {
              const bucket = payload?.[0]?.payload as LoadBucket | undefined;
              if (!active || !bucket) return null;
              return <div style={tooltipStyle(isDark)}>
                <p>{new Date(bucket.start * 1000).toLocaleString()}</p>
                <p>{bucket.samples} samples</p>
                {bucket.aas === null ? <p>No samples</p> : data.series.filter(s => (bucket.aas?.[s.key] ?? 0) > 0).map(s => <p key={s.key} className="max-w-80 truncate" title={s.text ?? s.label}>{s.label}: {(bucket.aas?.[s.key] ?? 0).toFixed(2)} AAS</p>)}
                {bucket.peak !== null && <p>Peak: {bucket.peak} active sessions</p>}
              </div>;
            }} />
            {data.series.map((s, index) => mode === "Bar"
              ? <Bar key={s.key} dataKey={`values.${index}`} stackId="load" fill={seriesColor(s, index, data.series)} isAnimationActive={false} />
              : <Area key={s.key} dataKey={`values.${index}`} stackId="load" type="linear" stroke={seriesColor(s, index, data.series)} fill={seriesColor(s, index, data.series)} fillOpacity={0.6} connectNulls={false} isAnimationActive={false} />)}
            {data.max_connections !== null && data.max_connections <= yMax && <ReferenceLine y={data.max_connections}
              stroke={theme.text} strokeDasharray="4 4" label={{value: "max_connections", fill: theme.text, position: "insideTopRight", fontSize: 10}} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ul aria-label="Load series" className="wb-muted flex min-w-0 flex-wrap content-start gap-x-4 gap-y-2 text-xs lg:block lg:space-y-2">
        {data.series.map((s, index) => <li key={s.key} title={s.text ?? s.label} className="flex min-w-0 max-w-full items-center gap-1.5">
          <span className="size-2.5 shrink-0 rounded-sm" style={{backgroundColor: seriesColor(s, index, data.series)}} /><span className="truncate">{s.label}</span>
        </li>)}
      </ul>
    </div>}
    {connected && <LoadDimensions dimension={dimension} onDimension={setDimension} data={top} error={topError} filter={filter} onFilter={setFilter} />}
  </section>;
}
