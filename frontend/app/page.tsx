import { useConnectionStore } from "@/store/connectionStore";
import { ConnectionWizard } from "@/components/connection-wizard";
import { ExtensionCheck } from "@/components/extension-check";
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { Logomark } from "@/components/layout/logomark";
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
      <h2 className="text-base font-semibold tracking-tight">Seeded PostgreSQL demo</h2>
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
                <dd className="mt-1 font-mono text-base font-medium tracking-tight tabular-nums">{mean(value)}</dd>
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

const SETUP = ["Connect", "Check access", "Open Monitor"];

function SetupSteps({current}: {current: number}) {
  return <ol aria-label="Setup" className="flex items-center gap-2 px-1 text-[12.5px]">
    {SETUP.map((label, i) => {
      const n = i + 1;
      const done = n < current;
      const here = n === current;
      return <li key={label} aria-current={here ? "step" : undefined} className="flex min-w-0 items-center gap-2">
        {i > 0 && <span className={`h-px w-4 shrink-0 sm:w-8 ${done || here ? "bg-[var(--wb-accent)]" : "bg-[var(--wb-border-strong)]"}`} aria-hidden="true" />}
        <span className={`flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-2xs ${
          done ? "bg-[var(--wb-accent)] text-white" : here ? "border border-[var(--wb-accent)] text-[var(--wb-accent-text)]" : "border wb-rule wb-faint"}`}>
          {done ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : n}
        </span>
        <span className={`truncate ${here ? "font-medium" : "wb-muted"}`}>{label}<span className="sr-only">{done ? " (done)" : ""}</span></span>
      </li>;
    })}
  </ol>;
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
    <main className={`workbench wb-enter min-h-dvh ${theme === "dark" ? "dark" : ""}`}>
      <div className="mx-auto grid min-h-dvh max-w-6xl items-start gap-6 px-4 py-5 sm:px-8 sm:py-8 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-14">
        <header className="flex flex-col p-1 sm:p-2 lg:py-6 lg:pr-6">
          <div className="mb-10 flex items-center gap-2.5 sm:mb-14">
            <span className="wb-mark"><Logomark /></span>
            <span className="text-[13px] font-semibold tracking-tight">OptiSchema <span className="wb-faint font-normal">Slim</span></span>
          </div>
          <h1 className="max-w-[16ch] text-[2rem] font-semibold leading-[1.08] tracking-[-.035em] [text-wrap:balance] sm:text-[2.5rem]">
            Prove a PostgreSQL change made queries faster.
          </h1>
          <p className="wb-muted mt-4 max-w-md text-[14px] leading-relaxed">
            Find the statement that costs the most, capture its baseline, deploy your fix, and get a before/after you can paste into the PR.
          </p>

          {/* The product workflow, in order. Each step names the screen that does it.
              Setup progress lives in the stepper on the right, so the two never blur. */}
          <p className="wb-eyebrow mt-8 mb-3">How it works</p>
          <ol className="max-w-md space-y-0 border-l wb-rule">
            {[
              {step: "Find", body: "Rank statements by total execution time from pg_stat_statements.", where: "Monitor"},
              {step: "Track", body: "Mark a statement before you ship. Its baseline window starts now.", where: "Track"},
              {step: "Compare", body: "After the deploy, mean time per call is compared window to window.", where: "Tracked queries"},
            ].map((item, i) => (
              <li key={item.step} className="relative pb-5 pl-5 last:pb-0">
                <span className="absolute -left-[5px] top-1.5 size-[9px] rounded-full border-2 border-[var(--wb-canvas)] bg-[var(--wb-border-strong)]" aria-hidden="true" />
                <p className="flex items-baseline gap-2 text-[13px]">
                  <span className="wb-faint font-mono text-2xs">0{i + 1}</span>
                  <span className="font-semibold">{item.step}</span>
                  <span className="wb-faint text-2xs">{item.where}</span>
                </p>
                <p className="wb-muted mt-0.5 text-[13px] leading-relaxed">{item.body}</p>
              </li>
            ))}
          </ol>

          <p className="wb-faint mt-8 flex items-center gap-2 text-xs">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Statistics stay in this instance. AI analysis is optional.
          </p>
          {!loading && offerQuickstart && <a href="https://github.com/arnab2001/Optischema-Slim/blob/HEAD/demo/query-outcome.md"
            className="wb-link mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium">
            No database handy? Seeded demo setup on GitHub <ArrowRight className="size-3.5 -rotate-45" aria-hidden="true" />
          </a>}
        </header>

        <div className="min-w-0 space-y-3">
          {!loading && !outcomeDemo && <SetupSteps current={isConnected && !showForm ? 2 : 1} />}
          {loading ? <div role="status" aria-label="Checking database connection" className="wb-surface space-y-3 p-5"><div className="wb-skeleton h-4 w-40" /><div className="wb-skeleton h-8 w-full" /><div className="wb-skeleton h-8 w-full" /><div className="wb-skeleton h-8 w-2/3" /></div> : <>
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
