import type { LockGraphData } from "@/hooks/useLockTree";

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 72;
const COLUMN_STEP = NODE_WIDTH + 72;
const ROW_STEP = NODE_HEIGHT + 16;
const PADDING = 24;

export function layoutLockGraph(graph: LockGraphData) {
  const outgoing = new Map(graph.nodes.map(n => [n.pid, [] as number[]]));
  const incoming = new Map(graph.nodes.map(n => [n.pid, [] as number[]]));
  for (const edge of graph.edges) {
    outgoing.get(edge.from)!.push(edge.to);
    incoming.get(edge.to)!.push(edge.from);
  }
  const positions = new Map<number, { x: number; y: number }>();
  const visited = new Set<number>();
  let top = PADDING;
  let width = NODE_WIDTH + PADDING * 2;
  for (const start of graph.nodes) {
    if (visited.has(start.pid)) continue;
    const component = [start.pid];
    visited.add(start.pid);
    for (let i = 0; i < component.length; i++) {
      const pid = component[i];
      for (const neighbor of [...outgoing.get(pid)!, ...incoming.get(pid)!]) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          component.push(neighbor);
        }
      }
    }
    const members = new Set(component);
    const roots = graph.nodes.filter(n => members.has(n.pid) && (n.root || n.unknown)).map(n => n.pid);
    const reachable = new Set(roots);
    const pending = [...roots];
    for (let i = 0; i < pending.length; i++) {
      for (const child of outgoing.get(pending[i])!) {
        if (!reachable.has(child)) { reachable.add(child); pending.push(child); }
      }
    }
    const rootlessCycle = new Set(graph.nodes.filter(n => members.has(n.pid) && n.in_cycle && !reachable.has(n.pid)).map(n => n.pid));
    // Iterative DFS removes only back edges; reversed postorder is a DAG ordering.
    const color = new Map<number, number>();
    const backEdges = new Set<string>();
    const postorder: number[] = [];
    for (const seed of [...roots, ...component]) {
      if (color.has(seed)) continue;
      color.set(seed, 1);
      const stack = [{ pid: seed, next: 0 }];
      while (stack.length) {
        const frame = stack[stack.length - 1];
        const kids = outgoing.get(frame.pid)!;
        if (frame.next === kids.length) {
          color.set(frame.pid, 2);
          postorder.push(frame.pid);
          stack.pop();
          continue;
        }
        const child = kids[frame.next++];
        if (color.get(child) === 1) backEdges.add(frame.pid + ":" + child);
        else if (!color.has(child)) {
          color.set(child, 1);
          stack.push({ pid: child, next: 0 });
        }
      }
    }
    const layer = new Map(component.map(pid => [pid, 0]));
    for (const pid of postorder.reverse()) {
      for (const child of outgoing.get(pid)!) {
        if (!backEdges.has(pid + ":" + child) && !rootlessCycle.has(child)) {
          layer.set(child, Math.max(layer.get(child)!, layer.get(pid)! + 1));
        }
      }
    }
    const columns: number[][] = [];
    for (const pid of component) (columns[layer.get(pid)!] ??= []).push(pid);
    const order = new Map<number, number>();
    columns.forEach(column => column.forEach((pid, i) => order.set(pid, i)));
    for (let sweep = 0; sweep < 4; sweep++) {
      const forward = sweep % 2 === 0;
      const indices = columns.map((_, i) => i);
      if (!forward) indices.reverse();
      for (const index of indices) {
        const score = (pid: number) => {
          const neighbors = (forward ? incoming : outgoing).get(pid)!.filter(n =>
            forward ? layer.get(n)! < index : layer.get(n)! > index);
          return neighbors.length ? neighbors.reduce((sum, n) => sum + order.get(n)!, 0) / neighbors.length : order.get(pid)!;
        };
        const scores = new Map(columns[index].map(pid => [pid, score(pid)]));
        columns[index].sort((a, b) => scores.get(a)! - scores.get(b)! || order.get(a)! - order.get(b)!);
        columns[index].forEach((pid, i) => order.set(pid, i));
      }
    }
    columns.forEach((column, x) => column.forEach((pid, y) =>
      positions.set(pid, { x: PADDING + x * COLUMN_STEP, y: top + y * ROW_STEP })));
    width = Math.max(width, PADDING * 2 + (columns.length - 1) * COLUMN_STEP + NODE_WIDTH);
    top += Math.max(...columns.map(c => c.length)) * ROW_STEP + 42;
  }
  return { positions, width, height: Math.max(NODE_HEIGHT + PADDING * 2, top - 42 + PADDING) };
}
