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
import { ArrowUpRight, ChevronDown, Database, Search, X } from "lucide-react";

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
      <div className="wb-page space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="wb-title">Monitor</h1>
            {targetLabel && <p className="wb-muted mt-2 flex items-center gap-2 text-xs">
              <Database className="size-3.5 shrink-0" aria-hidden="true" />
              <code className="wb-mono break-all">{targetLabel}</code>
            </p>}
          </div>
          <Link to="/tracked-queries" className="wb-control">
            Tracked queries <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </header>

        <section aria-labelledby="query-explorer" className="wb-toolbar">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="query-explorer" tabIndex={-1} className="text-lg font-semibold tracking-tight">Query Impact Explorer</h2>
              <p className="wb-muted mt-1 text-sm">Find costly queries, then choose Track query to measure a change.</p>
            </div>
            {isConnected && lastSuccess && <span className="wb-muted text-xs">
              <span className="sr-only">Last successful query refresh </span>
              <span aria-hidden="true">Last refreshed </span>
              <time dateTime={lastSuccess.toISOString()} className="wb-mono">{lastSuccess.toLocaleTimeString()}</time>
            </span>}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <div className="relative min-w-0 grow basis-52 sm:max-w-sm">
              <Search className="wb-muted pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
              <input type="search" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search queries…" aria-label="Search queries" className="wb-control wb-search w-full" />
              {searchTerm && <button type="button" onClick={() => setSearchTerm("")} aria-label="Clear search"
                className="wb-muted absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5">
                <X className="size-4" aria-hidden="true" />
              </button>}
            </div>
            {[
              { id: "slow", label: "Slow (>500 ms)" },
              { id: "high-freq", label: "Frequent (>1k)" },
            ].map(filter => (
              <button key={filter.id} type="button" aria-pressed={activeFilter === filter.id}
                onClick={() => setActiveFilter(activeFilter === filter.id ? null : filter.id)} className="wb-control">
                {filter.label}
              </button>
            ))}
            <select aria-label="Query sample size" value={sampleSize} onChange={(e) => setSampleSize(Number(e.target.value))} className="wb-control">
              {[25, 50, 100].map(s => <option key={s} value={s}>Top {s}</option>)}
            </select>
            {!observationOnly && <button type="button" onClick={handleReset} title="Reset statement statistics"
              className="wb-control wb-caution sm:ml-auto">Reset statistics</button>}
          </div>

          {isConnected && <div className="wb-muted mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <span>Showing <strong>{filteredMetrics.length}</strong> of {totalCount} queries</span>
            <span><span className="wb-mono">{Number(totalDbTime.toFixed(0)).toLocaleString()}</span> ms total time in sample</span>
          </div>}
        </section>

        {isConnected && (refreshFailed || loading || notice || trackingMessage) && (
          <div role="status" className="wb-muted flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            {refreshFailed && <strong className="wb-caution">{lastSuccess ? "Stale query statistics" : "Query statistics unavailable"}</strong>}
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
        {isConnected && metrics.length > 0 && (
          <details className="wb-disclosure" onToggle={event => setShowBreakdown(event.currentTarget.open)}>
            <summary className="wb-chart-summary cursor-pointer text-sm font-semibold">
              Workload breakdown <ChevronDown className="wb-muted size-4" aria-hidden="true" />
            </summary>
            {showBreakdown && <div className="mt-3"><ChartsRow metrics={metrics} /></div>}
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
