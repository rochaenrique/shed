import { describe, expect, it } from "vitest";
import { projectExample } from "@/core/examples";
import { buildGraph } from "@/core/graph";
import { layoutGraph, NODE_W } from "./graph-layout";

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
