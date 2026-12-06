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
 * Force-directed placement: edges pull connected sessions together, every pair of
 * sessions pushes apart, and circles never overlap. Deterministic: it starts from the
 * previous snapshot's positions (or the layered layout for new sessions), so a refresh
 * every few seconds settles in place instead of reshuffling the picture.
 */
function layoutComponent(graph: LockGraphData, previous?: Map<number, Point>): NetworkLayout {
  const n = graph.nodes.length;
  const radius = new Map(graph.nodes.map(node => [node.pid, nodeRadius(node)]));
  const index = new Map(graph.nodes.map((node, i) => [node.pid, i]));
  const seed = layoutLockGraph(graph).positions;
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
  const iterations = known === n && n > 0 ? 60 : n > 150 ? 160 : 320;
  const dx = new Float64Array(n), dy = new Float64Array(n);
  for (let step = 0; step < iterations; step++) {
    const limit = 40 * (1 - step / iterations) + 1;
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
