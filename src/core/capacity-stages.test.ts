import { describe, expect, it } from "vitest";
import { capacityStages, STAGE_STEPS, STEP_KEYS, type CapacityStages } from "./capacity-stages";
import { APP_COARSE } from "./coarse";
import { EXAMPLES, emptyPlan } from "./examples";
import longRun from "./fixtures/long-run.json";
import realRun from "./fixtures/real-run.json";
import { viewLog, type LogEntry } from "./log";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();
// Mon Dec 7; the plan runs two weeks
const MON = "2026-12-07";
const WEEK = { from: MON, to: "2026-12-13" };
const named = (x: PlanInput) => (id: string) => ({ name: x.work.find((w) => w.id === id)?.name ?? "Deleted task" });
const cells = (from: number, to: number) => Array.from({ length: 48 }, (_, i) => (i >= from * 2 && i < to * 2 ? "1" : "0")).join("");

/** 09:00–17:00 on weekdays, a class on Mon and Wed, and tasks of each sort */
const plan = (): PlanInput => {
  const p = emptyPlan(MON);
  p.horizon = { start: MON, end: "2026-12-20" };
  p.capacity = { ...p.capacity, weekday: [8, 8, 8, 8, 8, 0, 0], weekGrid: [0, 1, 2, 3, 4, 5, 6].map((d) => (d < 5 ? cells(9, 17) : cells(0, 0))) };
  p.modifiers = { ...p.modifiers, buffer: 0 };
  p.events = [
    { id: "cls", title: "Calculus", category: "class", start: "10:00", end: "12:00", weekdays: [0, 2] },
    { id: "gym", title: "Gym", category: "sport", start: "18:00", end: "19:00", weekdays: [1] },
    { id: "dent", title: "Dentist", category: "", start: "09:00", end: "10:30", date: "2026-12-08" },
  ] as PlanInput["events"];
  p.work = [
    { id: "essay", name: "Essay", color: "#48c", demand: { kind: "fixed", hours: 6 }, deadline: "2026-12-10", priority: 1 },
    { id: "call", name: "Call", color: "#48c", demand: { kind: "fixed", hours: 1 }, priority: 1 },
    { id: "read", name: "Reading", color: "#48c", demand: { kind: "fixed", hours: 5 }, priority: 1 },
  ] as PlanInput["work"];
  p.locks = [{ workId: "call", date: "2026-12-09", hours: 1, start: "14:00" }] as PlanInput["locks"];
  return p;
};
const whole = (p: PlanInput) => ({ from: p.horizon.start, to: p.horizon.end });
const at = (x: CapacityStages, k: string) => x.stages.find((s) => s.key === k)!.hours;
const step = (x: CapacityStages, k: string) => x.steps.find((s) => s.key === k);

/** Whatever the plan: each stage is the one before it with its steps, for the whole and for every row, down to what is free. */
function adds(x: CapacityStages, sched: Awaited<ReturnType<typeof schedule>>) {
  let left = x.set;
  for (const s of x.stages) {
    left += STAGE_STEPS[s.key].reduce((t, k) => t + (step(x, k)?.hours ?? 0), 0);
    expect(s.hours).toBeCloseTo(left, 6);
  }
  const free = sched.days.filter((d) => d.date >= x.dates!.from && d.date <= x.dates!.to && !d.frozen).reduce((s, d) => s + Math.max(0, d.capacity - d.allocated), 0);
  expect(at(x, "free")).toBeCloseTo(free, 6);
  for (const s of x.steps) expect(s.parts.reduce((t, p) => t + p.hours, 0), s.key).toBeCloseTo(s.hours, 1);
  for (const p of x.periods) {
    expect(p.set + STEP_KEYS.reduce((t, k) => t + p.steps[k], 0)).toBeCloseTo(p.free, 6);
    for (const d of p.days) expect(d.set + STEP_KEYS.reduce((t, k) => t + d.steps[k], 0), d.date).toBeCloseTo(d.free, 6);
  }
}

describe("capacity by planning stage", () => {
  it("each stage, with what took the time", async () => {
    const p = plan();
    const sched = await schedule(p, solver);
    const x = capacityStages(p, sched, WEEK, MON, [], named(p))!;
    expect(x.dates).toEqual(WEEK);
    // 5 days of 8h; the class takes 2h on two of them, and the gym is after hours
    expect(x.set).toBe(40);
    expect(at(x, "routine")).toBe(36);
    expect(step(x, "repeating")!.parts).toEqual([{ name: "Calculus", hours: -4, dates: [MON, "2026-12-09"] }]);
    // the dentist takes 1h30
    expect(at(x, "around")).toBe(34.5);
    expect(step(x, "oneOff")!.parts).toEqual([{ name: "Dentist", hours: -1.5, dates: ["2026-12-08"] }]);
    expect(at(x, "fixed")).toBe(33.5);
    expect(step(x, "fixed")!.parts).toEqual([{ workId: "call", name: "Call", hours: -1, dates: ["2026-12-09"] }]);
    expect(at(x, "due")).toBe(27.5);
    expect(step(x, "due")!.parts).toMatchObject([{ workId: "essay", hours: -6 }]);
    adds(x, sched);
  });

  it("a holiday gives a class's time back, and a day changed by hand is named", async () => {
    const p = plan();
    p.holidays = [{ id: "h", from: "2026-12-09", to: "2026-12-09", categories: ["class"], label: "" }];
    p.capacity.exceptions = [{ id: "x", from: "2026-12-11", to: "2026-12-11", op: "set", value: 3, label: "Trip" }];
    const sched = await schedule(p, solver);
    const x = capacityStages(p, sched, WEEK, MON, [], named(p))!;
    expect(at(x, "routine")).toBe(36);
    expect(step(x, "oneOff")).toMatchObject({ hours: 0.5, parts: [{ name: "Calculus", hours: 2 }, { name: "Dentist", hours: -1.5 }] });
    expect(step(x, "changes")).toMatchObject({ hours: -5, parts: [{ name: "Trip", hours: -5, dates: ["2026-12-11"] }] });
    adds(x, sched);
  });

  it("a limit on work and work during an event: the parts still add up", async () => {
    const p = plan();
    p.capacity.workCap = [5, 5, 5, 5, 5, null, null];
    p.eventChanges = [{ id: "c", eventId: "cls", date: MON, free: "10:00" }] as PlanInput["eventChanges"];
    p.modifiers.buffer = 0.1;
    const sched = await schedule(p, solver);
    const x = capacityStages(p, sched, WEEK, MON, [], named(p))!;
    // 5h of work fit beside the class all the same
    expect([x.set, at(x, "routine")]).toEqual([25, 25]);
    expect(step(x, "repeating")!.parts.map((q) => q.name)).toEqual(["Calculus", "Of it, time you can work anyway"]);
    expect(step(x, "reserve")!.parts.map((q) => q.name)).toEqual(["The buffer"]);
    adds(x, sched);
  });

  it("today counts from now, and what is done today is neither planned nor free", async () => {
    const p = plan();
    p.replanFrom = "2026-12-08";
    const log = [{ id: "c", at: 1, kind: "checkin", workId: "essay", date: "2026-12-08", hours: 2, block: "10:30", outcome: "done" }] as LogEntry[];
    const sched = await schedule(p, solver, log, { now: { date: "2026-12-08", minute: 13 * 60 } });
    const x = capacityStages(p, sched, { from: "2026-12-08", to: "2026-12-08" }, "2026-12-08", viewLog(log).actuals, named(p))!;
    // 8h set, the dentist takes 1h30 and the morning is over: 4h until 17:00
    expect(x.set).toBe(8);
    expect(step(x, "gone")!.hours).toBe(-2.5);
    expect(at(x, "around")).toBe(4);
    adds(x, sched);
  });

  it("a time fixed outside the free hours adds itself", async () => {
    const p = plan();
    p.locks = [{ workId: "call", date: "2026-12-09", hours: 1, start: "20:00" }] as PlanInput["locks"];
    const sched = await schedule(p, solver);
    const x = capacityStages(p, sched, WEEK, MON, [], named(p))!;
    expect([step(x, "outside")!.hours, step(x, "fixed")!.hours, at(x, "fixed")]).toEqual([1, -1, 34.5]);
    adds(x, sched);
  });

  it("too much by a deadline: which one, and the hours free after it", async () => {
    const p = plan();
    p.work[0].demand = { kind: "fixed", hours: 40 };
    const sched = await schedule(p, solver);
    const x = capacityStages(p, sched, WEEK, MON, [], named(p))!;
    expect(x.bottleneck).toMatchObject({ kind: "short", date: "2026-12-10", next: "2026-12-11" });
    // 8h on Friday and 36h the week after, less what the other two still get there
    const later = sched.days.filter((d) => d.date > "2026-12-10").reduce((s, d) => s + d.capacity - d.allocated, 0);
    expect(x.bottleneck!.after).toBeCloseTo(later, 6);
    expect(later).toBeGreaterThan(30);
    // Mon to Thu have nothing left
    expect(x.periods.flatMap((q) => q.full)).toEqual([MON, "2026-12-08", "2026-12-09", "2026-12-10"]);
    adds(x, sched);
  });

  it("dates that are over have no hours ahead, and the bottleneck is still said", async () => {
    const p = plan();
    p.work[0].demand = { kind: "fixed", hours: 40 };
    const sched = await schedule(p, solver);
    const x = capacityStages(p, sched, { from: "2026-11-30", to: "2026-12-06" }, MON, [], named(p))!;
    expect(x).toMatchObject({ dates: null, periods: [], bottleneck: { date: "2026-12-10" } });
    expect(capacityStages(p, null, WEEK, MON, [], named(p))).toBeNull();
  });

  const start = "2026-12-07";
  it.each(EXAMPLES.map((e) => [e.label, e] as const))("adds up on the example %s", async (_, e) => {
    const p = e.make(start) as PlanInput;
    const sched = await schedule(p, solver);
    adds(capacityStages(p, sched, whole(p), start, [], named(p))!, sched);
  }, 30_000);

  it.each([["real", realRun], ["long", longRun]])("adds up on a long-used plan (%s), from the middle of a day", async (_, raw) => {
    const base = PlanInputSchema.parse(structuredClone(raw)) as PlanInput;
    const today = base.horizon.start;
    const p = { ...base, replanFrom: today };
    const sched = await schedule(p, solver, [], { now: { date: today, minute: 14 * 60 }, coarse: APP_COARSE });
    const x = capacityStages(p, sched, whole(p), today, [], named(p))!;
    expect(x.dates!.to).toBe(p.horizon.end);
    adds(x, sched);
    // Review works these out as it shows: once for the whole plan
    const t = performance.now();
    capacityStages(p, sched, whole(p), today, [], named(p));
    console.log("stages", _, p.horizon, Math.round(performance.now() - t), "ms");
  }, 60_000);
});
