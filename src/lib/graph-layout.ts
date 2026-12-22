import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { GraphEdge, GraphNode } from "@/core/graph";

/**
 * Lays out the work graph with ELK (DESIGN §3.7): layered, left to right in
 * dependency order, groups as nested boxes. Positions are relative to the
 * containing group, which is what React Flow expects for child nodes.
 */
export const NODE_W = 210;
export const NODE_H = 64;
const GROUP_HEADER = 34;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

let elk: InstanceType<typeof ELK> | null = null;

export async function layoutGraph(nodes: GraphNode[], edges: GraphEdge[]): Promise<Map<string, Box>> {
  elk ??= new ELK();
  const elkNodes = new Map<string, ElkNode>();
  // spacing is read per container, so groups get the same values as the root
  const spacing = {
    "elk.layered.spacing.nodeNodeBetweenLayers": "80",
    "elk.layered.spacing.edgeNodeBetweenLayers": "30",
    "elk.spacing.nodeNode": "22",
  };
  const root: ElkNode = {
    id: "__root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      ...spacing,
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    },
    children: [],
    edges: [],
  };
  for (const n of nodes) {
    const el: ElkNode =
      n.kind === "group"
        ? { id: n.id, children: [], layoutOptions: { ...spacing, "elk.padding": `[top=${GROUP_HEADER},left=20,bottom=16,right=20]` } }
        : { id: n.id, width: NODE_W, height: NODE_H };
    elkNodes.set(n.id, el);
    const parent = n.parent ? elkNodes.get(n.parent) : undefined;
    (parent ?? root).children!.push(el);
  }
  // with INCLUDE_CHILDREN, edges may live at the root even when they cross group borders
  root.edges = edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] }));

  const out = await elk.layout(root);
  const boxes = new Map<string, Box>();
  const walk = (n: ElkNode) => {
    for (const c of n.children ?? []) {
      boxes.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, width: c.width ?? NODE_W, height: c.height ?? NODE_H });
      walk(c);
    }
  };
  walk(out);
  return boxes;
}

const GAP_X = 80;
const GAP_Y = 22;
const PAD = { top: GROUP_HEADER, left: 20, bottom: 16, right: 20 };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A node in its group: positions are relative to the group, so one in another group is another place. */
export const placeKey = (n: Pick<GraphNode, "id" | "parent">) => `${n.parent ?? ""}/${n.id}`;

/**
 * Lays the graph out again after an edit without moving what was already placed: a node in `prev`
 * keeps its position (relative to its group, as `layoutGraph` gives them), nodes that are gone drop
 * out, and a new node goes next to a neighbour (right of what it waits for, left of what waits for it,
 * else under its siblings), moved down past anything in the way. A group keeps its corner and grows
 * (never shrinks) to hold its parts; a group that was one node, or the other way, keeps its corner too (a collapsed group keeps its corner).
 * Only `layoutGraph` (the Re-layout action, or the first time) rearranges everything.
 * `was` has where nodes were when last seen (by `placeKey`): one that comes back (done items shown again, a group
 * unfolded, an undone delete) returns there if the place is still free.
 */
export function stableLayout(prev: Map<string, Box>, nodes: GraphNode[], edges: GraphEdge[], was?: Map<string, Box>): Map<string, Box> {
  const out = new Map<string, Box>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string | undefined, GraphNode[]>();
  for (const n of nodes) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);

  // the order matters for new nodes only: place existing ones first, then the new ones next to them
  const order: GraphNode[] = [];
  const walk = (parent: string | undefined) => {
    for (const n of kids.get(parent) ?? []) {
      order.push(n);
      walk(n.id);
    }
  };
  walk(undefined);

  // 1. existing nodes keep their boxes
  for (const n of order) if (prev.has(n.id)) out.set(n.id, { ...prev.get(n.id)!, ...(n.kind === "item" ? { width: NODE_W, height: NODE_H } : {}) });
  // 2. new nodes, parents before parts so a new group's parts sit inside it; groups are sized after their parts
  const placed = new Set(order.filter((n) => prev.has(n.id)).map((n) => n.id));
  for (const n of order) {
    const old = placed.has(n.id) ? undefined : was?.get(placeKey(n));
    if (!old) continue;
    const box = { ...old, ...(n.kind === "item" ? { width: NODE_W, height: NODE_H } : {}) };
    if ((kids.get(n.parent) ?? []).some((s) => placed.has(s.id) && overlaps(box, out.get(s.id)!))) continue;
    out.set(n.id, box);
    placed.add(n.id);
  }
  for (const n of order) {
    if (placed.has(n.id)) continue;
    const size = { width: NODE_W, height: NODE_H };
    const sibs = (kids.get(n.parent) ?? []).filter((s) => s.id !== n.id && placed.has(s.id)).map((s) => out.get(s.id)!);
    const pred = edges.find((e) => e.target === n.id && placed.has(e.source) && byId.get(e.source)?.parent === n.parent);
    const succ = edges.find((e) => e.source === n.id && placed.has(e.target) && byId.get(e.target)?.parent === n.parent);
    let x: number;
    let y: number;
    if (pred) {
      const b = out.get(pred.source)!;
      x = b.x + b.width + GAP_X;
      y = b.y;
    } else if (succ) {
      const b = out.get(succ.target)!;
      x = b.x - size.width - GAP_X;
      y = b.y;
    } else if (sibs.length) {
      x = Math.min(...sibs.map((b) => b.x));
      y = Math.max(...sibs.map((b) => b.y + b.height)) + GAP_Y;
    } else if (n.parent) {
      x = PAD.left;
      y = PAD.top;
    } else {
      // nothing placed at the top level yet, or an unconnected node: below everything
      const all = [...out.entries()].filter(([id]) => byId.get(id)?.parent === undefined && placed.has(id)).map(([, b]) => b);
      x = all.length ? Math.min(...all.map((b) => b.x)) : 0;
      y = all.length ? Math.max(...all.map((b) => b.y + b.height)) + GAP_Y : 0;
    }
    let box: Box = { x, y, ...size };
    // out of the way of its siblings: down past each one in the way
    for (let guard = 0; guard < 200; guard++) {
      const hit = sibs.find((s) => overlaps(box, s));
      if (!hit) break;
      box = { ...box, y: hit.y + hit.height + GAP_Y };
    }
    out.set(n.id, box);
    placed.add(n.id);
    sibs.push(box);
  }
  // 3. groups grow to hold their parts (deepest first); a group never moves
  const grow = (n: GraphNode) => {
    for (const c of kids.get(n.id) ?? []) grow(c);
    if (n.kind !== "group") return;
    const b = out.get(n.id)!;
    let w = b.width;
    let h = b.height;
    for (const c of kids.get(n.id) ?? []) {
      const cb = out.get(c.id)!;
      w = Math.max(w, cb.x + cb.width + PAD.right);
      h = Math.max(h, cb.y + cb.height + PAD.bottom);
    }
    out.set(n.id, { ...b, width: w, height: h });
  };
  for (const n of kids.get(undefined) ?? []) grow(n);
  return out;
}
