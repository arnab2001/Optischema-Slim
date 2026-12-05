import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { LockGraphData, LockGraphNode } from "@/hooks/useLockTree";
import { copyCommand } from "@/lib/lock-commands";
import { layoutLockGraph, NODE_HEIGHT, NODE_WIDTH } from "./lock-graph-layout";

const RETURN_DROP = 40;

function seconds(value: number | null) {
  return value == null ? "—" : `${Math.max(0, value).toFixed(1)}s`;
}

function lockTarget(node: LockGraphNode) {
  return node.relation || (node.transactionid ? `transaction ${node.transactionid}`
    : node.virtualxid ? `virtual transaction ${node.virtualxid}` : node.locktype || "lock");
}

function role(node: LockGraphNode) {
  if (node.unknown) return node.pid === 0 ? "prepared transaction" : "hidden blocker";
  if (node.root) return "root blocker";
  return node.blocks ? "waiting blocker" : "waiting";
}

function NodeDetails({ node }: { node: LockGraphNode }) {
  const [expanded, setExpanded] = useState(false);
  const target = node.relation || (node.transactionid ? `transaction ${node.transactionid}`
    : node.virtualxid ? `virtual transaction ${node.virtualxid}` : node.locktype);
  return <aside className="min-w-0 border-t border-[var(--wb-border)] p-3 lg:border-l lg:border-t-0" aria-label="Selected session details">
    <h3 className="font-mono text-sm font-semibold">pid {node.pid}</h3>
    <dl className="mt-3 space-y-2 text-xs [overflow-wrap:anywhere]">
      {[
        ["State", node.state || (node.unknown ? role(node) : "unknown")],
        ["Session", `${node.usename || "unknown user"}@${node.application_name || "unnamed application"}`],
        ["Client", node.client_addr || (node.unknown ? "unknown" : "local socket")],
        ["Database", node.datname || "unknown"],
        ["Transaction age", seconds(node.transaction_age_seconds)],
        ["Waiting time", seconds(node.waiting_seconds)],
        ["Waiting for", target ? `${node.mode || node.locktype || "lock"} · ${target}` : "—"],
      ].map(([label, value]) => <div key={label}><dt className="wb-faint">{label}</dt><dd className="mt-0.5">{value}</dd></div>)}
    </dl>
    <h4 className="wb-faint mt-3 text-xs">Query</h4>
    <pre className={`wb-muted mt-1 whitespace-pre-wrap break-words font-mono text-xs [overflow-wrap:anywhere] ${expanded ? "" : "line-clamp-4"}`}>{node.query || "Query unavailable"}</pre>
    {node.query && <button className="wb-faint mt-1 text-xs underline" type="button" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? "Collapse query" : "Expand query"}</button>}
    {!node.unknown && node.pid > 0 && <div className="mt-4 flex flex-wrap gap-2">
      <button className="wb-control" type="button" onClick={() => void copyCommand(node.pid, "cancel")}>Copy cancel</button>
      <button className="wb-control" type="button" onClick={() => void copyCommand(node.pid, "terminate")}>Copy terminate</button>
      <p className="wb-faint w-full text-xs">OptiSchema does not run these.</p>
    </div>}
  </aside>;
}

export function LockGraph({ graph }: { graph: LockGraphData }) {
  const layout = useMemo(() => {
    const base = layoutLockGraph(graph);
    const hasBack = graph.edges.some(e => (base.positions.get(e.to)?.x ?? 0) < (base.positions.get(e.from)?.x ?? 0));
    const hasSameColumn = graph.edges.some(e => base.positions.get(e.to)?.x === base.positions.get(e.from)?.x);
    return {...base, height: base.height + (hasBack ? RETURN_DROP : 0), width: base.width + (hasSameColumn ? RETURN_DROP : 0)};
  }, [graph]);
  const [zoom, setZoom] = useState(1);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, "");
  const selected = graph.nodes.find(node => node.pid === selectedPid);
  useEffect(() => {
    if (selectedPid !== null && !graph.nodes.some(node => node.pid === selectedPid)) setSelectedPid(null);
  }, [graph, selectedPid]);
  useEffect(() => {
    const clear = (event: KeyboardEvent) => { if (event.key === "Escape") setSelectedPid(null); };
    window.addEventListener("keydown", clear);
    return () => window.removeEventListener("keydown", clear);
  }, []);
  const fit = () => {
    if (!viewport.current) return;
    // The viewport's height follows the scaled canvas, so fit to its maximum instead.
    const available = Math.min(640, window.innerHeight * 0.7) - 2;
    setZoom(Math.max(0.1, Math.min(1, (viewport.current.clientWidth - 2) / layout.width, available / layout.height)));
    viewport.current.scrollTo(0, 0);
  };
  return <section className="wb-surface min-w-0 max-w-full overflow-hidden" aria-label="Lock wait graph">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--wb-border)] p-3">
      <h2 className="text-sm font-semibold">Blocking graph</h2>
      <div className="flex items-center gap-1">
        <button className="wb-control" type="button" aria-label="Zoom out" disabled={zoom <= 0.1} onClick={() => setZoom(value => Math.max(0.1, value / 1.25))}>−</button>
        <span className="wb-faint w-12 text-center font-mono text-xs">{Math.round(zoom * 100)}%</span>
        <button className="wb-control" type="button" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(value => Math.min(2, value * 1.25))}>+</button>
        <button className="wb-control" type="button" onClick={fit}>Fit</button>
        {selected && <button className="wb-control" type="button" onClick={() => setSelectedPid(null)}>Clear</button>}
      </div>
    </header>
    <div className={`grid min-w-0 ${selected ? "lg:grid-cols-[minmax(0,1fr)_280px]" : "grid-cols-1"}`}>
      <div ref={viewport} className="min-w-0 max-w-full overflow-auto" style={{ maxHeight: "min(640px, 70vh)" }}
        tabIndex={0} role="region" aria-label="Scrollable blocking graph">
        {/* The clipped wrapper gives the scaled canvas its actual scroll footprint. */}
        <div style={{ width: layout.width * zoom, height: layout.height * zoom, overflow: "hidden" }}>
          <div className="relative" style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})`, transformOrigin: "top left" }}>
            <svg className="pointer-events-none absolute inset-0" width={layout.width} height={layout.height} aria-hidden="true">
              <defs>
                {["normal", "cycle", "selected"].map(tone => <marker key={tone} id={`${id}-${tone}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={tone === "cycle" ? "var(--wb-negative)" : tone === "selected" ? "var(--wb-accent-text)" : "var(--wb-muted)"} />
                </marker>)}
              </defs>
              {graph.edges.map(edge => {
                const from = layout.positions.get(edge.from)!;
                const to = layout.positions.get(edge.to)!;
                const x1 = from.x + NODE_WIDTH, y1 = from.y + NODE_HEIGHT / 2;
                const x2 = to.x, y2 = to.y + NODE_HEIGHT / 2;
                const bend = Math.max(48, Math.abs(x2 - x1) / 2);
                // A cycle's return edge runs right to left: loop it under both cards so it
                // stays inside the canvas.
                const back = x2 < x1;
                const bx1 = from.x + NODE_WIDTH / 2, by1 = from.y + NODE_HEIGHT;
                const bx2 = to.x + NODE_WIDTH / 2, by2 = to.y + NODE_HEIGHT;
                const sameColumn = to.x === from.x;
                const d = sameColumn
                  ? `M ${x1} ${y1} C ${x1 + RETURN_DROP} ${y1}, ${x1 + RETURN_DROP} ${y2}, ${x1 + 2} ${y2}`
                  : back
                  ? `M ${bx1} ${by1} C ${bx1} ${Math.max(by1, by2) + RETURN_DROP}, ${bx2} ${Math.max(by1, by2) + RETURN_DROP}, ${bx2} ${by2 + 2}`
                  : `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
                const incident = selected && (edge.from === selected.pid || edge.to === selected.pid);
                const tone = edge.in_cycle ? "cycle" : incident ? "selected" : "normal";
                return <g key={`${edge.from}-${edge.to}`} opacity={selected && !incident ? 0.15 : 1}>
                  <title>{`pid ${edge.from} blocks pid ${edge.to}: ${edge.mode || edge.locktype || "lock"} on ${edge.target || "lock"}`}</title>
                  <path d={d}
                    fill="none" stroke={tone === "cycle" ? "var(--wb-negative)" : tone === "selected" ? "var(--wb-accent-text)" : "var(--wb-muted)"}
                    strokeWidth={incident ? 2.5 : 1.25} markerEnd={`url(#${id}-${tone})`} />

                </g>;
              })}
            </svg>
            {graph.nodes.map(node => {
              const position = layout.positions.get(node.pid)!;
              const idleRoot = node.root && node.state === "idle in transaction";
              return <button key={node.pid} type="button" aria-label={`pid ${node.pid}, ${role(node)}, ${node.state || "unknown state"}`}
                aria-pressed={selected?.pid === node.pid} onClick={() => setSelectedPid(node.pid)}
                className="absolute flex flex-col justify-center rounded-md border bg-[var(--wb-surface)] px-2 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--wb-accent)]"
                style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: NODE_HEIGHT,
                  borderStyle: node.unknown ? "dashed" : "solid",
                  borderColor: node.in_cycle ? "var(--wb-negative)" : selected?.pid === node.pid ? "var(--wb-accent-text)" : "var(--wb-border-strong)",
                  boxShadow: selected?.pid === node.pid ? "0 0 0 2px var(--wb-accent-text)" : undefined }}>
                <span className="flex min-w-0 items-center justify-between gap-1">
                  <span className="shrink-0 font-mono font-bold">pid {node.pid}</span>
                  <span className="min-w-0 truncate rounded border px-1 py-0.5 text-[10px]"
                    style={{ color: idleRoot ? "var(--wb-heat)" : node.root ? "var(--wb-negative)" : "var(--wb-muted)",
                      borderColor: node.root && !idleRoot ? "var(--wb-negative)" : "var(--wb-border)",
                      background: idleRoot ? "var(--wb-heat-weak)" : undefined }}>
                    {node.unknown ? (node.pid === 0 ? "prepared transaction" : "hidden role")
                      : idleRoot ? "idle in transaction" : node.root ? "root blocker" : `waiting ${seconds(node.waiting_seconds)}`}
                  </span>
                </span>
                <span className="wb-muted mt-1 flex min-w-0 gap-2">
                  <span className="min-w-0 flex-1 truncate">{node.unknown ? (node.pid === 0 ? "prepared transaction" : "hidden role")
                    : `${node.usename || "unknown"}@${node.application_name || "unnamed"}`}</span>
                  {node.root && <span className="shrink-0 font-mono">blocks {node.blocked_total}</span>}
                </span>
                {!node.root && !node.unknown && <span className="wb-faint mt-0.5 block truncate font-mono text-[10px]">
                  {node.mode || node.locktype || "lock"} · {lockTarget(node)}</span>}
              </button>;
            })}
          </div>
        </div>
      </div>
      {selected && <NodeDetails key={selected.pid} node={selected} />}
    </div>
    <footer className="wb-muted space-y-2 border-t border-[var(--wb-border)] p-3 text-xs">
      <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Graph legend">
        {[
          ["root blocker", "var(--wb-negative)", false],
          ["idle in transaction", "var(--wb-heat)", false],
          ["waiting", "var(--wb-border-strong)", false],
          ["deadlock cycle", "var(--wb-negative)", false],
          ["hidden blocker", "var(--wb-muted)", true],
        ].map(([label, color, dashed]) => <li key={String(label)} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm border" style={{ borderColor: String(color), borderStyle: dashed ? "dashed" : "solid",
            background: label === "idle in transaction" ? "var(--wb-heat-weak)" : undefined }} />{label}
        </li>)}
      </ul>
      <p>Arrows point from the blocking session to the session waiting on it.</p>
      {!!graph.implied_edges && <p>Queued waiters show one arrow to the session just ahead; {graph.implied_edges} indirect waits are not drawn.</p>}
      {graph.truncated > 0 && <p role="status">{graph.truncated} more waiting sessions are not drawn. Blocking counts include them; their details are not in this snapshot.</p>}
    </footer>
  </section>;
}
