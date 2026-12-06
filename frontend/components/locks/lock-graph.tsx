import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Crosshair, Maximize2, Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import type { LockGraphData, LockGraphNode } from "@/hooks/useLockTree";
import { copyCommand } from "@/lib/lock-commands";
import {
  connectedComponents,
  layoutLockNetwork,
  relatedChain,
  stepNetworkPhysics,
  type Point,
  type SimBody,
} from "./lock-network-layout";

function seconds(value: number | null) {
  return value == null ? "—" : `${Math.max(0, value).toFixed(1)}s`;
}

function lockTarget(node: LockGraphNode) {
  return node.relation || (node.transactionid ? `transaction ${node.transactionid}`
    : node.virtualxid ? `virtual transaction ${node.virtualxid}` : node.locktype || "lock");
}

function role(node: LockGraphNode) {
  if (node.unknown) return node.pid === 0 ? "prepared transaction" : "hidden blocker";
  if (node.in_cycle) return "deadlock cycle";
  if (node.root && node.state === "idle in transaction") return "idle in tx blocker";
  if (node.root) return "root blocker";
  return node.blocks ? "waiting blocker" : "waiting";
}

function roleTone(node: LockGraphNode): "negative" | "heat" | "accent" | undefined {
  if (node.in_cycle || (node.root && node.state !== "idle in transaction")) return "negative";
  if (node.root && node.state === "idle in transaction") return "heat";
  if (node.blocks) return "accent";
  return undefined;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function NodeDetails({
  node,
  directBlockers,
  directWaiters,
  onSelectPid,
  onClose,
}: {
  node: LockGraphNode;
  directBlockers: number[];
  directWaiters: number[];
  onSelectPid: (pid: number) => void;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const target = lockTarget(node);
  return (
    <aside
      className="wb-enter min-w-0 border-t border-[var(--wb-border)] bg-[var(--wb-surface)] p-3.5 lg:border-l lg:border-t-0"
      aria-label="Selected session details"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-sm font-semibold">pid {node.pid}</h3>
            <span className="wb-pill" data-tone={roleTone(node)}>{role(node)}</span>
          </div>
          <p className="wb-muted mt-0.5 truncate text-xs">
            {node.unknown ? "Not directly visible" : `${node.usename || "unknown user"}@${node.application_name || "unnamed"}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="wb-icon-control shrink-0"
          aria-label="Close session details"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {(directBlockers.length > 0 || directWaiters.length > 0) && (
        <div className="mt-3 space-y-2 border-y border-[var(--wb-border)] py-2.5 text-xs">
          {directBlockers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="wb-faint shrink-0">Blocked by</span>
              {directBlockers.map(pid => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onSelectPid(pid)}
                  className="wb-control min-h-6 px-2 py-0.5 font-mono text-[11px]"
                >
                  pid {pid}
                </button>
              ))}
            </div>
          )}
          {directWaiters.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="wb-faint shrink-0">Blocking</span>
              {directWaiters.slice(0, 6).map(pid => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onSelectPid(pid)}
                  className="wb-control min-h-6 px-2 py-0.5 font-mono text-[11px]"
                >
                  pid {pid}
                </button>
              ))}
              {directWaiters.length > 6 && (
                <span className="wb-faint font-mono text-[11px]">+{directWaiters.length - 6} more</span>
              )}
            </div>
          )}
        </div>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs [overflow-wrap:anywhere]">
        {[
          ["State", node.state || (node.unknown ? role(node) : "unknown")],
          ["Database", node.datname || "unknown"],
          ["Client", node.client_addr || (node.unknown ? "unknown" : "local socket")],
          ["Tx age", seconds(node.transaction_age_seconds)],
          ["Waiting time", seconds(node.waiting_seconds)],
          ["Blocked total", String(node.blocked_total)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="wb-faint">{label}</dt>
            <dd className="mt-0.5 font-mono tabular-nums">{value}</dd>
          </div>
        ))}
        <div className="col-span-2">
          <dt className="wb-faint">Waiting for</dt>
          <dd className="mt-0.5">{target ? `${node.mode || node.locktype || "lock"} · ${target}` : "—"}</dd>
        </div>
      </dl>

      <h4 className="wb-faint mt-3 text-xs">Query</h4>
      <pre className={`wb-muted mt-1 whitespace-pre-wrap break-words rounded-md border border-[var(--wb-border)] bg-[var(--wb-sunken)] p-2 font-mono text-xs [overflow-wrap:anywhere] ${expanded ? "" : "line-clamp-4"}`}>
        {node.query || "Query unavailable"}
      </pre>
      {node.query && (
        <button
          className="wb-link mt-1 text-xs"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? "Collapse query" : "Expand query"}
        </button>
      )}
      {!node.unknown && node.pid > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="wb-control" type="button" onClick={() => void copyCommand(node.pid, "cancel")}>Copy cancel</button>
          <button className="wb-control" type="button" onClick={() => void copyCommand(node.pid, "terminate")}>Copy terminate</button>
          <p className="wb-faint w-full text-xs">OptiSchema does not run these.</p>
        </div>
      )}
    </aside>
  );
}

type View = { k: number; x: number; y: number };
// Low enough that Fit can show a 400-session snapshot in a small panel.
const MIN_ZOOM = 0.05;

function nodeTone(node: LockGraphNode) {
  if (node.in_cycle) return { stroke: "var(--wb-negative)", fill: "color-mix(in srgb, var(--wb-negative) 16%, var(--wb-surface))" };
  if (node.unknown) return { stroke: "var(--wb-muted)", fill: "var(--wb-surface)" };
  if (node.root && node.state === "idle in transaction") return { stroke: "var(--wb-heat)", fill: "var(--wb-heat-weak)" };
  if (node.root) return { stroke: "var(--wb-negative)", fill: "color-mix(in srgb, var(--wb-negative) 12%, var(--wb-surface))" };
  if (node.blocks) return { stroke: "var(--wb-text, currentColor)", fill: "var(--wb-raised)" };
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

export function LockGraph({
  graph,
  focusRequest,
}: {
  graph: LockGraphData;
  focusRequest?: { pid: number; seq: number } | null;
}) {
  const placed = useRef(new Map<number, Point>());
  const pinned = useRef(new Map<number, Point>());
  const bodies = useRef(new Map<number, SimBody>());
  const physicsRaf = useRef<number | null>(null);
  const cameraRaf = useRef<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const [aspect, setAspect] = useState(2);
  const [viewport, setViewport] = useState("");
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      setAspect(a => Math.abs(a - width / height) > 0.25 ? width / height : a);
      setViewport(`${Math.round(width)}x${Math.round(height)}`);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [layoutVersion, setLayoutVersion] = useState(0);
  const layout = useMemo(() => {
    const result = layoutLockNetwork(graph, placed.current, aspect);
    placed.current = result.positions;
    return result;
    // layoutVersion: Reset clears placed positions and asks for a fresh layout.
  }, [graph, aspect, layoutVersion]);

  const chains = useMemo(() => connectedComponents(graph), [graph]);
  const [, redraw] = useState(0);

  const position = (pid: number) =>
    pinned.current.get(pid) ?? bodies.current.get(pid) ?? layout.positions.get(pid)!;

  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const viewRef = useRef<View>(view);
  viewRef.current = view;

  const touched = useRef(false);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [hoverPid, setHoverPid] = useState<number | null>(null);
  const [hoverEdge, setHoverEdge] = useState<string | null>(null);
  const [activeChainId, setActiveChainId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  const id = useId().replace(/:/g, "");
  const byPid = useMemo(() => new Map(graph.nodes.map(n => [n.pid, n])), [graph]);
  const selected = selectedPid !== null ? byPid.get(selectedPid) : undefined;
  const focus = hoverEdge ? null : (selectedPid ?? hoverPid);

  const focusChain = useMemo(
    () => (focus !== null && byPid.has(focus) ? relatedChain(graph, focus) : null),
    [graph, focus, byPid],
  );

  const searchQuery = search.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!searchQuery) return null;
    const matched = new Set<number>();
    for (const n of graph.nodes) {
      const hay = `${n.pid} ${n.application_name ?? ""} ${n.usename ?? ""} ${n.relation ?? ""} ${n.query ?? ""}`.toLowerCase();
      if (hay.includes(searchQuery)) matched.add(n.pid);
    }
    return matched;
  }, [graph.nodes, searchQuery]);

  const directNeighbors = useMemo(() => {
    const blockers = new Map<number, number[]>();
    const waiters = new Map<number, number[]>();
    for (const e of graph.edges) {
      (waiters.get(e.from) ?? waiters.set(e.from, []).get(e.from)!).push(e.to);
      (blockers.get(e.to) ?? blockers.set(e.to, []).get(e.to)!).push(e.from);
    }
    return { blockers, waiters };
  }, [graph.edges]);

  const drag = useRef<{ pid: number | null; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const dragPidRef = useRef<number | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const graphRef = useRef(graph);
  graphRef.current = graph;

  const stopPhysics = useCallback(() => {
    if (physicsRaf.current !== null) {
      cancelAnimationFrame(physicsRaf.current);
      physicsRaf.current = null;
    }
  }, []);

  const wakePhysics = useCallback(() => {
    if (prefersReducedMotion()) {
      for (const [pid, pos] of layoutRef.current.positions) {
        if (!pinned.current.has(pid)) {
          bodies.current.set(pid, { x: pos.x, y: pos.y, vx: 0, vy: 0 });
        }
      }
      redraw(t => t + 1);
      return;
    }
    if (physicsRaf.current !== null) return;
    const tick = () => {
      const l = layoutRef.current;
      const g = graphRef.current;
      const maxSpeed = stepNetworkPhysics(
        g,
        bodies.current,
        l.positions,
        pinned.current,
        l.radius,
        dragPidRef.current,
      );
      let maxDrift = 0;
      for (const [pid, target] of l.positions) {
        if (pid === dragPidRef.current || pinned.current.has(pid)) continue;
        const b = bodies.current.get(pid);
        if (b) maxDrift = Math.max(maxDrift, Math.hypot(target.x - b.x, target.y - b.y));
      }
      redraw(t => t + 1);
      if (dragPidRef.current !== null || maxSpeed > 0.08 || maxDrift > 0.5) {
        physicsRaf.current = requestAnimationFrame(tick);
      } else {
        physicsRaf.current = null;
      }
    };
    physicsRaf.current = requestAnimationFrame(tick);
  }, []);

  // Synchronize physics bodies with updated layout positions without snapping
  useEffect(() => {
    const firstBoot = bodies.current.size === 0;
    const keep = new Set(graph.nodes.map(n => n.pid));
    for (const pid of [...bodies.current.keys()]) {
      if (!keep.has(pid)) bodies.current.delete(pid);
    }
    for (const pid of [...pinned.current.keys()]) {
      if (!keep.has(pid)) pinned.current.delete(pid);
    }
    const reduced = prefersReducedMotion();
    for (const node of graph.nodes) {
      const target = layout.positions.get(node.pid)!;
      if (bodies.current.has(node.pid)) continue;
      if (reduced) {
        bodies.current.set(node.pid, { x: target.x, y: target.y, vx: 0, vy: 0 });
        continue;
      }
      if (firstBoot) {
        // Gentle settle-in offset on initial mount
        const angle = ((node.pid * 137.5) % 360) * (Math.PI / 180);
        bodies.current.set(node.pid, {
          x: target.x + Math.cos(angle) * 14,
          y: target.y + Math.sin(angle) * 14,
          vx: 0,
          vy: 0,
        });
      } else {
        // Newly-arriving session springs out smoothly from its connected neighbor
        const edge = graph.edges.find(e => e.to === node.pid && bodies.current.has(e.from))
          ?? graph.edges.find(e => e.from === node.pid && bodies.current.has(e.to));
        const anchor = edge && bodies.current.get(edge.to === node.pid ? edge.from : edge.to);
        if (anchor) {
          bodies.current.set(node.pid, { x: anchor.x, y: anchor.y, vx: 0, vy: 0 });
        } else {
          bodies.current.set(node.pid, { x: target.x, y: target.y - 18, vx: 0, vy: 0 });
        }
      }
    }
    wakePhysics();
  }, [graph, layout, wakePhysics]);

  useEffect(() => () => {
    stopPhysics();
    if (cameraRaf.current !== null) cancelAnimationFrame(cameraRaf.current);
  }, [stopPhysics]);

  const stopCamera = useCallback(() => {
    if (cameraRaf.current !== null) {
      cancelAnimationFrame(cameraRaf.current);
      cameraRaf.current = null;
    }
  }, []);

  const animateViewTo = useCallback((target: View, immediate = false) => {
    stopCamera();
    if (immediate || prefersReducedMotion()) {
      setView(target);
      return;
    }
    const start = { ...viewRef.current };
    const startTime = performance.now();
    const duration = 280;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      setView({
        k: start.k + (target.k - start.k) * ease,
        x: start.x + (target.x - start.x) * ease,
        y: start.y + (target.y - start.y) * ease,
      });
      if (t < 1) {
        cameraRaf.current = requestAnimationFrame(step);
      } else {
        cameraRaf.current = null;
      }
    };
    cameraRaf.current = requestAnimationFrame(step);
  }, [stopCamera]);

  const computeFitView = useCallback((pids?: Set<number>): View | null => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !layout.width || !box.width || !box.height) return null;
    const whole = !pids || pids.size === 0;
    const members = whole ? layout.positions.keys() : pids;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pid of members) {
      const p = pinned.current.get(pid) ?? bodies.current.get(pid) ?? layout.positions.get(pid);
      const r = layout.radius.get(pid) ?? 20;
      if (!p) continue;
      minX = Math.min(minX, p.x - r);
      maxX = Math.max(maxX, p.x + r);
      minY = Math.min(minY, p.y - r);
      maxY = Math.max(maxY, p.y + r + 34);
    }
    if (!Number.isFinite(minX)) return null;
    const pad = 52;
    const w = Math.max(120, maxX - minX + pad * 2);
    const h = Math.max(120, maxY - minY + pad * 2);
    const k = whole
      ? Math.max(MIN_ZOOM, Math.min(1.35, box.width / w, box.height / h))
      : Math.max(0.35, Math.min(1.45, box.width / w, box.height / h));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return { k, x: box.width / 2 - cx * k, y: box.height / 2 - cy * k };
  }, [layout]);

  const fit = useCallback((immediate = false) => {
    const target = computeFitView();
    if (target) animateViewTo(target, immediate);
  }, [computeFitView, animateViewTo]);

  const focusOnNode = useCallback((pid: number) => {
    const p = pinned.current.get(pid) ?? bodies.current.get(pid) ?? layout.positions.get(pid);
    const box = svg.current?.getBoundingClientRect();
    if (!p || !box) return;
    touched.current = true;
    const targetK = Math.max(viewRef.current.k, 1.05);
    animateViewTo({
      k: Math.min(1.5, targetK),
      x: box.width / 2 - p.x * Math.min(1.5, targetK),
      y: box.height / 2 - p.y * Math.min(1.5, targetK),
    });
  }, [animateViewTo, layout.positions]);

  const hasFittedOnce = useRef(false);
  useEffect(() => {
    if (!touched.current) {
      fit(!hasFittedOnce.current);
      hasFittedOnce.current = true;
    }
  }, [layout, fit, viewport]);

  useEffect(() => {
    if (selectedPid !== null && !byPid.has(selectedPid)) setSelectedPid(null);
  }, [byPid, selectedPid]);

  useEffect(() => {
    if (!focusRequest) return;
    if (!byPid.has(focusRequest.pid)) return;
    setSelectedPid(focusRequest.pid);
    const chain = chains.find(c => c.pids.has(focusRequest.pid));
    if (chain) {
      setActiveChainId(chain.id);
      const v = computeFitView(chain.pids);
      if (v) { touched.current = true; animateViewTo(v); return; }
    }
    focusOnNode(focusRequest.pid);
  }, [focusRequest, byPid, chains, computeFitView, animateViewTo, focusOnNode]);

  useEffect(() => {
    const clear = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedPid(null);
        setHoverEdge(null);
      }
    };
    window.addEventListener("keydown", clear);
    return () => window.removeEventListener("keydown", clear);
  }, []);

  // Pinch or Ctrl/Cmd+wheel zooms around the pointer. Registered natively: React's wheel listener is passive.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      stopCamera();
      touched.current = true;
      const box = el.getBoundingClientRect();
      const px = event.clientX - box.left, py = event.clientY - box.top;
      setView(v => {
        const k = Math.max(MIN_ZOOM, Math.min(3, v.k * Math.exp(-event.deltaY * 0.0015)));
        return { k, x: px - (px - v.x) * k / v.k, y: py - (py - v.y) * k / v.k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [stopCamera]);

  const onPointerDown = (event: ReactPointerEvent, pid: number | null) => {
    event.stopPropagation();
    stopCamera();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const origin = pid === null ? { x: view.x, y: view.y } : position(pid);
    drag.current = { pid, sx: event.clientX, sy: event.clientY, ox: origin.x, oy: origin.y, moved: false };
    if (pid !== null) {
      dragPidRef.current = pid;
      wakePhysics();
    }
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const mx = event.clientX - d.sx, my = event.clientY - d.sy;
    if (!d.moved && Math.hypot(mx, my) < 4) return;
    if (!d.moved) setIsDragging(true);
    d.moved = true;
    touched.current = true;
    if (d.pid === null) {
      setView(v => ({ ...v, x: d.ox + mx, y: d.oy + my }));
    } else {
      const next = { x: d.ox + mx / viewRef.current.k, y: d.oy + my / viewRef.current.k };
      pinned.current.set(d.pid, next);
      placed.current.set(d.pid, next);
      const body = bodies.current.get(d.pid);
      if (body) { body.x = next.x; body.y = next.y; body.vx = 0; body.vy = 0; }
      else bodies.current.set(d.pid, { x: next.x, y: next.y, vx: 0, vy: 0 });
      wakePhysics();
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    dragPidRef.current = null;
    setIsDragging(false);
    if (!d) return;
    if (d.moved) {
      wakePhysics();
      return;
    }
    const nextPid = d.pid === null ? null : d.pid === selectedPid ? null : d.pid;
    setSelectedPid(nextPid);
    if (nextPid === null) setActiveChainId(null);
  };

  const zoomBy = (factor: number) => {
    touched.current = true;
    const box = svg.current?.getBoundingClientRect();
    const cx = (box?.width ?? 0) / 2, cy = (box?.height ?? 0) / 2;
    const v = viewRef.current;
    const k = Math.max(MIN_ZOOM, Math.min(3, v.k * factor));
    animateViewTo({ k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k });
  };

  const resetLayout = () => {
    touched.current = false;
    pinned.current.clear();
    placed.current = new Map();
    bodies.current.clear();
    setActiveChainId(null);
    setLayoutVersion(v => v + 1); // the layout effect refits once the new layout exists
    wakePhysics();
  };

  const selectChain = (chainId: number | null) => {
    setActiveChainId(chainId);
    if (chainId === null) {
      touched.current = false;
      setSelectedPid(null);
      fit(false);
      return;
    }
    const chain = chains.find(c => c.id === chainId);
    if (!chain) return;
    touched.current = true;
    const leadPid = chain.rootPids[0] ?? [...chain.pids][0];
    if (leadPid !== undefined) setSelectedPid(leadPid);
    const v = computeFitView(chain.pids);
    if (v) animateViewTo(v);
  };

  const pairs = useMemo(() => new Set(graph.edges.map(e => `${e.from}:${e.to}`)), [graph.edges]);
  const activeChain = activeChainId !== null ? chains.find(c => c.id === activeChainId) : undefined;
  const edgeLabels: Array<{ key: string; mx: number; my: number; lock: string }> = [];

  return (
    <section id="lock-graph" className="wb-surface min-w-0 max-w-full overflow-hidden" aria-label="Lock wait graph">
      <header className="space-y-2.5 border-b border-[var(--wb-border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">Blocking graph</h2>
              <span className="wb-pill">
                {chains.length} {chains.length === 1 ? "chain" : "chains"} · {graph.nodes.length} sessions
              </span>
              {chains.some(c => c.inCycle) && (
                <span className="wb-pill" data-tone="negative">Deadlock detected</span>
              )}
            </div>
            <p className="wb-faint mt-0.5 text-xs">
              Drag a session to flex its chain, drag canvas to pan, double-click to fit, click for details.
            </p>
          </div>
          {graph.nodes.length > 2 && (
            <div className="relative flex items-center">
              <Search className="wb-faint pointer-events-none absolute left-2.5 size-3.5" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && searchMatches && searchMatches.size > 0) {
                    const first = [...searchMatches][0];
                    setSelectedPid(first);
                    focusOnNode(first);
                  }
                }}
                placeholder="Find pid, app, table…"
                aria-label="Find session in blocking graph"
                className="wb-control wb-search w-48 text-xs sm:w-56"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear session search"
                  className="wb-faint hover:text-[var(--wb-text)] absolute right-2"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {chains.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Jump to blocking chain">
            <button
              type="button"
              onClick={() => selectChain(null)}
              aria-pressed={activeChainId === null}
              className="wb-control min-h-7 px-2.5 py-1 text-xs"
            >
              All chains
            </button>
            {chains.map(chain => {
              const selectedChain = activeChainId === chain.id;
              return (
                <button
                  key={chain.id}
                  type="button"
                  onClick={() => selectChain(selectedChain ? null : chain.id)}
                  aria-pressed={selectedChain}
                  className="wb-control min-h-7 px-2.5 py-1 text-xs"
                >
                  <span
                    className={`wb-dot ${chain.inCycle ? "text-[var(--wb-negative)]" : "text-[var(--wb-heat)]"}`}
                    aria-hidden="true"
                  />
                  <span>{chain.label}</span>
                  <span className="wb-faint font-mono">{chain.pids.size}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      <div className={`grid min-w-0 ${selected ? "lg:grid-cols-[minmax(0,1fr)_320px]" : "grid-cols-1"}`}>
        <div className="relative min-w-0 bg-[var(--wb-sunken)]">
          <svg
            ref={svg}
            role="img"
            aria-label={`Blocking graph: ${graph.nodes.length} sessions, ${graph.edges.length} waits`}
            className="block w-full touch-pan-y select-none"
            style={{ height: "clamp(340px, 54vh, 520px)", cursor: isDragging ? "grabbing" : "grab" }}
            onPointerDown={event => onPointerDown(event, null)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { drag.current = null; dragPidRef.current = null; setIsDragging(false); }}
            onDoubleClick={() => { touched.current = false; setActiveChainId(null); fit(false); }}
          >
            <defs>
              <pattern id={`${id}-grid`} width="28" height="28" patternUnits="userSpaceOnUse">
                <circle cx="1.5" cy="1.5" r="1" fill="var(--wb-border-strong)" opacity="0.45" />
              </pattern>
              {["normal", "cycle", "focus"].map(tone => (
                <marker
                  key={tone}
                  id={`${id}-${tone}`}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  markerUnits="userSpaceOnUse"
                  orient="auto"
                >
                  <path
                    d="M 0 1 L 9 5 L 0 9 z"
                    fill={tone === "cycle" ? "var(--wb-negative)" : tone === "focus" ? "var(--wb-accent-text)" : "var(--wb-muted)"}
                  />
                </marker>
              ))}
            </defs>

            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              <rect
                x={-4000}
                y={-4000}
                width={8000}
                height={8000}
                fill={`url(#${id}-grid)`}
                pointerEvents="none"
              />

              {graph.edges.map(edge => {
                const a = position(edge.from), b = position(edge.to);
                const ra = layout.radius.get(edge.from)!, rb = layout.radius.get(edge.to)!;
                const vx = b.x - a.x, vy = b.y - a.y, d = Math.max(1, Math.hypot(vx, vy));
                const ux = vx / d, uy = vy / d;
                const bidirectional = pairs.has(`${edge.to}:${edge.from}`);
                const bend = bidirectional
                  ? 30
                  : Math.min(18, Math.max(8, d * 0.08)) * ((edge.from + edge.to) % 2 === 0 ? 1 : -1);
                const cx = (a.x + b.x) / 2 - uy * bend;
                const cy = (a.y + b.y) / 2 + ux * bend;

                // Tangents at endpoints keep arrows entering/exiting the circles cleanly
                const sdx = cx - a.x, sdy = cy - a.y, sd = Math.max(1, Math.hypot(sdx, sdy));
                const edx = b.x - cx, edy = b.y - cy, ed = Math.max(1, Math.hypot(edx, edy));
                const x1 = a.x + (sdx / sd) * (ra + 2);
                const y1 = a.y + (sdy / sd) * (ra + 2);
                const x2 = b.x - (edx / ed) * (rb + 5);
                const y2 = b.y - (edy / ed) * (rb + 5);
                const mx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
                const my = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
                const pathD = `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;

                const edgeKey = `${edge.from}:${edge.to}`;
                const inHoverEdge = hoverEdge === edgeKey;
                const inFocusChain = focusChain?.edges.has(edgeKey) ?? false;
                const inSearch = !searchMatches || (searchMatches.has(edge.from) || searchMatches.has(edge.to));
                const inActiveChain = !activeChain || (activeChain.pids.has(edge.from) && activeChain.pids.has(edge.to));

                const hot = inHoverEdge || inFocusChain;
                const hasFocus = hoverEdge !== null || focusChain !== null || searchMatches !== null || activeChain !== undefined;
                const dimmed = hasFocus && !hot && (!inSearch || !inActiveChain || hoverEdge !== null || focusChain !== null);

                const tone = edge.in_cycle ? "cycle" : hot ? "focus" : "normal";
                const color = tone === "cycle"
                  ? "var(--wb-negative)"
                  : tone === "focus"
                    ? "var(--wb-accent-text)"
                    : "var(--wb-muted)";
                const lock = `${edge.mode || edge.locktype || "lock"} · ${edge.target || "lock"}`;
                const incidentCount = selectedPid === null
                  ? 0
                  : (directNeighbors.blockers.get(selectedPid)?.length ?? 0) + (directNeighbors.waiters.get(selectedPid)?.length ?? 0);
                const showLabel = view.k >= 0.55 && (
                  inHoverEdge || (selectedPid !== null && (edge.from === selectedPid || edge.to === selectedPid) && incidentCount <= 2 && d > ra + rb + 90)
                );
                if (showLabel) {
                  edgeLabels.push({ key: edgeKey, mx, my, lock });
                }

                return (
                  <g
                    key={edgeKey}
                    className="wb-lock-edge"
                    opacity={dimmed ? 0.16 : 1}
                    onPointerEnter={() => setHoverEdge(edgeKey)}
                    onPointerLeave={() => setHoverEdge(cur => cur === edgeKey ? null : cur)}
                  >
                    <title>{`pid ${edge.from} blocks pid ${edge.to}: ${lock}`}</title>
                    <path d={pathD} fill="none" stroke="transparent" strokeWidth={16} className="cursor-pointer" />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={color}
                      strokeOpacity={hot || edge.in_cycle ? 0.9 : 0.55}
                      strokeWidth={hot ? 2.2 : 1.4}
                      markerEnd={`url(#${id}-${tone})`}
                      pointerEvents="none"
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={edge.in_cycle ? "var(--wb-negative)" : hot ? "var(--wb-accent-text)" : "var(--wb-text)"}
                      strokeOpacity={hot || edge.in_cycle ? 0.75 : 0.28}
                      strokeWidth={hot ? 2 : 1.4}
                      strokeLinecap="round"
                      className={edge.in_cycle || hot ? "wb-lock-flow-fast" : "wb-lock-flow"}
                      pointerEvents="none"
                    />
                  </g>
                );
              })}

              {graph.nodes.map(node => {
                const p = position(node.pid), r = layout.radius.get(node.pid)!;
                const tone = nodeTone(node);
                const active = selectedPid === node.pid;
                const hovered = hoverPid === node.pid;
                const pinnedNode = pinned.current.has(node.pid);

                const inEdgeHover = hoverEdge !== null && (
                  hoverEdge.startsWith(`${node.pid}:`) || hoverEdge.endsWith(`:${node.pid}`)
                );
                const inFocus = focusChain?.nodes.has(node.pid) ?? false;
                const inSearch = searchMatches?.has(node.pid) ?? false;
                const inChain = activeChain?.pids.has(node.pid) ?? true;

                const hasFilter = hoverEdge !== null || focusChain !== null || searchMatches !== null || activeChain !== undefined;
                const highlighted = inEdgeHover || inFocus || inSearch || (!hoverEdge && !focusChain && !searchMatches && inChain && activeChain !== undefined);
                const dim = hasFilter && !highlighted;

                return (
                  <g
                    key={node.pid}
                    transform={`translate(${p.x} ${p.y})`}
                    opacity={dim ? 0.25 : 1}
                    role="button"
                    tabIndex={0}
                    aria-pressed={active}
                    aria-label={`pid ${node.pid}, ${role(node)}, ${node.state || "unknown state"}`}
                    className="wb-lock-node cursor-pointer outline-none [&:focus-visible>circle]:stroke-[var(--wb-accent)]"
                    onPointerDown={event => onPointerDown(event, node.pid)}
                    onPointerEnter={() => setHoverPid(node.pid)}
                    onPointerLeave={() => setHoverPid(cur => cur === node.pid ? null : cur)}
                    onDoubleClick={event => {
                      event.stopPropagation();
                      setSelectedPid(node.pid);
                      focusOnNode(node.pid);
                    }}
                    onKeyDown={event => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedPid(active ? null : node.pid);
                      }
                    }}
                  >
                    {(node.root || node.in_cycle) && !dim && (
                      <circle
                        r={r}
                        fill="none"
                        stroke={node.state === "idle in transaction" && !node.in_cycle ? "var(--wb-heat)" : "var(--wb-negative)"}
                        strokeWidth={1.5}
                        className="wb-lock-pulse"
                        pointerEvents="none"
                      />
                    )}
                    {(active || hovered || inSearch) && (
                      <circle
                        r={r + (active ? 6 : 4)}
                        fill="none"
                        stroke={active || inSearch ? "var(--wb-accent-text)" : tone.stroke}
                        strokeOpacity={active ? 0.95 : 0.55}
                        strokeWidth={active ? 2 : 1.5}
                        pointerEvents="none"
                      />
                    )}
                    <circle
                      r={r}
                      fill={tone.fill}
                      stroke={tone.stroke}
                      strokeWidth={node.root || node.in_cycle ? 2.25 : 1.5}
                      strokeDasharray={node.unknown ? "4 3" : undefined}
                      className="wb-lock-node-ring"
                    />
                    {pinnedNode && (
                      <circle
                        cx={r * 0.72}
                        cy={-r * 0.72}
                        r={3}
                        fill="var(--wb-accent)"
                        stroke="var(--wb-surface)"
                        strokeWidth={1.5}
                        pointerEvents="none"
                      />
                    )}
                    <text textAnchor="middle" className="font-mono" fontSize={r >= 28 ? 11 : 10} fontWeight={600} fill="currentColor" pointerEvents="none">
                      {r >= 26 ? <><tspan x={0} dy={-2}>pid</tspan><tspan x={0} dy={12}>{node.pid}</tspan></> : <tspan x={0} dy={3.5}>{node.pid}</tspan>}
                    </text>
                    <text y={r + 14} textAnchor="middle" fontSize={11} fill="currentColor" stroke="var(--wb-sunken)" strokeWidth={4} paintOrder="stroke" pointerEvents="none">
                      {caption(node)}
                    </text>
                    <text y={r + 27} textAnchor="middle" className="font-mono" fontSize={10} fill="var(--wb-muted)" stroke="var(--wb-sunken)" strokeWidth={4} paintOrder="stroke" pointerEvents="none">
                      {detail(node)}
                    </text>
                  </g>
                );
              })}
              {edgeLabels.map(({ key, mx, my, lock }) => (
                <g key={`label-${key}`} transform={`translate(${mx} ${my - 10})`} pointerEvents="none">
                  <rect
                    x={-(lock.length * 3.1 + 8)}
                    y={-10}
                    width={lock.length * 6.2 + 16}
                    height={18}
                    rx={5}
                    fill="var(--wb-surface)"
                    fillOpacity={0.95}
                    stroke="var(--wb-border-strong)"
                    strokeWidth={1}
                  />
                  <text
                    y={2.5}
                    textAnchor="middle"
                    className="font-mono"
                    fontSize={10}
                    fill="var(--wb-text)"
                  >
                    {lock}
                  </text>
                </g>
              ))}
            </g>
          </svg>

          <div className="pointer-events-none absolute bottom-3 right-3 flex items-end justify-end">
            <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]/92 p-1 shadow-[var(--wb-shadow-pop)] backdrop-blur-sm">
              <button className="wb-icon-control border-0" type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
                <Minus className="size-3.5" aria-hidden="true" />
              </button>
              <span className="wb-muted w-11 text-center font-mono text-xs tabular-nums">{Math.round(view.k * 100)}%</span>
              <button className="wb-icon-control border-0" type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.25)}>
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
              <span className="mx-0.5 h-4 w-px bg-[var(--wb-border)]" aria-hidden="true" />
              <button className="wb-control min-h-7 border-0 px-2 text-xs" type="button" title="Fit graph to view" onClick={() => { touched.current = false; setActiveChainId(null); fit(false); }}>
                <Maximize2 className="size-3.5" aria-hidden="true" /> Fit
              </button>
              <button className="wb-control min-h-7 border-0 px-2 text-xs" type="button" title="Release dragged nodes and reset layout" onClick={resetLayout}>
                <RotateCcw className="size-3.5" aria-hidden="true" /> Reset
              </button>
              {selected && (
                <button className="wb-control min-h-7 border-0 px-2 text-xs" type="button" title="Center on selected session" onClick={() => focusOnNode(selected.pid)}>
                  <Crosshair className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {selected && (
          <NodeDetails
            key={selected.pid}
            node={selected}
            directBlockers={directNeighbors.blockers.get(selected.pid) ?? []}
            directWaiters={directNeighbors.waiters.get(selected.pid) ?? []}
            onSelectPid={pid => { setSelectedPid(pid); focusOnNode(pid); }}
            onClose={() => setSelectedPid(null)}
          />
        )}
      </div>

      <footer className="wb-muted space-y-2 border-t border-[var(--wb-border)] p-3 text-xs">
        <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Graph legend">
          {[
            ["root blocker", "var(--wb-negative)", false],
            ["idle in transaction", "var(--wb-heat)", false],
            ["waiting", "var(--wb-border-strong)", false],
            ["deadlock cycle", "var(--wb-negative)", false],
            ["hidden blocker", "var(--wb-muted)", true],
          ].map(([label, color, dashed]) => (
            <li key={String(label)} className="flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-3 rounded-full border"
                style={{
                  borderColor: String(color),
                  borderStyle: dashed ? "dashed" : "solid",
                  background: label === "idle in transaction" ? "var(--wb-heat-weak)" : undefined,
                }}
              />
              {label}
            </li>
          ))}
        </ul>
        <p>Animated arrows flow from the blocking session to the session waiting on it. Hover an arrow for its lock mode, double-click a session to center, or use ⌘/Ctrl + scroll to zoom.</p>
        {!!graph.implied_edges && (
          <p>Queued waiters show one arrow to the session just ahead; {graph.implied_edges} indirect waits are not drawn.</p>
        )}
        {graph.truncated > 0 && (
          <p role="status">{graph.truncated} more waiting sessions are not drawn. Blocking counts include them; their details are not in this snapshot.</p>
        )}
      </footer>
    </section>
  );
}
