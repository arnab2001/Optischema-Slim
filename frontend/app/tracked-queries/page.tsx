import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { TrackingPanel, trackingKey } from "@/components/dashboard/tracking-panel";
import { useQueryMetrics } from "@/hooks/useQueryMetrics";
import { useConnectionStore } from "@/store/connectionStore";

export default function TrackedQueriesPage() {
  const isConnected = useConnectionStore(state => state.isConnected);
  const { target, targetLabel, metrics, notice } = useQueryMetrics();
  const state = useLocation().state as {target?: string; trackId?: number} | null;
  const previews = new Map(metrics.flatMap(query => query.tracking_preview
    ? [[trackingKey(query), query.tracking_preview] as const] : []));

  return (
    <AppShell>
      <div className="space-y-4">
        <Link to="/dashboard#query-explorer" className="inline-flex items-center gap-2 text-sm text-blue-700 underline dark:text-blue-300">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Find queries in Monitor
        </Link>
        {target ? (
          <TrackingPanel key={target} target={target} targetLabel={targetLabel} previews={previews}
            requestedId={state?.target === target ? state.trackId : undefined}/>
        ) : (
          <>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Tracked queries</h1>
            <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
              {notice || (isConnected ? "Checking the database connection…" : (
                <><Link className="underline" to="/">Connect a database</Link> to track queries.</>
              ))}
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}
