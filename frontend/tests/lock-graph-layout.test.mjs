import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = readFileSync(new URL("../components/locks/lock-graph-layout.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { layoutLockGraph } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
const graph = (nodes, pairs) => ({
  nodes: nodes.map(([pid, root = false, in_cycle = false]) => ({ pid, root, in_cycle })),
  edges: pairs.map(([from, to, in_cycle = false]) => ({ from, to, in_cycle })),
});
test("shared waiter uses the longest path and unrelated components stack", () => {
  const layout = layoutLockGraph(graph([[1, true], [2], [3], [4, true], [5]], [[1, 2], [1, 3], [2, 3], [4, 5]]));
  const p = layout.positions;
  assert.ok(p.get(1).x < p.get(2).x && p.get(2).x < p.get(3).x);
  assert.equal(p.get(1).x, p.get(4).x);
  assert.ok(p.get(4).y > p.get(3).y + 72);
});
test("rootless cycle members share layer zero and downstream waiters follow", () => {
  const { positions: p } = layoutLockGraph(graph([[1, false, true], [2, false, true], [3]], [[1, 2, true], [2, 1, true], [2, 3]]));
  assert.equal(p.get(1).x, p.get(2).x);
  assert.ok(p.get(3).x > p.get(2).x);
});
test("cycle reached from a root terminates without losing nodes", () => {
  const layout = layoutLockGraph(graph([[1, true], [2, false, true], [3, false, true]], [[1, 2], [2, 3, true], [3, 2, true]]));
  assert.equal(layout.positions.size, 3);
  assert.ok(layout.positions.get(2).x > layout.positions.get(1).x);
  assert.ok(Number.isFinite(layout.width));
});
test("deep chains are iterative and all cards stay inside the canvas", () => {
  const nodes = Array.from({ length: 1200 }, (_, i) => [i, i === 0]);
  const pairs = nodes.slice(1).map(([i]) => [i - 1, i]);
  const layout = layoutLockGraph(graph(nodes, pairs));
  assert.equal(layout.positions.size, 1200);
  for (const p of layout.positions.values()) {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + 220 <= layout.width && p.y + 72 <= layout.height);
  }
});
