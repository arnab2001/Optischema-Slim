import { useConnectionStore } from "@/store/connectionStore";
import { ConnectionWizard } from "@/components/connection-wizard";
import { ExtensionCheck } from "@/components/extension-check";
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, DatabaseZap } from "lucide-react";
import { useAppStore } from "@/store/appStore";

function SeededDemo() {
  const [entry, setEntry] = useState<{
    target: string;
    trackId: number;
    status: string;
    before: number | null;
    after: number | null;
  } | null>(null);
  const mean = (value: number | null) => value == null ? "Unavailable" :
    `${value.toLocaleString(undefined, {maximumSignificantDigits: 4})} ms/call`;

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
            if (result.ok) {
              const report = await result.json();
              if (controller.signal.aborted) return;
              setEntry({target, trackId: first.id, status: report.status, before: report.baseline.mean_ms, after: report.comparison.mean_ms});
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

  return <section className="wb-surface overflow-hidden">
    <div className="p-5 sm:p-6">
      <h2 className="text-xl font-semibold tracking-tight">Seeded PostgreSQL demo</h2>
      <p className="wb-muted mt-1 max-w-prose text-sm">A real index change on disposable data. No database credentials or AI key required.</p>
      {entry ? (
        <>
          <div className="wb-raised wb-rule mt-5 rounded-xl border p-3.5">
            <p className="text-sm font-semibold">{entry.status}</p>
            <dl className="mt-2 grid grid-cols-2 gap-3">
              {[
                {label: "Baseline", value: entry.before},
                {label: "After deploy", value: entry.after},
              ].map(({label, value}) => <div key={label}>
                <dt className="wb-muted text-xs">{label}</dt>
                <dd className="mt-1 text-base font-semibold tracking-tight tabular-nums">{mean(value)}</dd>
              </div>)}
            </dl>
          </div>
          <Link to="/tracked-queries" state={{target: entry.target, trackId: entry.trackId}} className="wb-primary mt-5">
            Open seeded comparison <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </>
      ) : <p role="status" className="wb-muted mt-4 text-sm">Collecting the demo comparison. This usually takes about a minute.</p>}
    </div>
  </section>;

}

export default function Home() {
  const { isConnected, observationOnly, outcomeDemo, syncStatus } = useConnectionStore();
  const theme = useAppStore(state => state.theme);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    void syncStatus().finally(() => setLoading(false));
  }, [syncStatus]);

  const offerQuickstart = !isConnected && !showForm && !observationOnly && !outcomeDemo;

  return (
    <main className={`workbench min-h-dvh ${theme === "dark" ? "dark" : ""}`}>
      <div className="mx-auto grid min-h-dvh max-w-6xl items-start gap-6 px-4 py-5 sm:px-8 sm:py-8 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:gap-10">
        <header className="wb-rail rounded-2xl border p-6 sm:p-8 lg:p-9">
          <div className="mb-7 flex items-center gap-2.5 sm:mb-10">
            <span className="wb-mark"><DatabaseZap className="size-[17px]" aria-hidden="true" /></span>
            <span className="text-sm font-semibold">OptiSchema Slim</span>
          </div>
          <h1 className="text-4xl font-semibold leading-[1.04] tracking-[-.06em] sm:text-5xl lg:text-[3.4rem]">Measure a PostgreSQL change.</h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-[#c4d7cd] sm:text-base">Find a costly query, compare its execution time across a deploy, and share the evidence in a PR.</p>
          {!loading && offerQuickstart && <a href="https://github.com/arnab2001/Optischema-Slim/blob/HEAD/demo/query-outcome.md"
            className="wb-rail-control mt-6 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium">
            Seeded demo quickstart <ArrowRight className="size-4" aria-hidden="true" />
          </a>}
        </header>

        <div className="min-w-0 space-y-3">
          {loading ? <p role="status" className="wb-surface wb-muted p-5 text-sm">Checking database connection…</p> : <>
            {outcomeDemo && <SeededDemo />}

            {isConnected && !showForm && (outcomeDemo ? (
              <details className="wb-disclosure">
                <summary className="cursor-pointer text-sm font-medium">Demo database setup</summary>
                <div className="mt-3"><ExtensionCheck /></div>
              </details>
            ) : <ExtensionCheck onBack={observationOnly ? undefined : () => setShowForm(true)} />)}

            {(!isConnected || showForm) && !observationOnly && !outcomeDemo && (
              <ConnectionWizard onConnect={() => setShowForm(false)} />
            )}
            {!isConnected && observationOnly && (
              <p role="alert" className="wb-surface wb-caution p-4 text-sm">
                PostgreSQL is disconnected. Set DATABASE_URL for the OptiSchema process and restart it to reconnect in observation-only mode.
              </p>
            )}
          </>}
        </div>
      </div>
    </main>
  );
}
