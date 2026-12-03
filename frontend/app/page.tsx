import { useConnectionStore } from "@/store/connectionStore";
import { ConnectionWizard } from "@/components/connection-wizard";
import { ExtensionCheck } from "@/components/extension-check";
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";

function SeededDemo() {
  const [entry, setEntry] = useState<{target: string; trackId: number} | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const api = (import.meta.env.VITE_API_URL || "") + "/api/tracking";
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const response = await fetch(api, {signal: controller.signal});
        if (response.ok) {
          const {target, tracks} = await response.json();
          const first = tracks[0];
          if (first) {
            const result = await fetch(api + "/" + first.id + "/report", {signal: controller.signal});
            if (result.ok && !controller.signal.aborted) {
              setEntry({target, trackId: first.id});
              return;
            }
          }
        }
      } catch {
        // The demo may still be starting or collecting its comparison window.
      }
      if (!controller.signal.aborted) timer = setTimeout(check, 2500);
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return <section className="rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="font-semibold">Seeded PostgreSQL demo</h2>
    <p className="mt-1 text-sm text-slate-600">Compare a query before and after an index change. The demo uses disposable data and needs no AI key.</p>
    {entry ? (
      <Link to="/tracked-queries" state={entry} className="mt-4 inline-flex rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
        Open seeded comparison
      </Link>
    ) : <p role="status" className="mt-4 text-sm text-slate-600">Collecting the demo comparison. This usually takes about a minute.</p>}
  </section>;
}

export default function Home() {
  const { isConnected, observationOnly, outcomeDemo, syncStatus } = useConnectionStore();
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    void syncStatus().finally(() => setLoading(false));
  }, [syncStatus]);

  return (
    <main className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto w-full max-w-md space-y-5">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight">OptiSchema Slim</h1>
          <p className="mt-2 text-sm text-slate-600">Find costly PostgreSQL queries and measure what changed after a deploy.</p>
        </header>

        {loading ? <p role="status" className="text-sm text-slate-600">Checking database connection…</p> : <>
          {outcomeDemo && <SeededDemo />}

          {isConnected && !showForm && (
            <ExtensionCheck onBack={observationOnly || outcomeDemo ? undefined : () => setShowForm(true)} />
          )}

          {!isConnected && !showForm && !observationOnly && !outcomeDemo && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold">Try the seeded demo</h2>
              <p className="mt-1 text-sm text-slate-600">See a saved before/after result with disposable PostgreSQL data. The demo needs no database credentials or AI key.</p>
              <a href="https://github.com/arnab2001/Optischema-Slim/blob/HEAD/demo/query-outcome.md" className="mt-3 inline-block text-sm font-medium text-blue-700 underline">
                Seeded demo quickstart
              </a>
            </section>
          )}

          {(!isConnected || showForm) && !observationOnly && !outcomeDemo && (
            <ConnectionWizard onConnect={() => setShowForm(false)} />
          )}
          {!isConnected && observationOnly && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
              PostgreSQL is disconnected. Set DATABASE_URL for the OptiSchema process and restart it to reconnect in observation-only mode.
            </p>
          )}
        </>}
      </div>
    </main>
  );
}
