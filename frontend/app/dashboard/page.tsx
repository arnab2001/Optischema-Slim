"use client";
import { useLockTree } from "@/hooks/useLockTree";
import { DataCoverage } from "@/components/data-coverage";
import { coverageGap } from "@/lib/visibility";

import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useConnectionStore } from "@/store/connectionStore";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

// Heavy, on-demand pieces: recharts and the inspector load only when opened.
const loadInspector = () => import("@/components/inspector/inspector-sheet");
const DatabaseLoad = lazy(() => import("@/components/dashboard/database-load").then(m => ({default: m.DatabaseLoad})));
const ChartsRow = lazy(() => import("@/components/dashboard/charts-row").then(m => ({default: m.ChartsRow})));
const InspectorSheet = lazy(() => loadInspector().then(m => ({default: m.InspectorSheet})));
import { useQueryMetrics, queryMetricsApi } from "@/hooks/useQueryMetrics";
import { trackingKey, trackingApi } from "@/lib/tracking";
import { QueryGrid } from "@/components/dashboard/query-grid";
import { useAppStore } from "@/store/appStore";
import { QueryMetric } from "@/lib/dashboard-math";
import { formatCount, formatDuration } from "@/lib/format";
import { ArrowUpRight, ChevronDown, Database, Search, X } from "lucide-react";

function queryLink(target: string, query: QueryMetric) {
  if (!target || query.userid == null || query.toplevel == null) return null;
  return new URLSearchParams({
    query: query.queryid, target, userid: String(query.userid), toplevel: String(query.toplevel),
  });
}

const FIRST_RUN_HINT = "optischema:first-run-hint-dismissed";

export default function DashboardPage() {
  const navigate = useNavigate();
  // Polled on its own schedule so load-chart refreshes never cancel it.
  const locks = useLockTree(false).data?.summary ?? null;
  const {hash} = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (hash === "#query-explorer") document.getElementById("query-explorer")?.scrollIntoView();
  }, [hash]);
  const { isConnected, observationOnly } = useConnectionStore();
  const { selectedQueryId, setSelectedQueryId } = useAppStore();
  const [showBreakdown, setShowBreakdown] = useState(false);

  const [sampleSize, setSampleSize] = useState(50);
  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState<string | null>(null);
  const [includeSystem] = useState(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("optischema_show_system_queries");
      return saved === "true";
    }
    return false;
  });

  const { metrics, loading, totalCount, target, targetLabel, notice, visibility, lastSuccess, refreshFailed, refresh: fetchData } = useQueryMetrics(sampleSize, includeSystem);

  const [trackingMessage, setTrackingMessage] = useState("");

  const [tracked, setTracked] = useState<{target: string; tracks: {queryid: string; userid: number; toplevel: boolean}[]}>({target: "", tracks: []});
  const trackedKeys = new Set(tracked.target === target ? tracked.tracks.map(trackingKey) : []);
  useEffect(() => {
    if (!target) return;
    const controller = new AbortController();
    async function loadTracks() {
      try {
        const response = await fetch(trackingApi, {signal: controller.signal});
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && data.target === target) setTracked(data);
      } catch {
        // The query list remains usable when tracking history is unavailable.
      }
    }
    void loadTracks();
    return () => controller.abort();
  }, [target]);

  async function trackQuery(query: QueryMetric) {
    if (!target) {
      setTrackingMessage(notice || "Refresh the query list after connecting to a database.");
      return;
    }
    if (query.toplevel == null) {
      setTrackingMessage("Tracking requires pg_stat_statements 1.9 or later. Ask your DBA to check the extension version.");
      return;
    }
    try {
      const response = await fetch(trackingApi, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({target, queryid: query.queryid, userid: query.userid, toplevel: query.toplevel}),
      });
      const data = await response.json();
      if (response.ok) {
        navigate("/tracked-queries", {state: {trackId: data.id, target}});
      } else {
        setTrackingMessage(data.message || data.detail || "Refresh and retry.");
      }
    } catch {
      setTrackingMessage("Could not reach OptiSchema. Check your connection and retry.");
    }
  }

  const search = searchTerm.trim().toLowerCase();
  const filteredMetrics = metrics.filter(metric => {
    if (search && !metric.query.toLowerCase().includes(search)) return false;
    if (activeFilter === "slow") return metric.mean_time > 500;
    if (activeFilter === "high-freq") return metric.calls > 1000;
    return true;
  });

  // Reset stats
  const handleReset = async () => {
    if (!confirm("Are you sure you want to reset all query statistics? This cannot be undone.")) return;

    try {
      const res = await fetch(`${queryMetricsApi}/api/metrics/reset`, { method: "POST" });
      if (res.ok) {
        fetchData();
      }
    } catch (e) {
      console.error("Failed to reset stats:", e);
    }
  };

  // Calculate total DB time for impact calculation
  const totalDbTime = metrics.reduce((sum, m) => sum + m.total_time, 0);
  // One-time guide for a fresh database: shown until something is tracked or the hint is dismissed.
  const [hintDismissed, setHintDismissed] = useState(() => {
    try { return localStorage.getItem(FIRST_RUN_HINT) === "1"; } catch { return false; }
  });
  const dismissFirstRunHint = () => {
    setHintDismissed(true);
    try { localStorage.setItem(FIRST_RUN_HINT, "1"); } catch { /* storage may be blocked */ }
  };
  const showFirstRunHint = isConnected && !hintDismissed && metrics.length > 0
    && tracked.target === target && tracked.tracks.length === 0;
  const topShare = totalDbTime > 0 ? Math.max(...metrics.map(m => m.total_time)) / totalDbTime * 100 : 0;
  const slowCount = metrics.filter(m => m.mean_time > 500).length;

  useEffect(() => { if (metrics.length) void loadInspector(); }, [metrics.length]);

  // "/" jumps to the filter, as in most developer tools.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement;
      if (event.key !== "/" || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const linkedQueryId = searchParams.get("query");
  const inspectorId = linkedQueryId || selectedQueryId;
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [rowDetail, setRowDetail] = useState<{target: string; query: QueryMetric} | null>(null);
  const queryScope = linkedQueryId ? searchParams.toString() : "";
  const inspectorKey = JSON.stringify([target, inspectorId, queryScope, detailAttempt]);
  const [detail, setDetail] = useState<{key: string; query?: QueryMetric; error?: string} | null>(null);
  const selected = isConnected && detail?.key === inspectorKey ? detail : null;
  const inspectorQuery = isConnected ? selected?.query ??
    (!inspectorId && rowDetail?.target === target ? rowDetail.query : undefined) : undefined;

  useEffect(() => {
    if (!isConnected || !inspectorId) return;
    const controller = new AbortController();
    async function load() {
      try {
        if (linkedQueryId) {
          const params = new URLSearchParams(queryScope);
          if (!params.get("target") || !params.get("userid") || !["true", "false"].includes(params.get("toplevel") ?? "")) {
            throw new Error("This query link is incomplete. Find the query in Monitor and copy a new link.");
          }
        }
        const path = "/api/metrics/" + encodeURIComponent(inspectorId!) + (queryScope ? "?" + queryScope : "");
        const response = await fetch(queryMetricsApi + path, {signal: controller.signal});
        const result = await response.json();
        if (!response.ok) throw Error(typeof result.message === "string" ? result.message : "Could not open this query.");
        if (!controller.signal.aborted) setDetail({key: inspectorKey, query: result});
      } catch (error) {
        if (!controller.signal.aborted) setDetail({key: inspectorKey,
          error: error instanceof Error ? error.message : "Could not open this query."});
      }
    }
    void load();
    return () => controller.abort();
  }, [isConnected, inspectorId, inspectorKey, linkedQueryId, queryScope]);

  function closeInspector() {
    setSelectedQueryId(null);
    setRowDetail(null);
    setDetail(null);
    if (linkedQueryId) setSearchParams({}, {replace: true});
  }

  function focusAfterInspector() {
    const element = trigger.current?.isConnected ? trigger.current : document.getElementById("query-explorer");
    element?.focus();
  }

  const link = linkedQueryId && selected?.query ? queryLink(searchParams.get("target") ?? "", selected.query) : null;

  return (
    <>
      <div className="wb-page space-y-3">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="wb-title">Where database time goes</h1>
            <p className="wb-muted mt-1 text-[13px]">Statements ranked by total execution time. Track one before a deploy to measure the change.</p>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {targetLabel && <span className="wb-pill min-w-0 max-w-[22rem]" title={targetLabel}>
              <Database className="size-3 shrink-0" aria-hidden="true" />
              <code className="truncate font-mono">{targetLabel}</code>
            </span>}
            <Link to="/tracked-queries" className="wb-control whitespace-nowrap">
              Tracked queries <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <Suspense fallback={<div className="wb-skeleton h-80 rounded-lg" />}><DatabaseLoad /></Suspense>
        {isConnected && locks && locks.blocked_sessions > 0 && <Link to="/locks" className="wb-link block text-sm">
          {locks.blocked_sessions} sessions blocked by {locks.root_blockers} root blockers → View lock tree
        </Link>}

        {isConnected && metrics.length > 0 && <dl className="wb-surface grid grid-cols-2 divide-[var(--wb-border)] md:grid-cols-4 md:divide-x">
          {[
            {label: "Statements in sample", value: <>{metrics.length}<span className="wb-faint"> / {formatCount(totalCount)}</span></>,
              hint: "Top statements by total time, out of all recorded by pg_stat_statements."},
            {label: "Time in sample", value: formatDuration(totalDbTime), hint: "Sum of total execution time across the sample."},
            {label: "Costliest statement", value: <span className={topShare >= 30 ? "text-[var(--wb-heat)]" : ""}>{topShare.toFixed(1)}%</span>,
              hint: "Share of sampled time owned by the single costliest statement. High means one fix pays off."},
            {label: "Slow statements", value: <span className={slowCount ? "text-[var(--wb-heat)]" : ""}>{slowCount}</span>,
              hint: "Statements averaging over 500 ms per call."},
          ].map(stat => (
            <div key={stat.label} className="px-4 py-3" title={stat.hint}>
              <dt className="wb-eyebrow">{stat.label}</dt>
              <dd className="mt-1 font-mono text-lg font-medium tabular-nums tracking-tight">{stat.value}</dd>
            </div>
          ))}
        </dl>}

        <section aria-labelledby="query-explorer" className="space-y-2">
          <h2 id="query-explorer" tabIndex={-1} className="sr-only">Query impact explorer</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 grow basis-56 sm:max-w-sm">
              <Search className="wb-faint pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2" aria-hidden="true" />
              <input ref={searchRef} type="search" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={e => { if (e.key === "Escape") { setSearchTerm(""); e.currentTarget.blur(); } }}
                placeholder="Filter statements" aria-label="Search queries" className="wb-control wb-search w-full" />
              {searchTerm ? <button type="button" onClick={() => setSearchTerm("")} aria-label="Clear search"
                className="wb-muted absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 hover:text-[var(--wb-text)]">
                <X className="size-3.5" aria-hidden="true" />
              </button> : <kbd className="wb-kbd pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" aria-hidden="true">/</kbd>}
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Filters">
              {[
                { id: "slow", label: "Slow", hint: "Mean over 500 ms per call" },
                { id: "high-freq", label: "Frequent", hint: "Over 1,000 calls" },
              ].map(filter => (
                <button key={filter.id} type="button" aria-pressed={activeFilter === filter.id} title={filter.hint}
                  onClick={() => setActiveFilter(activeFilter === filter.id ? null : filter.id)} className="wb-control">
                  {filter.label}
                  <span className="wb-faint font-mono text-2xs">{filter.id === "slow" ? ">500ms" : ">1k"}</span>
                </button>
              ))}
            </div>
            <select aria-label="Query sample size" value={sampleSize} onChange={(e) => setSampleSize(Number(e.target.value))} className="wb-control">
              {[25, 50, 100].map(s => <option key={s} value={s}>Top {s}</option>)}
            </select>
            <div className="ml-auto flex items-center gap-3">
              {isConnected && lastSuccess && <span className="wb-faint text-xs" title="Last successful refresh">
                <span className="sr-only">Last successful query refresh </span>
                {filteredMetrics.length !== metrics.length && <span className="mr-3">{filteredMetrics.length} shown</span>}
                <time dateTime={lastSuccess.toISOString()} className="font-mono">{lastSuccess.toLocaleTimeString()}</time>
              </span>}
              {!observationOnly && <button type="button" onClick={handleReset} title="Reset pg_stat_statements. Clears all recorded statistics."
                className="wb-control border-transparent bg-transparent text-[var(--wb-muted)] hover:!text-[var(--wb-negative)]">Reset stats</button>}
            </div>
          </div>
        </section>

        {isConnected && (refreshFailed || loading || notice || trackingMessage) && (
          <div role="status" className="wb-muted flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]">
            {refreshFailed && <strong className="wb-caution">{lastSuccess ? "Stale query statistics" : "Query statistics unavailable"}</strong>}
            {loading && <span className="sr-only">Refreshing query statistics…</span>}
            {notice && <span>{notice}</span>}
            {trackingMessage && <span>{trackingMessage}</span>}
          </div>
        )}
        {isConnected && <DataCoverage visibility={visibility} onSwitched={fetchData} />}
        {showFirstRunHint && !coverageGap(visibility) && (
          <aside aria-label="Getting started" className="flex items-start gap-3 rounded-lg border wb-rule bg-[var(--wb-surface)] px-3.5 py-2.5 text-[13px]">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--wb-heat-bar)]" aria-hidden="true" />
            <p className="wb-muted min-w-0 flex-1">
              <span className="font-medium text-[var(--wb-text)]">Start at the top.</span>{" "}
              The first row takes {topShare.toFixed(0)}% of sampled database time. Open it to see why, and press
              {" "}<strong className="font-medium text-[var(--wb-text)]">Track</strong> before you ship a fix so its baseline is recorded.
            </p>
            <button type="button" onClick={dismissFirstRunHint} className="wb-link shrink-0 font-medium">Got it</button>
          </aside>
        )}
        <QueryGrid onTrack={trackQuery} trackedKeys={trackedKeys}
          metrics={filteredMetrics}
          totalDbTime={totalDbTime}
          loading={loading}
          isConnected={isConnected}
          onRowClick={(query, button) => {
            trigger.current = button ?? null;
            setDetailAttempt(attempt => attempt + 1);
            setSelectedQueryId(null);
            const params = queryLink(target, query);
            if (params) {
              setRowDetail(null);
              setSearchParams(params);
            } else {
              setSearchParams({}, {replace: true});
              setRowDetail({target, query});
            }
          }}
        />
        {isConnected && metrics.length > 0 && (
          <details className="wb-disclosure group" onToggle={event => setShowBreakdown(event.currentTarget.open)}>
            <summary className="wb-chart-summary cursor-pointer text-sm font-semibold">
              <span>Workload breakdown <span className="wb-faint ml-1.5 font-normal">latency buckets, call mix, cache</span></span>
              <ChevronDown className="wb-muted size-4" aria-hidden="true" />
            </summary>
            {showBreakdown && <div className="mt-3"><Suspense fallback={<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map(i => <div key={i} className="wb-skeleton h-60 rounded-lg" />)}</div>}>
              <ChartsRow metrics={metrics} />
            </Suspense></div>}
          </details>
        )}
      </div>

      {inspectorId && !inspectorQuery && (
        <div role="status" className="mt-3 flex items-center gap-3 text-sm">
          <span>{selected?.error || (isConnected ? "Loading query details…" : "Connect to the database for this query link.")}</span>
          {selected?.error && isConnected && <button type="button" className="underline"
            onClick={() => setDetailAttempt(attempt => attempt + 1)}>Retry</button>}
          <button type="button" className="underline" onClick={closeInspector}>Dismiss</button>
        </div>
      )}
      {inspectorQuery && <Suspense fallback={null}><InspectorSheet key={inspectorKey}
        query={inspectorQuery}
        isOpen
        shareUrl={link ? new URL("/dashboard?" + link, window.location.origin).href : undefined}
        onClose={closeInspector}
        onCloseFocus={focusAfterInspector}
      /></Suspense>}
    </>
  );
}
