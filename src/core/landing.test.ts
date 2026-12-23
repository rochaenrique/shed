import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { landing } from "./landing";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();
const MON = "2026-12-07";
const NOW = { date: MON, minute: 9 * 60 };
const task = (id: string, hours: number, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#48c", demand: { kind: "fixed", hours }, ...more });
const plan = (...work: Work[]): PlanInput => {
  const p = emptyPlan(MON);
  p.horizon = { start: MON, end: "2026-12-20" };
  p.modifiers = { ...p.modifiers, buffer: 0 };
  p.capacity = { ...p.capacity, weekday: [4, 4, 4, 4, 4, 0, 0] };
  return { ...p, work };
};
const land = async (p: PlanInput, id: string) => landing(p, await schedule(p, solver, [], { now: NOW }), id, MON);

describe("where a new task lands", () => {
  it("its first block, and how many more", async () => {
    expect(await land(plan(task("call", 1, { deadline: MON })), "call")).toEqual({ where: "today 09:00–10:00" });
    const long = await land(plan(task("essay", 12)), "essay");
    expect(long!.where).toMatch(/^\S+( \S+ \d+)? \d\d:\d\d–\d\d:\d\d, and \d+ more blocks?$/);
    expect(long!.warning).toBeUndefined();
  });

  it("a set time on another day says that day", async () => {
    expect(await land(plan(task("dentist", 1, { setTime: { date: "2026-12-11", start: "10:00" } })), "dentist")).toEqual({ where: "Fri Dec 11 10:00–11:00" });
  });

  it("warns when it doesn't fit before its deadline: a part of it, or all of it", async () => {
    // 4h today and 4h tomorrow for 11h
    const part = await land(plan(task("essay", 11, { deadline: "2026-12-08" })), "essay");
    expect(part!.warning).toBe("3h of it doesn't fit before Tue Dec 8.");
    expect(part!.where).toMatch(/^today /);
    const none = plan(task("call", 1, { deadline: "2026-12-12", start: "2026-12-12" }));
    expect(await land(none, "call")).toEqual({ warning: "It doesn't fit before Sat Dec 12." });
  });

  it("due after the plan ends, in the inbox, a reminder", async () => {
    expect((await land(plan(task("later", 1, { deadline: "2027-01-20", start: "2027-01-10" })), "later"))!.warning).toMatch(/^Not planned: .*after the plan ends Dec 20/);
    expect(await land(plan(task("idea", 1, { status: "inbox" })), "idea")).toEqual({ where: "in the inbox, planned once you sort it" });
    expect(await land(plan(task("pill", 0, { reminder: {}, start: MON })), "pill")).toBeNull();
  });

  it("a time today already gone is said, until the plan starts from now", async () => {
    const p = plan(task("call", 1, { deadline: MON }));
    const at = (x: PlanInput) => schedule(x, solver, [], { now: { date: MON, minute: 11 * 60 } }).then((s) => landing(x, s, "call", MON, 11 * 60));
    expect(await at(p)).toEqual({ where: "today 09:00–10:00", warning: "That time has begun: “Re-plan from now” finds it a later one." });
    expect(await at({ ...p, replanFrom: MON })).toEqual({ where: "today 11:00–12:00" });
  });

  it("a repeating one says its first time", async () => {
    expect((await land(plan(task("cards", 0.5, { repeat: { every: 1 } })), "cards"))!.where).toMatch(/^first today /);
  });

  it("says nothing from a plan made before it was added", async () => {
    const before = plan(task("essay", 2));
    const sched = await schedule(before, solver, [], { now: NOW });
    expect(landing({ ...before, work: [...before.work, task("new", 1)] }, sched, "new", MON)).toBeNull();
    expect(landing(before, null, "essay", MON)).toBeNull();
  });
});
