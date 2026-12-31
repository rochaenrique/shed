import { describe, expect, it } from "vitest";
import { projectExample } from "./examples";
import { buildGraph } from "./graph";
import { schedule } from "./schedule";
import type { Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#fff", demand: fixed(1), ...extra });

const work: Work[] = [
  w("audit"),
  w("stab", { demand: fixed(0), after: ["audit"], inOrder: true }),
  w("s1", { parent: "stab" }),
  w("s2", { parent: "stab" }),
  w("build", { after: ["stab"] }),
  w("loop", { after: ["s1"] }),
  w("x", { parent: "s2", after: ["stab"] }), // waits for its own ancestor: ignored by the engine
];

describe("graph model", () => {
  it("draws groups as boxes, links as authored, and in-order chains", () => {
    const { nodes, edges } = buildGraph(work, undefined, [], new Set());
    expect(nodes.map((n) => `${n.id}:${n.kind}${n.parent ? `<${n.parent}` : ""}`)).toEqual(["audit:item", "stab:group", "s1:item<stab", "s2:group<stab", "x:item<s2", "build:item", "loop:item"]);
    expect(nodes.every((n) => n.status === "unsolved")).toBe(true);
    const arrows = edges.map((e) => `${e.kind} ${e.source}>${e.target}${e.ignored ? " ignored" : ""}`);
    expect(arrows.sort()).toEqual(["after audit>stab", "after s1>loop", "after stab>build", "after stab>x ignored", "order s1>s2"]);
  });

  it("collapsing a group draws it as one node and reroutes arrows to it", () => {
    const { nodes, edges } = buildGraph(work, undefined, [], new Set(["stab"]));
    expect(nodes.map((n) => n.id)).toEqual(["audit", "stab", "build", "loop"]);
    expect(nodes[1]).toMatchObject({ kind: "item", collapsed: true, parts: 2 });
    // s1 → loop now starts at the collapsed box; arrows inside it disappear
    expect(edges.map((e) => `${e.source}>${e.target}`).sort()).toEqual(["audit>stab", "stab>build", "stab>loop"]);
  });

  it("an arrow that waits for only part says how much, as it was typed", () => {
    const part = (id: string, afterPart: Work["afterPart"], extra: Partial<Work> = {}) => w(id, { after: Object.keys(afterPart!), afterPart, ...extra });
    const list = [
      w("read", { demand: fixed(4) }),
      part("half", { read: { hours: 2, percent: 50, first: true } }),
      part("hours", { read: { hours: 1.5 } }),
      // typed as 50% when it was 2h long: only the hours are still true
      part("moved", { read: { hours: 1, percent: 50 } }),
      w("whole", { after: ["read"] }),
      w("group"),
      part("g1", { read: { hours: 2, percent: 50 } }, { parent: "group" }),
      w("g2", { parent: "group", after: ["read"] }),
    ];
    const parts = (collapsed: string[]) => Object.fromEntries(buildGraph(list, undefined, [], new Set(collapsed)).edges.map((e) => [e.target, e.part?.label]));
    expect(parts([])).toEqual({ half: "50%", hours: "1h30", moved: "1h", whole: undefined, g1: "50%", g2: undefined });
    // folded, one arrow stands for both: half of it, and all of it
    expect(parts(["group"]).group).toBe("mixed");
    const { edges } = buildGraph(list, undefined, [], new Set(["group"]));
    expect(edges.find((e) => e.target === "half")!.part!.title).toBe("HALF waits for 50% (2h) of READ, then goes first");
    expect(edges.find((e) => e.target === "group")!.part!.title.split("\n")).toEqual(["G1 waits for 50% (2h) of READ", "G2 waits for all of READ"]);
  });

  it("shows the last solve: hours, dates, status and the critical chain", async () => {
    const input = projectExample("2026-12-07");
    const s = await schedule(input, createNodeSolver());
    const { nodes, edges } = buildGraph(input.work, s.buckets, s.days.map((d) => d.date), new Set());
    const node = (id: string) => nodes.find((n) => n.id === id)!;
    expect(node("stab")).toMatchObject({ kind: "group", needed: 18, planned: 18, status: "scheduled" });
    expect(node("stab").start! >= node("audit").done!).toBe(true);
    expect(node("read").status).toBe("spare");
    // the chain ends at the last client part and runs back through Stabilize to the audit
    expect(node("store").critical).toBe(true);
    expect(node("audit").critical).toBe(true);
    expect(node("course").critical).toBe(false);
    expect(edges.find((e) => e.source === "audit" && e.target === "stab")!.critical).toBe(true);
    expect(edges.find((e) => e.kind === "order" && e.target === "store")!.critical).toBe(true);
    // a full solve with dependencies: ~1s alone, more under a parallel test run
  }, 20_000);

  it("leaves out what is finished when asked, with its arrows: a group only when every part is done", () => {
    const res = (id: string, done: boolean) => ({ id, mode: "fixed" as const, demand: 1, allocated: 1, shortfall: 0, startDay: 0, doneDay: done ? 0 : null, waitedOn: null, doneOn: done ? "2026-12-07" : null });
    const dates = ["2026-12-07"];
    // audit done; stab's parts: s1 done, s2's x not done
    const part = buildGraph(work, [res("audit", true), res("s1", true), res("x", false), res("build", false), res("loop", false)], dates, new Set(), true);
    expect(part.nodes.map((n) => n.id)).toEqual(["stab", "s2", "x", "build", "loop"].filter((id) => id !== "s1" && id !== "audit"));
    expect(part.edges.every((e) => !["audit", "s1"].includes(e.source) && !["audit", "s1"].includes(e.target))).toBe(true);
    // everything in stab done: the box goes with its parts
    const all = buildGraph(work, [res("audit", true), res("s1", true), res("x", true), res("build", false), res("loop", false)], dates, new Set(), true);
    expect(all.nodes.map((n) => n.id)).toEqual(["build", "loop"]);
    expect(all.edges).toEqual([]);
    // off: all there, the finished ones marked (faded in the view)
    const shown = buildGraph(work, [res("audit", true), res("s1", true), res("x", true), res("build", false), res("loop", false)], dates, new Set());
    expect(shown.nodes).toHaveLength(7);
    expect(shown.nodes.find((n) => n.id === "stab")?.finished).toBe(true);
  });
});
