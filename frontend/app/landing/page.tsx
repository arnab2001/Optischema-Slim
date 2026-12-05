import type * as React from "react";
import { useState } from "react";
import { ArrowRight, Check, Copy, Github } from "lucide-react";
import { Logomark } from "@/components/layout/logomark";

const REPO = "https://github.com/arnab2001/Optischema-Slim";
const SETUP_GUIDE = `${REPO}/blob/main/docs/setup.md`;
const CONNECT_GUIDE = `${REPO}/blob/main/docs/connect-database.md`;
const KUBERNETES_GUIDE = `${REPO}/blob/main/deploy/kubernetes/README.md`;
const FEEDBACK = `${REPO}/issues/new?template=feedback.yml`;

const DEMO_COMMAND = "OPTISCHEMA_IMAGE=ghcr.io/arnab2001/optischema-slim:latest \\\n  docker compose -f docker-compose.outcome.yml up -d";
const RUN_COMMAND = "docker run --rm -p 127.0.0.1:8080:8080 \\\n  -v optischema-history:/app/data \\\n  ghcr.io/arnab2001/optischema-slim:latest";

/** Output of `./demo/query-outcome.sh --check` on December 4, 2026 (PostgreSQL 18.7, Apple Silicon). */
const DEMO_RESULTS = [
  { fixture: "add_index", change: "Add an index for an equality lookup", verdict: "Improvement", detail: "−99.69% mean ms/call", tone: "positive" },
  { fixture: "drop_index", change: "Drop it again, back to a sequential scan", verdict: "Regression", detail: "+20,326% mean ms/call", tone: "negative" },
  { fixture: "reset", change: "Reset statistics between windows", verdict: "Inconclusive", detail: "Statement missing or inaccessible", tone: "caution" },
  { fixture: "selective_reset", change: "Restart one statement's counters", verdict: "Inconclusive", detail: "Statistics epoch changed between windows", tone: "caution" },
] as const;

const TONE = {
  positive: "text-[var(--wb-positive)]",
  negative: "text-[var(--wb-negative)]",
  caution: "text-[var(--wb-heat)]",
} as const;

const STEPS = [
  { title: "Track a costly statement", body: "Pick it from the Monitor, ranked by its share of execution time. Tracking is scoped to the server, database, role and query ID." },
  { title: "Let the baseline collect", body: "The backend samples pg_stat_statements counters every 30 seconds, with or without a browser open, and keeps the history in SQLite." },
  { title: "Ship your change your usual way", body: "OptiSchema does not deploy anything. Your migration goes through your normal review and release process." },
  { title: "Mark the deployment", body: "Record the change reference. Baseline and comparison windows are suggested from compatible samples, with optional warmup." },
  { title: "Read the before and after", body: "Mean execution time per call, call counts and coverage in each window. Copy a PR summary or export the full evidence as JSON." },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[var(--wb-canvas)] text-[var(--wb-text)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 wb-control">Skip to content</a>

      <header className="border-b wb-rule bg-[var(--wb-surface)]">
        <nav aria-label="Primary" className="mx-auto flex h-14 max-w-[1080px] items-center justify-between gap-4 px-5">
          <a href="#main" className="flex items-center gap-2 font-semibold tracking-tight">
            <Logomark className="size-5 text-[var(--wb-accent)]" />
            OptiSchema Slim
          </a>
          <ul className="flex items-center gap-1 text-sm">
            <li className="hidden sm:block"><a className="landing-link" href="#how-it-works">How it works</a></li>
            <li className="hidden sm:block"><a className="landing-link" href="#evidence">Evidence</a></li>
            <li className="hidden md:block"><a className="landing-link" href="#quickstart">Quickstart</a></li>
            <li><a className="landing-link" href={SETUP_GUIDE}>Docs</a></li>
            <li>
              <a className="wb-control ml-1" href={REPO}>
                <Github className="size-4" aria-hidden="true" /> GitHub
              </a>
            </li>
          </ul>
        </nav>
      </header>

      <main id="main">
        <section aria-labelledby="hero-title" className="mx-auto grid max-w-[1080px] gap-10 px-5 pb-16 pt-14 lg:grid-cols-[1fr_minmax(0,30rem)] lg:items-center lg:pt-20">
          <div>
            <p className="wb-eyebrow">Open source · MIT · Self-hosted</p>
            <h1 id="hero-title" className="mt-3 text-4xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
              Prove a PostgreSQL change made queries faster.
            </h1>
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-[var(--wb-muted)]">
              Track a costly statement, ship your fix through your normal process, and get a before and after
              you can paste into the pull request. The evidence and its gaps come with it.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#quickstart" className="wb-primary landing-cta">Run the seeded demo <ArrowRight className="size-4" aria-hidden="true" /></a>
              <a href={SETUP_GUIDE} className="wb-control landing-cta">Read the setup guide</a>
            </div>
          </div>
          <DemoReport />
        </section>

        <section id="how-it-works" aria-labelledby="how-title" className="border-y wb-rule bg-[var(--wb-surface)]">
          <div className="mx-auto max-w-[1080px] px-5 py-16">
            <h2 id="how-title" className="landing-h2">How it works</h2>
            <p className="landing-lede">From a costly statement to a measured result, without OptiSchema touching your deploy.</p>
            <ol className="mt-10 grid gap-x-8 gap-y-8 md:grid-cols-2 lg:grid-cols-5">
              {STEPS.map((step, i) => (
                <li key={step.title} className="border-t-2 border-[var(--wb-accent)] pt-4">
                  <span className="wb-mono text-xs text-[var(--wb-accent-text)]">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-1 font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--wb-muted)]">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="evidence" aria-labelledby="evidence-title" className="mx-auto max-w-[1080px] px-5 py-16">
          <h2 id="evidence-title" className="landing-h2">Evidence, labelled for what it is</h2>
          <p className="landing-lede">
            A lower planner cost is not a faster query. Every result says which kind of evidence it rests on, and every
            report works with AI turned off.
          </p>
          <dl className="mt-10 grid gap-px overflow-hidden rounded-[.625rem] border wb-rule bg-[var(--wb-border)] md:grid-cols-3">
            <EvidenceClass term="Planner estimate" tone="text-[var(--wb-accent-text)]">
              HypoPG builds a hypothetical index and EXPLAIN compares plan costs. Shown as an estimate. Without HypoPG on
              the server, a suggested index is marked <em>not tested</em> instead of failing.
            </EvidenceClass>
            <EvidenceClass term="Production observation" tone="text-[var(--wb-positive)]">
              Execution time and call deltas from compatible pg_stat_statements samples before and after your deployment,
              weighted by calls. Traffic per window is shown next to the result.
            </EvidenceClass>
            <EvidenceClass term="Inconclusive" tone="text-[var(--wb-heat)]">
              Statistics resets, restarts, missing statements, collection gaps or too few calls. The report names the
              reason instead of printing a number it cannot support.
            </EvidenceClass>
          </dl>
        </section>

        <section aria-labelledby="coverage-title" className="border-y wb-rule bg-[var(--wb-surface)]">
          <div className="mx-auto grid max-w-[1080px] gap-10 px-5 py-16 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 id="coverage-title" className="landing-h2">Know what you cannot see</h2>
              <p className="landing-lede">
                PostgreSQL counts every role's statements but shows their text only to roles that may read all
                statistics. OptiSchema measures that gap instead of hiding it. Use the{' '}
                <a className="landing-inline-link" href={`${REPO}/blob/main/scripts/monitoring-role.sql`}>monitoring-role script</a> for a dedicated least-privilege role.
              </p>
              <ul className="mt-6 space-y-3 text-sm leading-relaxed text-[var(--wb-muted)]">
                <li><strong className="font-medium text-[var(--wb-text)]">Coverage.</strong> The share of the server's statement time the list actually covers.</li>
                <li><strong className="font-medium text-[var(--wb-text)]">Hidden by permissions.</strong> Which roles' statements are hidden, with the GRANT an administrator can run.</li>
                <li><strong className="font-medium text-[var(--wb-text)]">Wrong database.</strong> Connected to <code className="wb-mono">postgres</code> while the work runs elsewhere? It moves you to the busy database.</li>
              </ul>
            </div>
            <CoverageExample />
          </div>
        </section>

        <section aria-labelledby="data-title" className="mx-auto max-w-[1080px] px-5 py-16">
          <h2 id="data-title" className="landing-h2">Where your data goes</h2>
          <div className="mt-6 grid gap-6 text-sm leading-relaxed text-[var(--wb-muted)] md:grid-cols-2">
            <p>
              <strong className="font-medium text-[var(--wb-text)]">Collection and history stay in your instance.</strong>{" "}
              OptiSchema runs as one container next to your database and stores samples and reports in a local SQLite
              file. Tracking and reports need no external service.
            </p>
            <p>
              <strong className="font-medium text-[var(--wb-text)]">AI analysis is optional and on request.</strong>{" "}
              When you ask for it, the query text, schema and plan go to the provider you configured: Gemini, DeepSeek,
              an OpenAI-compatible API, or a local model through Ollama, which keeps everything on your machine.
            </p>
          </div>
        </section>

        <section id="quickstart" aria-labelledby="quickstart-title" className="border-t wb-rule bg-[var(--wb-surface)]">
          <div className="mx-auto max-w-[1080px] px-5 py-16">
            <h2 id="quickstart-title" className="landing-h2">Quickstart</h2>
            <p className="landing-lede">The seeded demo needs Docker with Compose and a checkout of the repository. To connect your own database, run the published image with Docker or <a className="landing-inline-link" href={KUBERNETES_GUIDE}>Kubernetes</a> for always-on collection.</p>
            <div className="mt-10 grid gap-8 lg:grid-cols-2">
              <QuickstartPath
                title="See a finished comparison"
                command={DEMO_COMMAND}
                after={<>Open <code className="wb-mono">http://127.0.0.1:8452</code> and choose <strong className="font-medium text-[var(--wb-text)]">Open seeded comparison</strong>. Collection takes about a minute. With PostgreSQL binaries, uv and npm installed, <code className="wb-mono">./demo/query-outcome.sh</code> runs the same demo without Docker.</>}
              />
              <QuickstartPath
                title="Connect your own database"
                command={RUN_COMMAND}
                after={<>Open <code className="wb-mono">http://127.0.0.1:8080</code> and enter an address the container can reach. You need <code className="wb-mono">pg_stat_statements</code> 1.9 or later, preloaded. HypoPG is optional. The <a className="landing-inline-link" href={CONNECT_GUIDE}>connection guide</a> covers roles, TLS, port-forwards and managed services, including <a className="landing-inline-link" href={`${CONNECT_GUIDE}#verify-the-server-certificate`}>certificate verification</a> with <code className="wb-mono">sslmode=verify-full</code> and <code className="wb-mono">sslrootcert</code>.</>}
              />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t wb-rule">
        <div className="mx-auto flex max-w-[1080px] flex-col gap-6 px-5 py-10 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-md text-[var(--wb-muted)]">
            Built by one developer. If you try it, say what worked and what did not. It decides what gets built next.
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            <li><a className="landing-inline-link" href={FEEDBACK}>Share feedback</a></li>
            <li><a className="landing-inline-link" href={SETUP_GUIDE}>Setup guide</a></li>
            <li><a className="landing-inline-link" href={CONNECT_GUIDE}>Connect a database</a></li>
            <li><a className="landing-inline-link" href={REPO}>Source (MIT)</a></li>
          </ul>
        </div>
      </footer>
    </div>
  );
}

function DemoReport() {
  return (
    <figure className="wb-surface min-w-0 overflow-hidden shadow-[var(--wb-shadow-pop)]">
      <div className="flex items-center justify-between gap-3 border-b wb-rule px-4 py-2.5">
        <span className="wb-eyebrow">Seeded demo results</span>
        <span className="wb-mono text-[11px] text-[var(--wb-faint)]">query-outcome.sh --check</span>
      </div>
      <table className="w-full text-left text-[13px]">
        <caption className="sr-only">Verdicts from the four seeded demo fixtures</caption>
        <thead className="text-[11px] uppercase tracking-[.06em] text-[var(--wb-faint)]">
          <tr>
            <th scope="col" className="px-4 pb-1.5 pt-3 font-medium">Change</th>
            <th scope="col" className="px-4 pb-1.5 pt-3 font-medium">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {DEMO_RESULTS.map(row => (
            <tr key={row.fixture} className="border-t wb-rule align-top">
              <td className="px-4 py-3">
                <div className="wb-mono text-xs text-[var(--wb-muted)]">{row.fixture}</div>
                <div className="mt-0.5">{row.change}</div>
              </td>
              <td className="px-4 py-3">
                <div className={`font-semibold ${TONE[row.tone]}`}>{row.verdict}</div>
                <div className="mt-0.5 text-xs text-[var(--wb-muted)]">{row.detail}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="border-t wb-rule bg-[var(--wb-raised)] px-4 py-2.5 text-xs text-[var(--wb-muted)]">
        One run on PostgreSQL 18.7 with AI disabled. Collector SQL averaged 0.49 ms per poll.
      </figcaption>
    </figure>
  );
}

function EvidenceClass({ term, tone, children }: { term: string; tone: string; children: React.ReactNode }) {
  return (
    <div className="bg-[var(--wb-surface)] p-6">
      <dt className={`font-semibold ${tone}`}>{term}</dt>
      <dd className="mt-2 text-sm leading-relaxed text-[var(--wb-muted)]">{children}</dd>
    </div>
  );
}

function CoverageExample() {
  const segments = [
    { label: "Listed here", share: 0.62, tone: "bg-[var(--wb-accent)]" },
    { label: "Hidden by permissions", share: 0.26, tone: "bg-[var(--wb-heat-bar)]" },
    { label: "Other databases", share: 0.12, tone: "bg-[var(--wb-faint)] opacity-40" },
  ];
  return (
    <figure className="min-w-0 rounded-[.625rem] bg-[var(--wb-heat-weak)] p-5 text-[13px]">
      <p className="font-medium">This list covers <span className="wb-mono">62%</span> of the statement time on this server.</p>
      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-[var(--wb-sunken)]" aria-hidden="true">
        {segments.map(s => <span key={s.label} className={s.tone} style={{ width: `${s.share * 100}%` }} />)}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--wb-muted)]">
        {segments.map(s => (
          <li key={s.label} className="flex items-center gap-1.5">
            <span className={`size-2 rounded-sm ${s.tone}`} aria-hidden="true" />{s.label} <span className="wb-mono">{Math.round(s.share * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[var(--wb-muted)]">
        <strong className="font-medium text-[var(--wb-text)]">Hidden by permissions.</strong> Statements from{" "}
        <code className="wb-mono">otel_collector</code> are counted but their SQL is not visible to this role. An administrator can run:
      </p>
      <pre className="mt-2 overflow-x-auto rounded-md border wb-rule bg-[var(--wb-surface)] px-3 py-2 text-xs"><code>GRANT pg_read_all_stats TO "app";</code></pre>
      <figcaption className="mt-3 text-xs text-[var(--wb-faint)]">Illustration of the coverage panel. Shares are examples.</figcaption>
    </figure>
  );
}

function QuickstartPath({ title, command, after }: { title: string; command: string; after: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="min-w-0">
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-3 overflow-hidden rounded-[.625rem] border wb-rule bg-[#121417] text-[#e7e9ec]">
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
          <span className="wb-mono text-[11px] text-[#9ba2ad]">shell</span>
          <button type="button" onClick={copy} className="landing-copy" aria-label={`Copy commands: ${title}`}>
            {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <pre className="overflow-x-auto px-3 py-3 text-[12.5px] leading-relaxed"><code>{command}</code></pre>
      </div>
      <span className="sr-only" role="status" aria-live="polite">{copied ? "Commands copied" : ""}</span>
      <p className="mt-3 text-sm leading-relaxed text-[var(--wb-muted)]">{after}</p>
    </div>
  );
}
