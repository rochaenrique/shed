import { describe, expect, it } from "vitest";
import { APP_COARSE } from "./coarse";
import { emptyPlan } from "./examples";
import { entry, type LogEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { letOverlap, waitingGroups } from "./waiting";

const TODAY = "2026-12-16";
const now = { date: TODAY, minute: 0 };
const solver = createNodeSolver();

// a weekly group in order (prep, then the session), from Mon Dec 7; today is Wed Dec 16
const plan = (end = "2027-01-03"): PlanInput => {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = end;
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  delete p.capacity.weekGrid;
  p.work = [
    { id: "m", name: "Mentoring", color: "#888", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, inOrder: true },
    { id: "prep", name: "Prep", color: "#888", parent: "m", demand: { kind: "fixed", hours: 1 } },
    { id: "session", name: "Session", color: "#888", parent: "m", demand: { kind: "fixed", hours: 1 } },
  ];
  return p;
};
const waiting = async (p: PlanInput, log: LogEntry[] = []) => waitingGroups(p, await schedule(p, solver, log, { now }), TODAY);
const done = (id: string) => entry({ kind: "done", workId: id, date: "2026-12-10" });

describe("a repeating group waiting on a missed occurrence", () => {
  it("says which one, how many wait and their hours; overlap lets them go on", async () => {
    const p = plan();
    expect(await waiting(p)).toEqual([{ id: "m", name: "Mentoring", missed: "2026-12-07", held: 3, hours: 6 }]);
    letOverlap(p, ["m"]);
    expect(p.work[0].overlap).toBe(true);
    const s = await schedule(p, solver, [], { now });
    expect(waitingGroups(p, s, TODAY)).toEqual([]);
    // the later weeks get their time; the missed one stays missed
    expect(s.buckets.filter((b) => b.shortfall >= 0.25).map((b) => b.id).sort()).toEqual(["prep@2026-12-07", "session@2026-12-07"]);
  }, 30_000);

  it("half done is still missed; done or removed isn't", async () => {
    expect((await waiting(plan(), [done("prep@2026-12-07")]))[0]).toMatchObject({ missed: "2026-12-07", held: 3 });
    expect(await waiting(plan(), [done("prep@2026-12-07"), done("session@2026-12-07")])).toEqual([]);
    expect(await waiting({ ...plan(), dismissed: ["m@2026-12-07"] })).toEqual([]);
  }, 30_000);

  it("not a group in any order", async () => {
    const p = plan();
    delete p.work[0].inOrder;
    expect(await waiting(p)).toEqual([]);
    letOverlap(p, ["m"]);
    expect(p.work[0].overlap).toBeUndefined();
  }, 30_000);

  it("counts far occurrences that are summed", async () => {
    const p = plan("2027-06-30");
    const s = await schedule(p, solver, [], { now, coarse: { ...APP_COARSE, relaxFix: false } });
    expect(s.buckets.some((b) => b.summed)).toBe(true);
    // every Monday from Dec 14 to Jun 28
    expect(waitingGroups(p, s, TODAY)).toMatchObject([{ id: "m", held: 29, hours: 58 }]);
  }, 60_000);
});
