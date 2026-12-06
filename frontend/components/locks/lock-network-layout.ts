import type { LockGraphData, LockGraphNode } from "@/hooks/useLockTree";
import { layoutLockGraph } from "./lock-graph-layout";

export type Point = { x: number; y: number };
export type NetworkLayout = { positions: Map<number, Point>; radius: Map<number, number>; width: number; height: number };

const PADDING = 56; // room for the labels drawn under each circle

/** Blockers are drawn larger the more sessions wait on them; leaves are smallest. */
export function nodeRadius(node: LockGraphNode) {
  if (node.blocks > 0 || node.root) return Math.min(44, 24 + 5 * Math.sqrt(node.blocked_total));
  return 18;
}

/**
 * The layered layout is a good start for chains, but a wide fan (one blocker, hundreds of
 * waiters) puts every waiter in one column tens of thousands of units tall, further than
 * the bounded simulation can pull back. When the layered start is much larger than the
 * sessions need, start from a sunflower spiral instead, in breadth-first order from the
 * roots, so blockers sit in the middle and their waiters around them.
 */
function compactSeed(graph: LockGraphData, layered: Map<number, Point>): Map<number, Point> {
  const n = graph.nodes.length;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of layered.values()) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const side = 110 * Math.sqrt(n) + 400; // generous room for n sessions with labels
  if (!n || (maxX - minX <= 2 * side && maxY - minY <= 2 * side)) return layered;
  const incoming = new Set(graph.edges.map(e => e.to));
  const out = new Map<number, number[]>();
  for (const e of graph.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e.to);
  const pids = graph.nodes.map(node => node.pid);
  const order: number[] = [];
  const seen = new Set<number>();
  const starts = [...pids.filter(pid => !incoming.has(pid)).sort((a, b) => a - b), ...[...pids].sort((a, b) => a - b)];
  for (const start of starts) {
    if (seen.has(start)) continue;
    seen.add(start); order.push(start);
    for (let i = order.length - 1; i < order.length; i++) {
      for (const next of (out.get(order[i]) ?? []).slice().sort((a, b) => a - b)) {
        if (!seen.has(next)) { seen.add(next); order.push(next); }
      }
    }
  }
  const golden = Math.PI * (3 - Math.sqrt(5));
  return new Map(order.map((pid, k) => [pid, { x: 43 * Math.sqrt(k) * Math.cos(k * golden), y: 43 * Math.sqrt(k) * Math.sin(k * golden) }]));
}

/**
 * Force-directed placement: edges pull connected sessions together, every pair of
 * sessions pushes apart, and circles never overlap. Deterministic: it starts from the
 * previous snapshot's positions (or the layered layout for new sessions), so a refresh
 * every few seconds settles in place instead of reshuffling the picture.
 */
function layoutComponent(graph: LockGraphData, previous?: Map<number, Point>): NetworkLayout {
  const n = graph.nodes.length;
  const radius = new Map(graph.nodes.map(node => [node.pid, nodeRadius(node)]));
  const index = new Map(graph.nodes.map((node, i) => [node.pid, i]));
  const seed = compactSeed(graph, layoutLockGraph(graph).positions);
  const xs = new Float64Array(n), ys = new Float64Array(n);
  let known = 0;
  graph.nodes.forEach((node, i) => {
    const old = previous?.get(node.pid);
    if (old) { xs[i] = old.x; ys[i] = old.y; known++; return; }
    // New session: start next to a session it is connected to, if that one is placed.
    const neighbour = graph.edges.find(e => e.to === node.pid && previous?.has(e.from))
      ?? graph.edges.find(e => e.from === node.pid && previous?.has(e.to));
    const anchor = neighbour && previous?.get(neighbour.to === node.pid ? neighbour.from : neighbour.to);
    if (anchor) {
      const angle = (node.pid % 360) * Math.PI / 180;
      xs[i] = anchor.x + Math.cos(angle) * 120;
      ys[i] = anchor.y + Math.sin(angle) * 120;
    } else {
      const p = seed.get(node.pid)!;
      xs[i] = p.x * 0.6 + (i % 7);
      ys[i] = p.y * 1.1 + (i % 5);
    }
  });
  const links = graph.edges.map(e => [index.get(e.from)!, index.get(e.to)!] as const);
  const r = graph.nodes.map(node => radius.get(node.pid)!);
  // A settled picture only needs a short run; a fresh one needs more.
  const settled = known === n && n > 0;
  const iterations = settled ? 60 : n > 150 ? 160 : 320;
  const dx = new Float64Array(n), dy = new Float64Array(n);
  for (let step = 0; step < iterations; step++) {
    // Refreshing a settled picture only nudges: big steps would make a crowded fan,
    // whose forces never fully balance, churn on every poll.
    const limit = (settled ? 4 : 40) * (1 - step / iterations) + (settled ? 0.2 : 1);
    dx.fill(0); dy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = xs[i] - xs[j], vy = ys[i] - ys[j];
        let d2 = vx * vx + vy * vy;
        if (d2 < 0.01) { vx = (i - j) * 0.1; vy = 0.1; d2 = vx * vx + vy * vy; }
        const d = Math.sqrt(d2);
        if (d > 900) continue;
        let force = 16000 / d2;
        const gap = r[i] + r[j] + 40;
        if (d < gap) force += (gap - d) * 0.5; // no overlapping circles or labels
        dx[i] += vx / d * force; dy[i] += vy / d * force;
        dx[j] -= vx / d * force; dy[j] -= vy / d * force;
      }
    }
    for (const [a, b] of links) {
      const vx = xs[b] - xs[a], vy = ys[b] - ys[a];
      const d = Math.max(1, Math.hypot(vx, vy));
      const pull = (d - (r[a] + r[b] + 95)) * 0.06;
      dx[a] += vx / d * pull; dy[a] += vy / d * pull;
      dx[b] -= vx / d * pull; dy[b] -= vy / d * pull;
    }
    // Weak pull to the middle keeps separate chains from drifting apart forever.
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += xs[i]; cy += ys[i]; }
    cx /= n || 1; cy /= n || 1;
    for (let i = 0; i < n; i++) {
      dx[i] += (cx - xs[i]) * 0.008; dy[i] += (cy - ys[i]) * 0.008;
      const len = Math.hypot(dx[i], dy[i]);
      const scale = len > limit ? limit / len : 1;
      xs[i] += dx[i] * scale; ys[i] += dy[i] * scale;
    }
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, xs[i] - r[i]); maxX = Math.max(maxX, xs[i] + r[i]);
    minY = Math.min(minY, ys[i] - r[i]); maxY = Math.max(maxY, ys[i] + r[i]);
  }
  if (!n) { minX = minY = 0; maxX = maxY = 0; }
  const positions = new Map<number, Point>();
  graph.nodes.forEach((node, i) => positions.set(node.pid, { x: xs[i] - minX + PADDING, y: ys[i] - minY + PADDING }));
  return { positions, radius, width: maxX - minX + PADDING * 2, height: maxY - minY + PADDING * 2 };
}

/**
 * Lay out each blocking chain on its own, then pack the chains in rows sized for a wide
 * panel, so unrelated chains neither tangle nor leave the picture mostly empty.
 */
export function layoutLockNetwork(graph: LockGraphData, previous?: Map<number, Point>, aspect = 2): NetworkLayout {
  const neighbours = new Map(graph.nodes.map(n => [n.pid, [] as number[]]));
  for (const e of graph.edges) { neighbours.get(e.from)?.push(e.to); neighbours.get(e.to)?.push(e.from); }
  const seen = new Set<number>();
  const parts: NetworkLayout[] = [];
  for (const start of graph.nodes) {
    if (seen.has(start.pid)) continue;
    const members = [start.pid];
    seen.add(start.pid);
    for (let i = 0; i < members.length; i++) {
      for (const next of neighbours.get(members[i])!) if (!seen.has(next)) { seen.add(next); members.push(next); }
    }
    const keep = new Set(members);
    const part = { ...graph, nodes: graph.nodes.filter(n => keep.has(n.pid)), edges: graph.edges.filter(e => keep.has(e.from) && keep.has(e.to)) };
    // Previous positions are in packed coordinates; re-centre them on this chain.
    let local: Map<number, Point> | undefined;
    const known = members.filter(pid => previous?.has(pid));
    if (known.length) {
      const ox = Math.min(...known.map(pid => previous!.get(pid)!.x)), oy = Math.min(...known.map(pid => previous!.get(pid)!.y));
      local = new Map(known.map(pid => [pid, { x: previous!.get(pid)!.x - ox, y: previous!.get(pid)!.y - oy }]));
    }
    parts.push(layoutComponent(part, local));
  }
  // Largest chains first; stable order by first pid keeps the picture still between refreshes.
  parts.sort((a, b) => b.width * b.height - a.width * a.height || Math.min(...a.positions.keys()) - Math.min(...b.positions.keys()));
  const pack = (limit: number) => {
    const positions = new Map<number, Point>(), radius = new Map<number, number>();
    let x = 0, y = 0, rowHeight = 0, width = 0;
    for (const part of parts) {
      if (x > 0 && x + part.width > limit) { x = 0; y += rowHeight; rowHeight = 0; }
      for (const [pid, p] of part.positions) positions.set(pid, { x: p.x + x, y: p.y + y });
      for (const [pid, r] of part.radius) radius.set(pid, r);
      x += part.width; rowHeight = Math.max(rowHeight, part.height); width = Math.max(width, x);
    }
    return { positions, radius, width, height: y + rowHeight };
  };
  // Try each row width a prefix of the chains allows; keep the one that draws largest
  // in a panel of this aspect ratio.
  let best = pack(Infinity);
  let total = 0;
  for (const part of parts) {
    total += part.width;
    const candidate = pack(Math.max(total, ...parts.map(p => p.width)));
    if (Math.max(candidate.width / aspect, candidate.height) < Math.max(best.width / aspect, best.height)) best = candidate;
  }
  return best;
}

export type LockChain = {
  id: number;
  pids: Set<number>;
  rootPids: number[];
  label: string;
  blockedCount: number;
  inCycle: boolean;
  maxWaitSeconds: number;
};

/**
 * Group nodes into independent blocking chains so the UI can jump to or highlight
 * individual chains without losing context on multi-root lock snapshots.
 */
export function connectedComponents(graph: LockGraphData): LockChain[] {
  const byPid = new Map(graph.nodes.map(n => [n.pid, n]));
  const adj = new Map(graph.nodes.map(n => [n.pid, [] as number[]]));
  for (const e of graph.edges) {
    adj.get(e.from)?.push(e.to);
    adj.get(e.to)?.push(e.from);
  }
  const seen = new Set<number>();
  const chains: LockChain[] = [];
  for (const start of graph.nodes) {
    if (seen.has(start.pid)) continue;
    const members: number[] = [start.pid];
    seen.add(start.pid);
    for (let i = 0; i < members.length; i++) {
      for (const next of adj.get(members[i]) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          members.push(next);
        }
      }
    }
    const nodes = members.map(pid => byPid.get(pid)!).filter(Boolean);
    const roots = nodes.filter(n => n.root).sort((a, b) => b.blocked_total - a.blocked_total || a.pid - b.pid);
    const inCycle = nodes.some(n => n.in_cycle);
    const lead = roots[0] ?? nodes.slice().sort((a, b) => b.blocked_total - a.blocked_total || a.pid - b.pid)[0];
    const maxWaitSeconds = nodes.reduce((m, n) => Math.max(m, n.waiting_seconds ?? 0), 0);
    const blockedCount = Math.max(
      roots.reduce((sum, r) => sum + r.blocked_total, 0),
      nodes.filter(n => !n.root).length,
    );
    const who = lead?.unknown
      ? (lead.pid === 0 ? "prepared tx" : "hidden role")
      : (lead?.application_name || lead?.usename || `pid ${lead?.pid ?? start.pid}`);
    const label = inCycle
      ? `Deadlock · ${nodes.filter(n => n.in_cycle).slice(0, 2).map(n => n.pid).join(" ⇄ ")}`
      : `${who.length > 16 ? who.slice(0, 15) + "…" : who} · ${lead?.pid ?? start.pid}`;
    chains.push({
      id: Math.min(...members),
      pids: new Set(members),
      rootPids: roots.map(r => r.pid),
      label,
      blockedCount,
      inCycle,
      maxWaitSeconds,
    });
  }
  return chains.sort((a, b) =>
    Number(b.inCycle) - Number(a.inCycle)
    || b.blockedCount - a.blockedCount
    || b.pids.size - a.pids.size
    || a.id - b.id
  );
}

/**
 * Trace the full upstream (blockers) and downstream (waiters) causal chain from a session,
 * so hovering or selecting any waiter also illuminates the root blocker holding it.
 */
export function relatedChain(graph: LockGraphData, seedPid: number) {
  const incoming = new Map<number, number[]>();
  const outgoing = new Map<number, number[]>();
  for (const n of graph.nodes) {
    incoming.set(n.pid, []);
    outgoing.set(n.pid, []);
  }
  for (const e of graph.edges) {
    outgoing.get(e.from)?.push(e.to);
    incoming.get(e.to)?.push(e.from);
  }
  const upstream: number[] = [];
  const downstream: number[] = [];
  const upSeen = new Set<number>([seedPid]);
  const downSeen = new Set<number>([seedPid]);

  const upQueue = [seedPid];
  for (let i = 0; i < upQueue.length; i++) {
    for (const blocker of incoming.get(upQueue[i]) ?? []) {
      if (!upSeen.has(blocker)) {
        upSeen.add(blocker);
        upstream.push(blocker);
        upQueue.push(blocker);
      }
    }
  }
  const downQueue = [seedPid];
  for (let i = 0; i < downQueue.length; i++) {
    for (const waiter of outgoing.get(downQueue[i]) ?? []) {
      if (!downSeen.has(waiter)) {
        downSeen.add(waiter);
        downstream.push(waiter);
        downQueue.push(waiter);
      }
    }
  }
  const nodes = new Set<number>([seedPid, ...upstream, ...downstream]);
  const edges = new Set<string>();
  for (const e of graph.edges) {
    if (nodes.has(e.from) && nodes.has(e.to)) {
      edges.add(`${e.from}:${e.to}`);
    }
  }
  return { nodes, edges, upstream, downstream };
}

export type SimBody = { x: number; y: number; vx: number; vy: number };

/**
 * Advance one spring-physics tick so dragged sessions tug connected neighbors fluidly,
 * circles never overlap, and fresh snapshots settle smoothly into place.
 */
export function stepNetworkPhysics(
  graph: LockGraphData,
  bodies: Map<number, SimBody>,
  targets: Map<number, Point>,
  pinned: Map<number, Point>,
  radius: Map<number, number>,
  draggedPid: number | null,
): number {
  const nodes = graph.nodes;
  const n = nodes.length;
  if (!n) return 0;

  const anchorScale = draggedPid !== null ? 0.04 : 0.11;
  const edgePull = draggedPid !== null ? 0.085 : 0.035;
  const damping = 0.76;

  // 1. Anchor pull toward deterministic layout target
  for (const node of nodes) {
    const pid = node.pid;
    const body = bodies.get(pid);
    if (!body) continue;
    const pin = pinned.get(pid);
    if (pin || pid === draggedPid) {
      if (pin) { body.x = pin.x; body.y = pin.y; }
      body.vx = 0;
      body.vy = 0;
      continue;
    }
    const target = targets.get(pid);
    if (target) {
      body.vx += (target.x - body.x) * anchorScale;
      body.vy += (target.y - body.y) * anchorScale;
    }
  }

  // 2. Elastic edge coupling relative to the resting target distance
  for (const e of graph.edges) {
    const a = bodies.get(e.from);
    const b = bodies.get(e.to);
    if (!a || !b) continue;
    const ta = targets.get(e.from);
    const tb = targets.get(e.to);
    const ra = radius.get(e.from) ?? 18;
    const rb = radius.get(e.to) ?? 18;
    const rest = ta && tb ? Math.max(ra + rb + 56, Math.hypot(tb.x - ta.x, tb.y - ta.y)) : ra + rb + 95;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    const stretch = (d - rest) * edgePull;
    const fx = (dx / d) * stretch;
    const fy = (dy / d) * stretch;
    if (e.from !== draggedPid && !pinned.has(e.from)) { a.vx += fx; a.vy += fy; }
    if (e.to !== draggedPid && !pinned.has(e.to)) { b.vx -= fx; b.vy -= fy; }
  }

  // 3. Soft collision avoidance so dragged/settling nodes part smoothly instead of overlapping
  if (n <= 120) {
    for (let i = 0; i < n; i++) {
      const pi = nodes[i].pid;
      const bi = bodies.get(pi);
      if (!bi) continue;
      const ri = radius.get(pi) ?? 18;
      for (let j = i + 1; j < n; j++) {
        const pj = nodes[j].pid;
        const bj = bodies.get(pj);
        if (!bj) continue;
        const rj = radius.get(pj) ?? 18;
        let dx = bi.x - bj.x;
        let dy = bi.y - bj.y;
        let d = Math.hypot(dx, dy);
        const minGap = ri + rj + 34;
        if (d >= minGap) continue;
        if (d < 0.01) { dx = 0.5; dy = 0.5; d = Math.SQRT1_2; }
        const push = (minGap - d) * 0.22;
        const fx = (dx / d) * push;
        const fy = (dy / d) * push;
        const iFixed = pi === draggedPid || pinned.has(pi);
        const jFixed = pj === draggedPid || pinned.has(pj);
        if (!iFixed && !jFixed) {
          bi.vx += fx * 0.5; bi.vy += fy * 0.5;
          bj.vx -= fx * 0.5; bj.vy -= fy * 0.5;
        } else if (!iFixed) {
          bi.vx += fx; bi.vy += fy;
        } else if (!jFixed) {
          bj.vx -= fx; bj.vy -= fy;
        }
      }
    }
  }

  // 4. Integrate with damping and return max speed so the caller can sleep when settled
  let maxSpeed = 0;
  for (const node of nodes) {
    const pid = node.pid;
    if (pid === draggedPid || pinned.has(pid)) continue;
    const body = bodies.get(pid);
    if (!body) continue;
    body.vx *= damping;
    body.vy *= damping;
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > 26) {
      body.vx = (body.vx / speed) * 26;
      body.vy = (body.vy / speed) * 26;
    }
    body.x += body.vx;
    body.y += body.vy;
    if (speed > maxSpeed) maxSpeed = speed;
  }
  return maxSpeed;
}
