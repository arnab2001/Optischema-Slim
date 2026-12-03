"use client";

import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChartsRow } from "@/components/dashboard/charts-row";
import { AppShell } from "@/components/layout/app-shell";
import { useConnectionStore } from "@/store/connectionStore";
import { useEffect, useRef, useState } from "react";
import { useQueryMetrics, queryMetricsApi } from "@/hooks/useQueryMetrics";
import { trackingKey, trackingApi } from "@/components/dashboard/tracking-panel";
import { QueryGrid } from "@/components/dashboard/query-grid";
import { InspectorSheet } from "@/components/inspector/inspector-sheet";
import { useAppStore } from "@/store/appStore";
import { QueryMetric } from "@/lib/dashboard-math";
import { ArrowUpRight, Search, X } from "lucide-react";

function queryLink(target: string, query: QueryMetric) {
  if (!target || query.userid == null || query.toplevel == null) return null;
  return new URLSearchParams({
    query: query.queryid, target, userid: String(query.userid), toplevel: String(query.toplevel),
  });
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const {hash} = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (hash === "#query-explorer") document.getElementById("query-explorer")?.scrollIntoView();
  }, [hash]);
  const { isConnected, observationOnly } = useConnectionStore();
  const { selectedQueryId, setSelectedQueryId, theme } = useAppStore();
  const isDark = theme === "dark";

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

  const { metrics, loading, totalCount, target, targetLabel, notice, lastSuccess, refreshFailed, refresh: fetchData } = useQueryMetrics(sampleSize, includeSystem);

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
    <AppShell>
      <div className="space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Monitor</h1>
            {targetLabel && <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">{targetLabel}</p>}
          </div>
          <Link to="/tracked-queries" className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-blue-700 dark:border-slate-600 dark:text-blue-300">
            Tracked queries <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </header>
        {isConnected && (
          <section aria-labelledby="workload-overview" className="space-y-3">
            <h2 id="workload-overview" className="text-base font-semibold text-slate-900 dark:text-slate-100">Workload overview</h2>
            <ChartsRow metrics={metrics} />
          </section>
        )}
        {/* Dense Header & Filters */}
        <div className={`flex flex-col xl:flex-row xl:items-center justify-between gap-4 p-3 rounded-xl border ${isDark ? "bg-slate-800/50 border-slate-700/50" : "bg-white border-slate-200"}`}>
          {/* Left: Title & Quick Stats */}
          <div className="flex items-center gap-4">
            <div>
              <h2 id="query-explorer" tabIndex={-1} className={`text-lg font-bold leading-tight ${isDark ? "text-white" : "text-slate-800"}`}>
                Query Impact Explorer
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                Find costly queries, then choose Track query to measure a change.
              </p>
              <div className="flex items-center gap-2 text-xs mt-1">
                <span className={isDark ? "text-slate-400" : "text-slate-500"}>
                  Showing {filteredMetrics.length} of {totalCount} queries
                </span>
                <span className={`${isDark ? "text-slate-600" : "text-slate-300"}`}>|</span>
                <span className={`font-mono tabular-nums ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                  {totalDbTime.toFixed(0)} ms total time in sample
                </span>
              </div>
            </div>
          </div>

          {/* Center/Right: Controls */}
          <div className="flex flex-1 flex-col sm:flex-row items-center justify-end gap-3 w-full xl:w-auto">

            {/* Search */}
            <div className="relative w-full sm:w-64 group">
              <Search className={`absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${isDark ? "text-slate-500 group-focus-within:text-blue-500" : "text-slate-400 group-focus-within:text-blue-500"} transition-colors`} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search queries…"
                aria-label="Search queries"
                className={`w-full h-8 pl-8 pr-8 rounded-lg border text-xs font-medium transition-all ${isDark
                  ? "bg-slate-900/50 border-slate-600/50 text-white placeholder:text-slate-600 focus:bg-slate-900 focus:border-blue-500/50"
                  : "bg-slate-50 border-slate-200 text-slate-700 placeholder:text-slate-400 focus:bg-white focus:border-blue-500"
                  } focus:ring-2 focus:ring-blue-500/20 outline-none`}
              />
              {searchTerm && (
                <button onClick={() => setSearchTerm("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

            {/* Filters */}
            <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:pb-0">
              {[
                { id: "slow", label: "Slow (>500ms)", color: "red" },
                { id: "high-freq", label: "Freq (>1k)", color: "orange" },
              ].map(filter => (
                <button
                  key={filter.id}
                  aria-pressed={activeFilter === filter.id}
                  onClick={() => setActiveFilter(activeFilter === filter.id ? null : filter.id)}
                  className={`h-7 px-3 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${activeFilter === filter.id
                    ? filter.color === 'red' ? 'bg-red-500 text-white shadow-sm shadow-red-500/20' : 'bg-orange-500 text-white shadow-sm shadow-orange-500/20'
                    : isDark
                      ? 'bg-slate-700/50 text-slate-400 hover:bg-slate-700 border border-slate-600'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200 border border-slate-200/50'
                    }`}
                >
                  {filter.label}
                </button>
              ))}

              {/* Controls using native select for compactness */}
              <select
                aria-label="Query sample size"
                value={sampleSize}
                onChange={(e) => setSampleSize(Number(e.target.value))}
                className={`h-7 pl-2 pr-6 rounded-md text-xs font-medium border cursor-pointer appearance-none ${isDark ? "bg-slate-700 border-slate-600 text-slate-300" : "bg-white border-slate-200 text-slate-600"
                  }`}
                style={{ backgroundImage: 'none' }}
              >
                {[25, 50, 100].map(s => <option key={s} value={s}>Top {s}</option>)}
              </select>

              {!observationOnly && <button
                onClick={handleReset}
                title="Reset Statistics"
                className={`h-7 px-3 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all border ${isDark
                  ? "bg-red-900/10 border-red-900/30 text-red-400 hover:bg-red-900/20"
                  : "bg-red-50 border-red-100 text-red-600 hover:bg-red-100"
                  }`}
              >
                Reset
              </button>}
            </div>
          </div>
        </div>

        {/* Query Grid */}
        {isConnected && (
          <div role="status" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
            {refreshFailed && <strong className="text-amber-800 dark:text-amber-300">{lastSuccess ? "Stale query statistics" : "Query statistics unavailable"}</strong>}
            {lastSuccess && <span>Last successful query refresh <time dateTime={lastSuccess.toISOString()}>{lastSuccess.toLocaleTimeString()}</time></span>}
            {loading && <span>Refreshing query statistics…</span>}
            {notice && <span>{notice}</span>}
            {trackingMessage && <span>{trackingMessage}</span>}
          </div>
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
      </div>

      {inspectorId && !inspectorQuery && (
        <div role="status" className="mt-3 flex items-center gap-3 text-sm">
          <span>{selected?.error || (isConnected ? "Loading query details…" : "Connect to the database for this query link.")}</span>
          {selected?.error && isConnected && <button type="button" className="underline"
            onClick={() => setDetailAttempt(attempt => attempt + 1)}>Retry</button>}
          <button type="button" className="underline" onClick={closeInspector}>Dismiss</button>
        </div>
      )}
      {inspectorQuery && <InspectorSheet key={inspectorKey}
        query={inspectorQuery}
        isOpen
        shareUrl={link ? new URL("/dashboard?" + link, window.location.origin).href : undefined}
        onClose={closeInspector}
        onCloseFocus={focusAfterInspector}
      />}
    </AppShell>
  );
}
