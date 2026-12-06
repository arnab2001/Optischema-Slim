import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { LockGraphData, LockGraphNode } from "@/hooks/useLockTree";
import { copyCommand } from "@/lib/lock-commands";
import { layoutLockNetwork, type Point } from "./lock-network-layout";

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

type View = { k: number; x: number; y: number };

function nodeTone(node: LockGraphNode) {
  if (node.in_cycle) return { stroke: "var(--wb-negative)", fill: "color-mix(in srgb, var(--wb-negative) 14%, var(--wb-surface))" };
  if (node.unknown) return { stroke: "var(--wb-muted)", fill: "var(--wb-surface)" };
  if (node.root && node.state === "idle in transaction") return { stroke: "var(--wb-heat)", fill: "var(--wb-heat-weak)" };
  if (node.root) return { stroke: "var(--wb-negative)", fill: "color-mix(in srgb, var(--wb-negative) 10%, var(--wb-surface))" };
  if (node.blocks) return { stroke: "var(--wb-text, currentColor)", fill: "var(--wb-surface)" };
  return { stroke: "var(--wb-border-strong)", fill: "var(--wb-surface)" };
}

function caption(node: LockGraphNode) {
  if (node.unknown) return node.pid === 0 ? "prepared transaction" : "hidden role";
  const who = node.application_name || node.usename || "unnamed";
  return who.length > 18 ? who.slice(0, 17) + "…" : who;
}

function detail(node: LockGraphNode) {
  if (node.unknown) return node.blocks ? `blocks ${node.blocked_total}` : "";
  if (node.root) return node.state === "idle in transaction" ? `idle in tx · blocks ${node.blocked_total}` : `blocks ${node.blocked_total}`;
  const waited = seconds(node.waiting_seconds);
  return node.blocks ? `waits ${waited} · blocks ${node.blocked_total}` : `waits ${waited}`;
}

export function LockGraph({ graph }: { graph: LockGraphData }) {
  const placed = useRef(new Map<number, Point>());
  const pinned = useRef(new Map<number, Point>());
  const svg = useRef<SVGSVGElement>(null);
  // Chains are packed to the panel's shape, so a wide screen gets a wide picture.
  const [aspect, setAspect] = useState(2);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setAspect(a => Math.abs(a - width / height) > 0.25 ? width / height : a);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => {
    const result = layoutLockNetwork(graph, placed.current, aspect);
    placed.current = result.positions;
    return result;
  }, [graph, aspect]);
  const [, redraw] = useState(0);
  const position = (pid: number) => pinned.current.get(pid) ?? layout.positions.get(pid)!;
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const touched = useRef(false);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [hoverPid, setHoverPid] = useState<number | null>(null);
  const id = useId().replace(/:/g, "");
  const selected = graph.nodes.find(node => node.pid === selectedPid);
  const focus = selectedPid ?? hoverPid;
  const byPid = useMemo(() => new Map(graph.nodes.map(n => [n.pid, n])), [graph]);

  const fit = () => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !layout.width) return;
    const k = Math.max(0.2, Math.min(1.4, box.width / layout.width, box.height / layout.height));
    setView({ k, x: (box.width - layout.width * k) / 2, y: (box.height - layout.height * k) / 2 });
  };
  // Fit on first draw and whenever the picture changes, until the user pans or zooms.
  useEffect(() => { if (!touched.current) fit(); }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (selectedPid !== null && !byPid.has(selectedPid)) setSelectedPid(null);
    for (const pid of [...pinned.current.keys()]) if (!byPid.has(pid)) pinned.current.delete(pid);
  }, [byPid, selectedPid]);
  useEffect(() => {
    const clear = (event: KeyboardEvent) => { if (event.key === "Escape") setSelectedPid(null); };
    window.addEventListener("keydown", clear);
    return () => window.removeEventListener("keydown", clear);
  }, []);
  // Pinch or Ctrl/Cmd+wheel zooms around the pointer. Registered natively: React's wheel listener is passive.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      // Plain scrolling keeps scrolling the page; trackpad pinch arrives as ctrl+wheel.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      touched.current = true;
      const box = el.getBoundingClientRect();
      const px = event.clientX - box.left, py = event.clientY - box.top;
      setView(v => {
        const k = Math.max(0.2, Math.min(3, v.k * Math.exp(-event.deltaY * 0.0015)));
        return { k, x: px - (px - v.x) * k / v.k, y: py - (py - v.y) * k / v.k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const drag = useRef<{ pid: number | null; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const onPointerDown = (event: ReactPointerEvent, pid: number | null) => {
    event.stopPropagation();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const origin = pid === null ? { x: view.x, y: view.y } : position(pid);
    drag.current = { pid, sx: event.clientX, sy: event.clientY, ox: origin.x, oy: origin.y, moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const mx = event.clientX - d.sx, my = event.clientY - d.sy;
    if (!d.moved && Math.hypot(mx, my) < 4) return;
    d.moved = true;
    touched.current = true;
    if (d.pid === null) setView(v => ({ ...v, x: d.ox + mx, y: d.oy + my }));
    else {
      pinned.current.set(d.pid, { x: d.ox + mx / view.k, y: d.oy + my / view.k });
      placed.current.set(d.pid, pinned.current.get(d.pid)!);
      redraw(t => t + 1);
    }
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    setSelectedPid(d.pid === null ? null : d.pid === selectedPid ? null : d.pid);
  };
  const zoomBy = (factor: number) => {
    touched.current = true;
    const box = svg.current?.getBoundingClientRect();
    const cx = (box?.width ?? 0) / 2, cy = (box?.height ?? 0) / 2;
    setView(v => {
      const k = Math.max(0.2, Math.min(3, v.k * factor));
      return { k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k };
    });
  };
  const incident = (from: number, to: number) => focus !== null && (from === focus || to === focus);
  const pairs = new Set(graph.edges.map(e => `${e.from}:${e.to}`));

  return <section className="wb-surface min-w-0 max-w-full overflow-hidden" aria-label="Lock wait graph">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--wb-border)] p-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">Blocking graph</h2>
        <p className="wb-faint mt-0.5 text-xs">Drag to pan, pinch or ⌘/Ctrl + scroll to zoom, drag a session to move it, click for details.</p>
      </div>
      <div className="flex items-center gap-1">
        <button className="wb-control" type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>−</button>
        <span className="wb-faint w-12 text-center font-mono text-xs">{Math.round(view.k * 100)}%</span>
        <button className="wb-control" type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>+</button>
        <button className="wb-control" type="button" onClick={() => { touched.current = false; pinned.current.clear(); placed.current = new Map(); redraw(t => t + 1); fit(); }}>Fit</button>
        {selected && <button className="wb-control" type="button" onClick={() => setSelectedPid(null)}>Clear</button>}
      </div>
    </header>
    <div className={`grid min-w-0 ${selected ? "lg:grid-cols-[minmax(0,1fr)_300px]" : "grid-cols-1"}`}>
      <svg ref={svg} role="img" aria-label={`Blocking graph: ${graph.nodes.length} sessions, ${graph.edges.length} waits`}
        className="block w-full touch-pan-y select-none" style={{ height: "min(560px, 65vh)", cursor: drag.current?.moved ? "grabbing" : "grab" }}
        onPointerDown={event => onPointerDown(event, null)} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }}>
        <defs>
          {["normal", "cycle", "focus"].map(tone => <marker key={tone} id={`${id}-${tone}`} viewBox="0 0 10 10" refX="9" refY="5"
            markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={tone === "cycle" ? "var(--wb-negative)" : tone === "focus" ? "var(--wb-accent-text)" : "var(--wb-muted)"} />
          </marker>)}
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {graph.edges.map(edge => {
            const a = position(edge.from), b = position(edge.to);
            const ra = layout.radius.get(edge.from)!, rb = layout.radius.get(edge.to)!;
            const vx = b.x - a.x, vy = b.y - a.y, d = Math.max(1, Math.hypot(vx, vy));
            const ux = vx / d, uy = vy / d;
            // Two sessions waiting on each other: bend both arrows so they do not overlap.
            const bend = pairs.has(`${edge.to}:${edge.from}`) ? 28 : 0;
            // Labels sit under each circle: an arrow leaving downwards or arriving from
            // below stops at the label block instead of running through the text.
            const LABEL = 32;
            const start = ra + (uy > 0.55 ? LABEL * uy : 0), end = rb + 3 + (uy < -0.55 ? LABEL * -uy : 0);
            const x1 = a.x + ux * start, y1 = a.y + uy * start, x2 = b.x - ux * end, y2 = b.y - uy * end;
            const mx = (x1 + x2) / 2 - uy * bend, my = (y1 + y2) / 2 + ux * bend;
            const hot = incident(edge.from, edge.to);
            const tone = edge.in_cycle ? "cycle" : hot ? "focus" : "normal";
            const color = tone === "cycle" ? "var(--wb-negative)" : tone === "focus" ? "var(--wb-accent-text)" : "var(--wb-muted)";
            const lock = `${edge.mode || edge.locktype || "lock"} · ${edge.target || "lock"}`;
            return <g key={`${edge.from}-${edge.to}`} opacity={focus !== null && !hot ? 0.18 : 1}>
              <title>{`pid ${edge.from} blocks pid ${edge.to}: ${lock}`}</title>
              <path d={bend ? `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}` : `M ${x1} ${y1} L ${x2} ${y2}`} fill="none"
                stroke={color} strokeWidth={hot ? 2.25 : 1.4} markerEnd={`url(#${id}-${tone})`} />
              {hot && view.k >= 0.6 && <text x={mx} y={my - 6} textAnchor="middle" className="font-mono" fontSize={10}
                fill="var(--wb-muted)" stroke="var(--wb-surface)" strokeWidth={4} paintOrder="stroke">{lock}</text>}
            </g>;
          })}
          {graph.nodes.map(node => {
            const p = position(node.pid), r = layout.radius.get(node.pid)!;
            const tone = nodeTone(node);
            const dim = focus !== null && focus !== node.pid
              && !graph.edges.some(e => (e.from === focus && e.to === node.pid) || (e.to === focus && e.from === node.pid));
            const active = selectedPid === node.pid;
            return <g key={node.pid} transform={`translate(${p.x} ${p.y})`} opacity={dim ? 0.3 : 1}
              role="button" tabIndex={0} aria-pressed={active} aria-label={`pid ${node.pid}, ${role(node)}, ${node.state || "unknown state"}`}
              className="cursor-pointer outline-none [&:focus-visible>circle]:stroke-[var(--wb-accent)]"
              onPointerDown={event => onPointerDown(event, node.pid)} onPointerEnter={() => setHoverPid(node.pid)} onPointerLeave={() => setHoverPid(null)}
              onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedPid(active ? null : node.pid); } }}>
              {active && <circle r={r + 5} fill="none" stroke="var(--wb-accent-text)" strokeWidth={2} />}
              <circle r={r} fill={tone.fill} stroke={tone.stroke} strokeWidth={node.root || node.in_cycle ? 2.25 : 1.5}
                strokeDasharray={node.unknown ? "4 3" : undefined} />
              <text textAnchor="middle" className="font-mono" fontSize={r >= 28 ? 11 : 10} fontWeight={600} fill="currentColor">
                {r >= 26 ? <><tspan x={0} dy={-2}>pid</tspan><tspan x={0} dy={12}>{node.pid}</tspan></> : <tspan x={0} dy={3.5}>{node.pid}</tspan>}
              </text>
              <text y={r + 14} textAnchor="middle" fontSize={11} fill="currentColor" stroke="var(--wb-surface)" strokeWidth={4} paintOrder="stroke">{caption(node)}</text>
              <text y={r + 27} textAnchor="middle" className="font-mono" fontSize={10} fill="var(--wb-muted)" stroke="var(--wb-surface)" strokeWidth={4} paintOrder="stroke">{detail(node)}</text>
            </g>;
          })}
        </g>
      </svg>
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
          <span className="inline-block h-3 w-3 rounded-full border" style={{ borderColor: String(color), borderStyle: dashed ? "dashed" : "solid",
            background: label === "idle in transaction" ? "var(--wb-heat-weak)" : undefined }} />{label}
        </li>)}
      </ul>
      <p>Arrows point from the blocking session to the session waiting on it.</p>
      {!!graph.implied_edges && <p>Queued waiters show one arrow to the session just ahead; {graph.implied_edges} indirect waits are not drawn.</p>}
      {graph.truncated > 0 && <p role="status">{graph.truncated} more waiting sessions are not drawn. Blocking counts include them; their details are not in this snapshot.</p>}
    </footer>
  </section>;
}
