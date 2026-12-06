import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// Bundle the layout (and the layered layout it seeds from) into one module.
const { outputFiles } = await build({
  entryPoints: [new URL("../components/locks/lock-network-layout.ts", import.meta.url).pathname],
  bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent",
});
const { layoutLockNetwork, connectedComponents, relatedChain, stepNetworkPhysics } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

const node = (pid, extra = {}) => ({ pid, root: false, unknown: false, in_cycle: false, blocks: 0, blocked_total: 0, ...extra });
const edge = (from, to, in_cycle = false) => ({ from, to, in_cycle, mode: null, locktype: null, target: null });
// The sketch: 93266 blocks 93274, which blocks three leaves.
const hub = {
  nodes: [node(1, { root: true, blocks: 1, blocked_total: 4 }), node(2, { blocks: 3, blocked_total: 3 }), node(3), node(4), node(5),
    node(6, { root: true, blocks: 1, blocked_total: 1 }), node(7)],
  edges: [edge(1, 2), edge(2, 3), edge(2, 4), edge(2, 5), edge(6, 7)],
};

function overlaps(layout) {
  const pids = [...layout.positions.keys()];
  for (let i = 0; i < pids.length; i++) for (let j = i + 1; j < pids.length; j++) {
    const a = layout.positions.get(pids[i]), b = layout.positions.get(pids[j]);
    if (Math.hypot(a.x - b.x, a.y - b.y) < layout.radius.get(pids[i]) + layout.radius.get(pids[j])) return true;
  }
  return false;
}

test("circles do not overlap and stay inside the canvas", () => {
  const layout = layoutLockNetwork(hub);
  assert.equal(layout.positions.size, 7);
  assert.ok(!overlaps(layout));
  for (const [pid, p] of layout.positions) {
    const r = layout.radius.get(pid);
    assert.ok(p.x - r >= 0 && p.y - r >= 0 && p.x + r <= layout.width && p.y + r <= layout.height);
  }
});

test("blockers are drawn larger than leaves", () => {
  const { radius } = layoutLockNetwork(hub);
  assert.ok(radius.get(1) > radius.get(3) && radius.get(2) > radius.get(3));
});

test("deterministic, and a refresh from the previous positions barely moves anything", () => {
  const first = layoutLockNetwork(hub);
  assert.deepEqual([...layoutLockNetwork(hub).positions], [...first.positions]);
  const again = layoutLockNetwork(hub, first.positions);
  for (const [pid, p] of first.positions) {
    const q = again.positions.get(pid);
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 40, `pid ${pid} moved`);
  }
});

test("separate chains are packed apart, wider for a wide panel", () => {
  const wide = layoutLockNetwork(hub, undefined, 3), tall = layoutLockNetwork(hub, undefined, 0.5);
  assert.ok(wide.width / wide.height > tall.width / tall.height);
});

test("cycles and 400 sessions lay out without overlap in reasonable time", () => {
  const cycle = { nodes: [node(1, { in_cycle: true, blocks: 1, blocked_total: 1 }), node(2, { in_cycle: true, blocks: 1, blocked_total: 1 })],
    edges: [edge(1, 2, true), edge(2, 1, true)] };
  assert.ok(!overlaps(layoutLockNetwork(cycle)));
  const nodes = [node(0, { root: true, blocks: 399, blocked_total: 399 }), ...Array.from({ length: 399 }, (_, i) => node(i + 1))];
  const start = performance.now();
  const big = layoutLockNetwork({ nodes, edges: nodes.slice(1).map(n => edge(0, n.pid)) });
  assert.equal(big.positions.size, 400);
  assert.ok(performance.now() - start < 3000);
});

test("connectedComponents and relatedChain trace full multi-hop chains", () => {
  const chains = connectedComponents(hub);
  assert.equal(chains.length, 2);
  assert.equal(chains[0].pids.size, 5);
  assert.equal(chains[1].pids.size, 2);

  // Focusing a leaf session (pid 3) includes upstream root (pid 1) and intermediate (pid 2)
  const rel = relatedChain(hub, 3);
  assert.deepEqual([...rel.upstream].sort((a, b) => a - b), [1, 2]);
  assert.equal(rel.downstream.length, 0);
  assert.ok(rel.nodes.has(1) && rel.nodes.has(2) && rel.nodes.has(3));
  assert.ok(rel.edges.has("1:2") && rel.edges.has("2:3"));
});

test("stepNetworkPhysics settles smoothly and pulls connected neighbors when dragged", () => {
  const layout = layoutLockNetwork(hub);
  const bodies = new Map([...layout.positions].map(([pid, p]) => [pid, { x: p.x, y: p.y, vx: 0, vy: 0 }]));
  const dragged = bodies.get(2);
  dragged.x += 120;
  const pinned = new Map([[2, { x: dragged.x, y: dragged.y }]]);
  const beforeLeaf = bodies.get(3).x;
  for (let i = 0; i < 12; i++) {
    stepNetworkPhysics(hub, bodies, layout.positions, pinned, layout.radius, 2);
  }
  assert.ok(bodies.get(3).x > beforeLeaf, "connected leaf should flex toward dragged blocker");
});

test("a fan of 399 waiters on one blocker stays compact and still between refreshes", () => {
  const nodes = [node(1, { root: true, blocks: 399, blocked_total: 399 })], edges = [];
  for (let pid = 2; pid <= 400; pid++) { nodes.push(node(pid)); edges.push(edge(1, pid)); }
  const fan = { nodes, edges, implied_edges: 0, truncated: false };
  let layout = layoutLockNetwork(fan, undefined, 2);
  // Was 769 x 31945: the layered start put every waiter in one column.
  assert.ok(layout.width < 3000 && layout.height < 3000, `${layout.width} x ${layout.height}`);
  for (let refresh = 0; refresh < 3; refresh++) layout = layoutLockNetwork(fan, layout.positions, 2);
  const next = layoutLockNetwork(fan, layout.positions, 2);
  let moved = 0;
  for (const [pid, p] of layout.positions) moved = Math.max(moved, Math.hypot(p.x - next.positions.get(pid).x, p.y - next.positions.get(pid).y));
  assert.ok(moved < 40, `moved ${moved}`);
});
