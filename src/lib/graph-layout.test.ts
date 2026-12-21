import { describe, expect, it } from "vitest";
import { projectExample } from "@/core/examples";
import { buildGraph } from "@/core/graph";
import { layoutGraph, NODE_W, stableLayout } from "./graph-layout";

describe("graph layout", () => {
  it("places prerequisites left of what waits for them and parts inside their group", async () => {
    const work = projectExample("2026-12-07").work;
    const { nodes, edges } = buildGraph(work, undefined, [], new Set());
    const boxes = await layoutGraph(nodes, edges);
    expect(boxes.size).toBe(nodes.length);
    // absolute x of a node = its own x plus its ancestors' (positions are relative to the parent group)
    const abs = (id: string): number => boxes.get(id)!.x + (nodes.find((n) => n.id === id)!.parent ? abs(nodes.find((n) => n.id === id)!.parent!) : 0);
    expect(abs("audit") + NODE_W).toBeLessThanOrEqual(abs("stab"));
    expect(abs("pages")).toBeLessThan(abs("store"));
    const stab = boxes.get("stab")!;
    const login = boxes.get("login")!;
    expect(login.x + login.width).toBeLessThanOrEqual(stab.width);
    expect(login.y + login.height).toBeLessThanOrEqual(stab.height);
  });
});

describe("stable layout", () => {
  const abs = (boxes: Map<string, { x: number; y: number }>, nodes: { id: string; parent?: string }[], id: string): { x: number; y: number } => {
    const n = nodes.find((x) => x.id === id)!;
    const b = boxes.get(id)!;
    const p = n.parent ? abs(boxes, nodes, n.parent) : { x: 0, y: 0 };
    return { x: b.x + p.x, y: b.y + p.y };
  };

  it("moves nothing already placed when a node is added, and puts the new one by its neighbour", async () => {
    const work = projectExample("2026-12-07").work;
    const before = buildGraph(work, undefined, [], new Set());
    const first = await layoutGraph(before.nodes, before.edges);
    const added = [...work, { ...work.find((w) => w.id === "audit")!, id: "extra", name: "Extra", after: ["audit"] }];
    const after = buildGraph(added, undefined, [], new Set());
    const next = stableLayout(first, after.nodes, after.edges);
    for (const n of before.nodes) {
      const a = first.get(n.id)!;
      const b = next.get(n.id)!;
      expect([n.id, b.x, b.y]).toEqual([n.id, a.x, a.y]);
      if (n.kind === "item") expect([b.width, b.height]).toEqual([a.width, a.height]);
    }
    const extra = next.get("extra")!;
    expect(extra.x).toBeGreaterThanOrEqual(first.get("audit")!.x + NODE_W);
    // nothing in the way at the top level
    const top = after.nodes.filter((n) => n.parent === work.find((w) => w.id === "audit")!.parent && n.id !== "extra");
    for (const t of top) {
      const o = next.get(t.id)!;
      const overlap = extra.x < o.x + o.width && o.x < extra.x + extra.width && extra.y < o.y + o.height && o.y < extra.y + extra.height;
      expect(overlap, t.id).toBe(false);
    }
  });

  it("drops removed nodes and keeps the rest where they were", async () => {
    const work = projectExample("2026-12-07").work;
    const g = buildGraph(work, undefined, [], new Set());
    const first = await layoutGraph(g.nodes, g.edges);
    const fewer = work.filter((w) => w.id !== "audit").map((w) => ({ ...w, after: w.after?.filter((x) => x !== "audit") }));
    const h = buildGraph(fewer, undefined, [], new Set());
    const next = stableLayout(first, h.nodes, h.edges);
    expect(next.has("audit")).toBe(false);
    expect(next.size).toBe(h.nodes.length);
    for (const n of h.nodes) {
      expect(next.get(n.id)!.x).toBe(first.get(n.id)!.x);
      expect(next.get(n.id)!.y).toBe(first.get(n.id)!.y);
    }
  });

  it("puts a new part inside its group and grows the group without moving it", async () => {
    const work = projectExample("2026-12-07").work;
    const g = buildGraph(work, undefined, [], new Set());
    const first = await layoutGraph(g.nodes, g.edges);
    const login = work.find((w) => w.id === "login")!;
    const added = [...work, { ...login, id: "extra", name: "Extra", after: undefined }];
    const h = buildGraph(added, undefined, [], new Set());
    const next = stableLayout(first, h.nodes, h.edges);
    const grp = next.get(login.parent!)!;
    const old = first.get(login.parent!)!;
    expect([grp.x, grp.y]).toEqual([old.x, old.y]);
    const e = next.get("extra")!;
    expect(e.x + e.width).toBeLessThanOrEqual(grp.width);
    expect(e.y + e.height).toBeLessThanOrEqual(grp.height);
    expect(abs(next, h.nodes, "login")).toEqual(abs(first, g.nodes, "login"));
  });
});
