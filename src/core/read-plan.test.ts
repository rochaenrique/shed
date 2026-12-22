import { describe, expect, it } from "vitest";
import { emptyPlan, EXAMPLES } from "./examples";
import { commit, createTree } from "./history";
import { validateTree } from "./plan-file";
import { readPlanInput } from "./read-plan";
import type { PlanInput } from "./schema";
import { applyPieces, toPieces } from "./sync";

// fields a newer build wrote: in the plan, in a list's items, and inside those
const newer = (): PlanInput => {
  const p = structuredClone(emptyPlan("2026-12-07")) as PlanInput;
  p.work.push({ id: "w", name: "W", color: "#fff", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 } });
  p.events.push({ id: "e", title: "E", category: "", weekdays: [0], start: "09:00", end: "10:00", generates: [{ name: "G", hours: 1, from: 0, to: 1 }] });
  Object.assign(p, { futureList: [{ a: 1 }] });
  Object.assign(p.horizon, { futureEnd: "x" });
  Object.assign(p.work[0].repeat!, { futureRule: { n: 5 } });
  Object.assign(p.events[0].generates![0], { futureEdge: true });
  return p;
};

describe("reading a plan another build wrote", () => {
  it("keeps the fields this one doesn't know, at any depth", () => {
    const p = newer();
    const r = readPlanInput(JSON.parse(JSON.stringify(p)));
    expect(r.ok && r.value).toEqual(p);
  });

  it("through a sync and an edit here", () => {
    const start = emptyPlan("2026-12-07");
    const mine = { tree: createTree(start, 1), log: [] };
    const theirs = { tree: commit(mine.tree, newer(), { now: 2 }), log: [] };
    const got = applyPieces(mine, toPieces(theirs, "pc", "PC", 3), "phone", "apply").file.tree;
    const edited = commit(got, { ...structuredClone(got.nodes[got.head].inputs), name: "Edited here" }, { now: 4 });
    expect(edited.nodes[edited.head].inputs).toEqual({ ...newer(), name: "Edited here" });
  });

  it("when the stored tree is read again", () => {
    const t = createTree(newer(), 1);
    const back = validateTree(JSON.parse(JSON.stringify(t)));
    expect(back.nodes[back.head].inputs).toEqual(newer());
  });

  it("adds nothing to the examples, still migrates, still refuses what's wrong", () => {
    for (const ex of EXAMPLES) {
      const p = ex.make("2026-12-07");
      const r = readPlanInput(p);
      expect(r.ok && JSON.stringify(r.value)).toBe(JSON.stringify((readPlanInput(structuredClone(p)) as { value: PlanInput }).value));
    }
    const old = { ...emptyPlan("2026-12-07"), schemaVersion: 1, buckets: [], junk: 1 } as Record<string, unknown>;
    delete old.work;
    const r = readPlanInput(old);
    expect(r.ok && r.value.work).toEqual([]);
    expect(readPlanInput({ ...emptyPlan("2026-12-07"), events: 3 }).ok).toBe(false);
  });
});
