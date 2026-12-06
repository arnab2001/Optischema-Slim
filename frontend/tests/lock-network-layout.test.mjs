import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// Bundle the layout (and the layered layout it seeds from) into one module.
const { outputFiles } = await build({
  entryPoints: [new URL("../components/locks/lock-network-layout.ts", import.meta.url).pathname],
  bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent",
});
const { layoutLockNetwork } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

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
