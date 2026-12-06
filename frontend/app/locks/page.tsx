import { useEffect, useState } from "react";
import { copyCommand } from "@/lib/lock-commands";
import { LockGraph } from "@/components/locks/lock-graph";
import { useLockTree, type LockSession } from "@/hooks/useLockTree";

function duration(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return `${Math.max(0, seconds).toFixed(1)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
}

function Query({query, root}: {query: string | null; root: boolean}) {
  const [expanded, setExpanded] = useState(false);
  return <div className="mt-2 min-w-0">
    <pre className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-xs wb-muted ${expanded ? "" : root ? "line-clamp-3" : "line-clamp-1"}`}>{query || "Query unavailable"}</pre>
    {query && <button type="button" className="wb-faint mt-1 text-xs underline" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? "Collapse query" : "Expand query"}</button>}
  </div>;
}

function HiddenBlocker({node}: {node: LockSession}) {
  const prepared = node.pid === 0;
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="font-mono font-semibold">{prepared ? "prepared transaction" : `pid ${node.pid}`}</span>
      <span className="wb-muted rounded px-1.5 py-0.5">{prepared ? "no session" : "not visible to this role"}</span>
    </div>
    <p className="wb-muted mt-1 text-xs">{prepared
      ? "A prepared (two-phase) transaction holds the lock. Find it in pg_prepared_xacts; COMMIT PREPARED or ROLLBACK PREPARED releases it."
      : "The holder belongs to a role this connection cannot see, or exited between reads. Grant pg_read_all_stats to see it."}</p>
  </div>;
}

function Session({
  node,
  root = false,
  depth = 0,
  onFocusInGraph,
}: {
  node: LockSession;
  root?: boolean;
  depth?: number;
  onFocusInGraph?: (pid: number) => void;
}) {
  const idle = node.state === "idle in transaction";
  const lockTarget = node.relation || (node.transactionid ? `transaction ${node.transactionid}` : node.virtualxid ? `virtual transaction ${node.virtualxid}` : node.locktype || "lock");
  const children = node.children.length > 0 && <ul className={`mt-3 min-w-0 space-y-3 border-l border-[var(--wb-border)] ${depth < 6 ? "ml-1 pl-2 sm:ml-2 sm:pl-4" : "pl-1"}`}>
    {node.children.map(child => <li key={child.pid} className="min-w-0"><Session node={child} depth={depth + 1} /></li>)}
  </ul>;
  if (node.unknown) return <div className="min-w-0"><HiddenBlocker node={node} />{children}</div>;
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="font-mono font-semibold">pid {node.pid}</span>
      {root ? <span className={`rounded px-1.5 py-0.5 ${idle ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "wb-muted"}`}
        title={idle ? "holds locks while idle: usually an application that did not commit" : undefined}>{node.state || "unknown state"}</span>
        : <><span className="wb-muted break-words [overflow-wrap:anywhere]">waits for {node.mode || node.locktype || "lock"} on {lockTarget}</span>
          <span className="font-mono tabular-nums">{duration(node.waiting_seconds)}</span></>}
      {root && node.in_cycle && <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-red-700 dark:text-red-400">Deadlock cycle · {node.cycle_pids?.join(", ")}</span>}
    </div>
    {root && idle && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">holds locks while idle: usually an application that did not commit</p>}
    <div className="wb-muted mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs [overflow-wrap:anywhere]">
      <span>{node.usename || "unknown user"}@{node.application_name || "unnamed application"}</span>
      {root && <><span>{node.client_addr || "local socket"}</span><span>{node.datname || "unknown database"}</span>
        <span>transaction {duration(node.transaction_age_seconds)}</span></>}
    </div>
    {node.backend_type && node.backend_type !== "client backend" && <p className="wb-muted mt-1 text-xs">process: {node.backend_type}</p>}
    <Query query={node.query} root={root} />
    {!!node.also_blocked_by?.length && <p className="wb-muted mt-1 text-xs">also blocked by {node.also_blocked_by.map(pid => `pid ${pid}`).join(", ")}</p>}
    {node.expanded_elsewhere && <p className="wb-faint mt-1 text-xs">Subtree expanded elsewhere.</p>}
    {!!node.deeper_waiting && <p className="wb-muted mt-2 text-xs">{node.deeper_waiting} more sessions waiting further down this chain.</p>}
    {root && <div className="mt-3 flex flex-wrap items-center gap-2">
      {onFocusInGraph && <button type="button" className="wb-control" onClick={() => onFocusInGraph(node.pid)}>Focus in graph</button>}
      <button type="button" className="wb-control" title="OptiSchema does not run these." onClick={() => void copyCommand(node.pid, "cancel")}>Copy cancel</button>
      <button type="button" className="wb-control" title="OptiSchema does not run these." onClick={() => void copyCommand(node.pid, "terminate")}>Copy terminate</button>
      <span className="wb-faint text-xs">OptiSchema does not run these.</span>
    </div>}
    {children}
  </div>;
}

export default function LocksPage() {
  // Pausing here freezes only this page, not the rest of the app's live refresh.
  const [live, setLive] = useState(true);
  const {data, error, updatedAt, connected} = useLockTree(!live);
  const [now, setNow] = useState(Date.now());
  const [focusRequest, setFocusRequest] = useState<{ pid: number; seq: number } | null>(null);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, []);
  const focusInGraph = (pid: number) => {
    setFocusRequest(current => ({ pid, seq: (current?.seq ?? 0) + 1 }));
    document.getElementById("lock-graph")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="wb-title">Locks</h1><p className="wb-muted mt-1 text-sm">Which session blocks which. Read-only snapshot.</p></div>
      <div className="flex items-center gap-3">
        <span className="wb-faint text-xs" role="status">{updatedAt ? `updated ${Math.max(0, Math.floor((now - updatedAt) / 1000))}s ago` : "Awaiting snapshot"}</span>
        <button type="button" className="wb-control" onClick={() => setLive(!live)}>{live ? "Pause" : "Resume"}</button>
      </div>
    </header>
    <dl className="wb-surface grid grid-cols-3 divide-x divide-[var(--wb-border)]">
      {[["Blocked sessions", data?.summary.blocked_sessions], ["Root blockers", data?.summary.root_blockers],
        ["Longest wait", data ? duration(data.summary.longest_wait_seconds) : undefined]].map(([label, value]) => <div key={label} className="min-w-0 px-2 py-3 sm:px-4">
          <dt className="wb-eyebrow">{label}</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-2 font-mono text-lg font-medium tabular-nums">
            <span>{value ?? "—"}</span>
            {label === "Root blockers" && !!data?.summary.idle_in_transaction_roots && (
              <span className="wb-pill font-sans" data-tone="heat">{data.summary.idle_in_transaction_roots} idle in tx</span>
            )}
            {label === "Root blockers" && !!data?.cycles.length && (
              <span className="wb-pill font-sans" data-tone="negative">{data.cycles.length} deadlock</span>
            )}
          </dd>
        </div>)}
    </dl>
    {data?.reads_all_sessions === false && <p className="wb-muted text-xs" role="status">Sessions of other roles are hidden. Grant pg_read_all_stats (included in pg_monitor). {" "}
      <a className="wb-link underline" href="https://github.com/arnab2001/Optischema-Slim/blob/main/docs/connect-database.md#permissions" target="_blank" rel="noreferrer">Permissions guide</a></p>}
    {!connected || error || !data ? <p role="status" className="wb-surface wb-muted p-6 text-sm">{!connected ? "Connect a database to view its lock tree." : error || (live ? "Loading lock snapshot…" : "Resume to load a lock snapshot.")}</p>
      : data.summary.blocked_sessions === 0 ? <div className="wb-surface p-6 text-center"><h2 className="text-sm font-semibold">No sessions are blocked</h2>
        <p className="wb-muted mt-2 text-sm">When a session waits for a lock held by another, the chain appears here.</p></div>
      : <div className="min-w-0 space-y-3"><LockGraph graph={data.graph} focusRequest={focusRequest} />
        <h2 className="text-sm font-semibold">Details</h2>{data.roots.map(root => <article key={root.pid} aria-label={`Root blocker pid ${root.pid}`} className="wb-surface min-w-0 p-3 sm:p-4"><Session node={root} root onFocusInGraph={focusInGraph} /></article>)}
        {data.roots.length === 0 && <p className="wb-muted text-sm">Blocking sessions are unavailable in this snapshot.</p>}</div>}
  </div>;
}
