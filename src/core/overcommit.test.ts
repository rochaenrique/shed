import { describe, expect, it } from "vitest";
import { overloadExample, studentExample } from "./examples";
import { applyFix } from "./overcommit";
import { schedule } from "./schedule";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();
const START = "2026-12-07"; // a Monday

describe("overcommit summary", () => {
  it("is null when everything fits", async () => {
    const s = await schedule({ ...studentExample(START), work: [] }, solver);
    expect(s.overcommit).toBeNull();
  });

  it("totals the shortfall, groups it by top-level work and folds per-item errors", async () => {
    const s = await schedule(overloadExample(START), solver);
    const oc = s.overcommit!;
    expect(oc).not.toBeNull();
    const short = s.buckets.reduce((a, b) => a + b.shortfall, 0);
    expect(oc.total).toBeCloseTo(short, 5);
    expect(oc.total).toBeGreaterThan(1);
    // groups are top-level work, largest first
    for (const g of oc.groups) expect(["exam", "report", "side", "chores"]).toContain(g.id);
    for (let i = 1; i < oc.groups.length; i++) expect(oc.groups[i - 1].short).toBeGreaterThanOrEqual(oc.groups[i].short);
    // essential chores are never the cut
    expect(oc.groups.find((g) => g.id === "chores")).toBeUndefined();
    // per-item shortfall errors are folded under the summary
    expect(s.issues.filter((i) => i.message.includes(" short of ") && !i.folded)).toEqual([]);
    expect(oc.suggestions.length).toBeGreaterThan(0);
    expect(oc.suggestions.length).toBeLessThanOrEqual(3);
  });

  it("each suggested fix reduces the shortfall when applied", async () => {
    const plan = overloadExample(START);
    const s = await schedule(plan, solver);
    for (const sg of s.overcommit!.suggestions) {
      const next = structuredClone(plan);
      applyFix(next, sg.fix);
      const after = await schedule(next, solver);
      const before = s.overcommit!.total;
      expect(after.overcommit?.total ?? 0, sg.text).toBeLessThan(before - 0.2);
    }
  });

  it("suggests lowering the lowest-priority non-essential weekly rate", async () => {
    const s = await schedule(overloadExample(START), solver);
    const rate = s.overcommit!.suggestions.find((x) => x.fix.kind === "setRate");
    expect(rate?.fix).toMatchObject({ workId: "side" });
    expect(rate?.text).toMatch(/^Side project 6h → .*\/week saves/);
  });
});

describe("overcommit: timing only", () => {
  it("suggests moving a deadline when only an early deadline doesn't fit", async () => {
    const plan = overloadExample(START);
    // plenty of time overall, but the exam week is tight
    plan.work = plan.work.filter((w) => w.id !== "side" && w.id !== "report");
    plan.work.push({ id: "essay", name: "Essay", color: "#888", deadline: "2026-12-09", priority: 0.5, demand: { kind: "fixed", hours: 12 } });
    plan.capacity.weekday = [3, 3, 3, 3, 3, 8, 8];
    const s = await schedule(plan, solver);
    const mv = s.overcommit?.suggestions.find((x) => x.fix.kind === "moveDeadline");
    expect(mv?.fix).toMatchObject({ workId: "essay", date: plan.horizon.end });
    const next = structuredClone(plan);
    applyFix(next, mv!.fix);
    expect((await schedule(next, solver)).overcommit?.total ?? 0).toBeLessThan(s.overcommit!.total);
  });
});
