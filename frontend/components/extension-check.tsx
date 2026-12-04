import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, Circle, Loader2, Minus, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useConnectionStore } from "@/store/connectionStore";
import { RoleList, useSwitchDatabase } from "@/components/data-coverage";
import { CopySql } from "@/components/ui/copy-sql";
import { formatShare } from "@/lib/format";
import type { Visibility } from "@/lib/visibility";

interface ExtensionDetail {
  name: string;
  available: boolean;
  enabled: boolean;
  preload_missing?: boolean;
  readable?: boolean;
  remediation?: string | null;
}

interface Access {
  server_version: string;
  database: string;
  role: string;
  reads_all_stats: boolean;
  /** Measured, not assumed: where this server's statement time goes and what this role can read. */
  hidden?: Visibility | null;
}

interface Readiness {
  extensions: ExtensionDetail[];
  access?: Access | null;
  target_verified: boolean;
}

/** pass: ready. warn: works with a gap. fail: blocks the core workflow. off: optional and absent. */
type State = "pass" | "warn" | "fail" | "off";

const STATE_ICON: Record<State, ReactNode> = {
  pass: <Check className="size-3.5" strokeWidth={2.5} />,
  warn: <Minus className="size-3.5" strokeWidth={2.5} />,
  fail: <X className="size-3.5" strokeWidth={2.5} />,
  off: <Circle className="size-2.5" strokeWidth={2.5} />,
};
const STATE_TONE: Record<State, string> = {
  pass: "bg-[var(--wb-positive-weak)] text-[var(--wb-positive)]",
  warn: "bg-[var(--wb-heat-weak)] text-[var(--wb-heat)]",
  fail: "bg-[var(--wb-negative-weak)] text-[var(--wb-negative)]",
  off: "bg-[var(--wb-raised)] text-[var(--wb-faint)]",
};

function Row({ state, title, tag, children }: { state: State; title: string; tag?: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3 py-3">
      <span className={`mt-px flex size-5 shrink-0 items-center justify-center rounded-full ${STATE_TONE[state]}`} aria-hidden="true">{STATE_ICON[state]}</span>
      <div className="min-w-0 flex-1 text-[13px]">
        <p className="flex items-baseline gap-2">
          <span className="font-medium">{title}</span>
          {tag && <span className="wb-faint text-2xs">{tag}</span>}
          <span className="sr-only">{state === "pass" ? "ready" : state === "fail" ? "blocked" : state === "warn" ? "partial" : "not set up"}</span>
        </p>
        {children && <div className="wb-muted mt-0.5 leading-relaxed">{children}</div>}
      </div>
    </li>
  );
}


/**
 * Connecting as the app's own role is the normal case: every query that app runs is visible.
 * Only other roles' statements are hidden, so we size that gap instead of warning in the abstract.
 */
function WorkloadRow({ access, onSwitched }: { access: Access; onSwitched: () => void }) {
  const observationOnly = useConnectionStore((state) => state.observationOnly);
  const { switchTo, switching, error } = useSwitchDatabase(onSwitched);
  const away = access.hidden?.elsewhere;
  if (!away) return null;
  return (
    <Row state="fail" title="Database with the workload" tag="wrong database">
      {formatShare(away.share)} of this server's statement time runs in <code className="wb-mono">{away.database}</code>, not{" "}
      <code className="wb-mono">{access.database}</code>. The Monitor only lists the connected database.
      {!observationOnly && (
        <button type="button" disabled={switching} onClick={() => switchTo(away.database)} className="wb-link mt-1 block font-medium disabled:opacity-60">
          {switching ? "Switching…" : `Switch to ${away.database}`}
        </button>
      )}
      {error && <span role="alert" className="mt-1 block text-[var(--wb-negative)]">{error}</span>}
    </Row>
  );
}

function VisibilityRows({ access }: { access: Access }) {
  if (access.reads_all_stats) {
    return <Row state="pass" title="Queries from every role">This role can see statements run by all users.</Row>;
  }
  const gap = access.hidden;
  return <>
    <Row state="pass" title={`Queries run by ${access.role}`}>
      Every statement this role runs is listed and can be tracked.
    </Row>
    {gap && gap.hidden_share > 0 ? (
      <Row state={gap.significant ? "warn" : "off"} title="Queries from other roles" tag={gap.significant ? "not visible" : "not needed"}>
        {formatShare(gap.hidden_share)} of database time comes from <RoleList roles={gap.hidden_roles} />.
        {gap.significant
          ? <> That is enough to hide a costly query. To include it, an administrator can run:</>
          : <> That is usually maintenance or monitoring traffic. You can skip this.</>}
        {gap.grant_sql && <CopySql sql={gap.grant_sql} />}
      </Row>
    ) : null}
  </>;
}

const sqlIn = (text?: string | null) => text?.match(/(CREATE EXTENSION [^;]+;)/i)?.[1] ?? null;

/**
 * Step 2 of onboarding: what this connection can and cannot do, each gap with the exact fix.
 * Only pg_stat_statements blocks the workflow; everything else degrades gracefully and says how.
 */
export function ExtensionCheck({ onBack }: { onBack?: () => void }) {
  const observationOnly = useConnectionStore((state) => state.observationOnly);
  const redirectedFrom = useConnectionStore((state) => state.redirectedFrom);
  const { switchTo: switchBack, switching: switchingBack } = useSwitchDatabase(() => void checkExtensions());
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [checking, setChecking] = useState(true);
  const [enabling, setEnabling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apiUrl = import.meta.env.VITE_API_URL || "";

  const checkExtensions = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/connection/extension/status`);
      if (!res.ok) throw new Error();
      const data: Readiness = await res.json();
      if (!data.extensions.length) throw new Error();
      setReadiness(data);
    } catch {
      setReadiness(null);
      setError("Could not check this database. Check the connection and try again.");
    } finally {
      setChecking(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    void checkExtensions();
  }, [checkExtensions]);

  async function enable(name: string) {
    setEnabling(name);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/connection/extension/enable/${name}`, { method: "POST" });
      if (!res.ok) {
        setError(`Could not enable ${name} with this role. Run the SQL below as an administrator, then re-check.`);
        return;
      }
      await checkExtensions();
    } catch {
      setError("Could not reach OptiSchema. Check the connection and try again.");
    } finally {
      setEnabling(null);
    }
  }

  const ext = (name: string) => readiness?.extensions.find(e => e.name === name);
  const stats = ext("pg_stat_statements");
  const hypo = ext("hypopg");
  const access = readiness?.access;
  const active = (e?: ExtensionDetail) => !!e && e.enabled && !e.preload_missing && e.readable !== false;
  const statsReady = active(stats);
  const statsSql = sqlIn(stats?.remediation) ?? (stats && !stats.enabled && stats.available && !stats.preload_missing ? "CREATE EXTENSION pg_stat_statements;" : null);
  const hypoSql = sqlIn(hypo?.remediation);

  const enableButton = (e?: ExtensionDetail) =>
    e && !e.enabled && !observationOnly && e.available && !e.preload_missing ? (
      <button type="button" disabled={enabling !== null} onClick={() => enable(e.name)} className="wb-link mt-1 block font-medium disabled:opacity-60">
        {enabling === e.name ? "Enabling…" : `Enable ${e.name}`}
      </button>
    ) : null;

  return (
    <section className="wb-surface overflow-hidden" aria-busy={checking}>
      <div className="wb-rule flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight">Check what this database exposes</h2>
          <p className="wb-muted mt-1 truncate font-mono text-xs">
            {access ? `${access.database} · ${access.role} · PostgreSQL ${access.server_version}` : "Reading server settings…"}
          </p>
          {redirectedFrom && access && (
            <p className="wb-muted mt-2 text-[13px]">
              Connected to <code className="wb-mono">{access.database}</code> instead of{" "}
              <code className="wb-mono">{redirectedFrom.from}</code>: {formatShare(redirectedFrom.share)} of this server's statement time runs there.{" "}
              {!observationOnly && (
                <button type="button" disabled={switchingBack} onClick={() => switchBack(redirectedFrom.from)} className="wb-link font-medium disabled:opacity-60">
                  Use {redirectedFrom.from}
                </button>
              )}
            </p>
          )}
        </div>
        <button type="button" disabled={checking || enabling !== null} onClick={checkExtensions} className="wb-link shrink-0 text-[13px] font-medium disabled:opacity-60">
          {checking ? <Loader2 className="size-4 animate-spin" aria-label="Checking" /> : "Re-check"}
        </button>
      </div>

      <div className="px-4 sm:px-5">
        {checking && !readiness ? (
          <div role="status" className="space-y-3 py-4"><span className="sr-only">Checking the database</span>
            {[0, 1, 2].map(i => <div key={i} className="flex gap-3"><div className="wb-skeleton size-5 rounded-full" /><div className="wb-skeleton h-4 flex-1" /></div>)}
          </div>
        ) : readiness && (
          <ul className="divide-y divide-[var(--wb-border)]">
            <Row state={statsReady ? "pass" : "fail"} title="Statement statistics" tag="required">
              {statsReady
                ? <>Reading <code className="wb-mono">pg_stat_statements</code>. Monitor and tracking will work.</>
                : <>
                  {stats?.remediation ?? <>OptiSchema ranks queries from <code className="wb-mono">pg_stat_statements</code>.</>}
                  {enableButton(stats)}
                  {statsSql && <CopySql sql={statsSql} />}
                  {stats?.preload_missing && stats.remediation?.includes("postgresql.conf") && <CopySql sql="ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements';  -- then restart" />}
                </>}
            </Row>

            {access && <WorkloadRow access={access} onSwitched={checkExtensions} />}
            {access && <VisibilityRows access={access} />}

            {!readiness.target_verified && (
              <Row state="warn" title="Database identity" tag="for tracking">
                Tracking cannot tell if this database is later replaced or restored. Run as an administrator:
                <CopySql sql={`GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO "${(access?.role ?? "monitor_role").replace(/"/g, `""`)}";`} />
              </Row>
            )}

            <Row state={active(hypo) ? "pass" : "off"} title="Index simulation" tag="optional">
              {active(hypo)
                ? <>Can test an index with <code className="wb-mono">hypopg</code> before you create it.</>
                : <>
                  Without it, suggested indexes are shown unverified instead of tested against the planner.
                  {hypo && !hypo.available && <> The <code className="wb-mono">hypopg</code> package is not installed on this server. It needs no restart and reads no table data.</>}
                  {enableButton(hypo)}
                  {hypoSql && <CopySql sql={hypoSql} />}
                </>}
            </Row>
          </ul>
        )}
        {error && <p role="alert" className="pb-3 text-[13px] text-[var(--wb-negative)]">{error}</p>}
      </div>

      <div className="wb-rule flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 sm:px-5">
        <Link to="/dashboard" className={statsReady ? "wb-primary h-9" : "wb-control h-9"}>
          {statsReady || !readiness ? "Open Monitor" : "Open Monitor anyway"} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
        {onBack && <button type="button" className="wb-link text-[13px]" onClick={onBack}>Use a different database</button>}
      </div>
    </section>
  );
}
