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
