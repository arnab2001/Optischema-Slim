import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ChartsRow } from "@/components/dashboard/charts-row";
import { useQueryMetrics } from "@/hooks/useQueryMetrics";
import { useConnectionStore } from "@/store/connectionStore";

export default function DashboardPage() {
  const isConnected = useConnectionStore(state => state.isConnected);
  const { metrics, targetLabel, notice } = useQueryMetrics();

  return (
    <AppShell>
      <div className="space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Monitor</h1>
            {targetLabel && <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">{targetLabel}</p>}
          </div>
          <Link to="/queries" className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-3 py-2 text-sm font-medium text-white">
            Explore queries <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </header>
        {notice && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{notice}</p>}
        {isConnected ? (
          <section aria-labelledby="workload-overview" className="space-y-3">
            <h2 id="workload-overview" className="text-base font-semibold text-slate-900 dark:text-slate-100">Workload overview</h2>
            <ChartsRow metrics={metrics} />
          </section>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            <Link to="/" className="underline">Connect a database</Link> to see its workload.
          </p>
        )}
      </div>
    </AppShell>
  );
}
