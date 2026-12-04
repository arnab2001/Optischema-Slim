import { useState } from "react";
import { ArrowRight, Check, Copy, Loader2 } from "lucide-react";
import { useConnectionStore } from "@/store/connectionStore";

/** Measured by the backend from pg_stat_statements, which reports every row's database and role
 *  even when the connected role cannot read its SQL. */
export interface Visibility {
  database: string;
  role: string;
  /** Share of the server's statement time spent in the connected database. */
  here_share: number;
  /** Share of this database's time run by roles whose SQL is hidden from this connection. */
  hidden_share: number;
  hidden_roles: string[];
  significant: boolean;
  grant_sql: string | null;
  elsewhere: { database: string; share: number; visible_share: number } | null;
}

export const coverageGap = (v?: Visibility | null) => !!v && (!!v.elsewhere || v.significant);

const pct = (share: number) => share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`;
const apiUrl = import.meta.env.VITE_API_URL || "";

function Roles({ roles }: { roles: string[] }) {
  return <>{roles.slice(0, 3).map((role, i) => <span key={role}>{i > 0 && ", "}<code className="wb-mono">{role}</code></span>)}{roles.length > 3 && " and others"}</>;
}

export function GrantSql({ sql }: { sql: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex max-w-xl items-center gap-2 rounded-md border wb-rule bg-[var(--wb-sunken)] py-1 pl-2.5 pr-1">
      <code className="wb-mono min-w-0 flex-1 truncate text-xs" title={sql}>{sql}</code>
      <button type="button" aria-label={`Copy: ${sql}`}
        onClick={() => void navigator.clipboard?.writeText(sql).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
        className="wb-icon-control size-7 shrink-0">
        {copied ? <Check className="size-3.5 text-[var(--wb-positive)]" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      </button>
    </div>
  );
}

/** Reconnects to another database on the same server with the same credentials. */
export function useSwitchDatabase(onSwitched?: () => void) {
  const syncStatus = useConnectionStore(state => state.syncStatus);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function switchTo(database: string) {
    setSwitching(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/connection/database`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ database }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.detail || `Could not connect to ${database}. The previous connection is still active.`);
        return;
      }
      await syncStatus();
      onSwitched?.();
    } catch {
      setError("Could not reach OptiSchema. Check that it is running and try again.");
    } finally {
      setSwitching(false);
    }
  }
  return { switchTo, switching, error };
}

/**
 * Where the statement time on this server goes, split by why it is or is not listed:
 * listed here, hidden by permissions, or in another database. Rendered only when there is a gap.
 */
export function DataCoverage({ visibility: v, onSwitched, scope = "list" }: {
  visibility?: Visibility | null; onSwitched?: () => void; scope?: "list" | "score";
}) {
  const observationOnly = useConnectionStore(state => state.observationOnly);
  const { switchTo, switching, error } = useSwitchDatabase(onSwitched);
  if (!v || !coverageGap(v)) return null;

  const hiddenHere = v.significant ? v.here_share * v.hidden_share : 0;
  const listed = v.here_share - hiddenHere;
  const other = 1 - v.here_share;
  const segments = [
    { key: "listed", share: listed, label: "Listed here", tone: "bg-[var(--wb-accent)]" },
    { key: "hidden", share: hiddenHere, label: "Hidden by permissions", tone: "bg-[var(--wb-heat-bar)]" },
    { key: "other", share: other, label: "Other databases", tone: "bg-[var(--wb-faint)] opacity-40" },
  ].filter(s => s.share > 0.001);
  const what = scope === "score" ? "This health score covers" : "This list covers";

  return (
    <section aria-label="Data coverage" className="rounded-lg bg-[var(--wb-heat-weak)] px-4 py-3 text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-medium">
          {what} <span className="wb-mono">{pct(listed)}</span> of the statement time on this server.
        </p>
        <ul className="wb-muted flex flex-wrap gap-x-3 text-xs">
          {segments.map(s => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className={`size-2 rounded-sm ${s.tone}`} aria-hidden="true" />{s.label} <span className="wb-mono">{pct(s.share)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-[var(--wb-sunken)]" aria-hidden="true">
        {segments.map(s => <span key={s.key} className={s.tone} style={{ width: `${s.share * 100}%` }} />)}
      </div>

      <div className="mt-3 space-y-3">
        {v.elsewhere && (
          <div>
            <p>
              <strong className="font-medium">Wrong database.</strong>{" "}
              <span className="wb-muted">
                {pct(v.elsewhere.share)} of this server's statement time runs in <code className="wb-mono">{v.elsewhere.database}</code>.
                You are connected to <code className="wb-mono">{v.database}</code>. Role <code className="wb-mono">{v.role}</code> can read{" "}
                {v.elsewhere.visible_share >= 0.995 ? "all" : pct(v.elsewhere.visible_share)} of the statement time in <code className="wb-mono">{v.elsewhere.database}</code>.
              </span>
            </p>
            {!observationOnly && (
              <button type="button" disabled={switching} onClick={() => switchTo(v.elsewhere!.database)} className="wb-primary mt-2 h-8">
                {switching ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                Switch to {v.elsewhere.database} <ArrowRight className="size-4" aria-hidden="true" />
              </button>
            )}
            {error && <p role="alert" className="mt-1.5 text-[var(--wb-negative)]">{error}</p>}
          </div>
        )}
        {v.significant && (
          <div>
            <p>
              <strong className="font-medium">Hidden by permissions.</strong>{" "}
              <span className="wb-muted">
                {pct(v.hidden_share)} of the time in <code className="wb-mono">{v.database}</code> comes from <Roles roles={v.hidden_roles} />.
                PostgreSQL counts their statements but shows their SQL only to roles with <code className="wb-mono">pg_read_all_stats</code>,
                so they are left out{scope === "score" ? " of findings" : ""}. To include them, an administrator can run:
              </span>
            </p>
            {v.grant_sql && <GrantSql sql={v.grant_sql} />}
          </div>
        )}
      </div>
    </section>
  );
}
