import { describe, expect, it } from "vitest";
import { addDays, dateRange } from "./dates";
import { emptyPlan } from "./examples";
import { insights, type InsightNow } from "./insights";
import { byWeeks, moreInsights } from "./insights-more";
import type { LogEntry, NewEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

// Monday, five weeks into the plan
const START = "2026-11-30";
const NOW: InsightNow = { date: "2027-01-04", minute: 12 * 60 };
const RANGE = { from: START, to: "2027-01-10" };
const at = (date: string, minute = 0) => new Date(`${date}T00:00:00`).getTime() + minute * 60_000;

const task = (id: string, name: string, more: object = {}) => ({ id, name, color: "#4488cc", demand: { kind: "fixed" as const, hours: 10 }, ...more });
const plan = (): PlanInput => {
  const p = emptyPlan(START);
  p.horizon = { start: START, end: "2027-01-31" };
  p.work = [task("sd", "SD", { demand: { kind: "fixed", hours: 0 } }), task("essay", "Essay", { parent: "sd" }), task("lab", "Lab", { parent: "sd" }), task("cv", "CV")] as PlanInput["work"];
  p.events = [{ id: "dinner", title: "Dinner", category: "meal", start: "20:00", end: "21:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }] as PlanInput["events"];
  return p;
};
let n = 0;
const log = (e: NewEntry): LogEntry => ({ id: `e${++n}`, at: ++n, ...e }) as LogEntry;
const check = (workId: string, date: string, block: string, hours: number, more: object = {}) => log({ kind: "checkin", workId, date, block, hours, outcome: "done", ...more } as NewEntry);
const more = (p: PlanInput, l: LogEntry[], o: { sched?: Awaited<ReturnType<typeof schedule>>; range?: typeof RANGE; versions?: { at: number; inputs: PlanInput }[] } = {}) => {
  const range = o.range ?? RANGE;
  const x = insights(p, o.sched ?? null, l, range, NOW, { versions: o.versions });
  return moreInsights({ input: p, sched: o.sched ?? null, log: l, range, now: NOW, x, versions: o.versions });
};

describe("when the work happens", () => {
  it("each hour once, by weekday and time, with late days, the longest stretch and days with nothing", () => {
    const TUE = "2026-12-01";
    const l = [
      check("essay", TUE, "09:00", 1.5),
      // at the same time as the essay for half an hour: that is one half hour of the day
      check("lab", TUE, "10:00", 1, { also: 0.5 }),
      check("lab", TUE, "s:1", 1, { from: "22:30" }),
      check("cv", "2026-12-02", "day", 2),
    ];
    const { load } = more(plan(), l, { range: { from: START, to: "2026-12-06" } });
    expect(load.hours[1].map((h, i) => [i, h]).filter(([, h]) => h)).toEqual([[9, 1], [10, 1], [22, 0.5], [23, 0.5]]);
    expect(load.late).toEqual([TUE]);
    expect(load.stretch).toEqual({ date: TUE, from: 540, to: 660 });
    expect(load.untimed).toBe(2);
    expect(load.empty).toEqual([START, "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(load.most).toMatchObject({ date: TUE, done: 3 });
    expect(load.average).toBe(2.5);
    expect(load.focus).toMatchObject({ blocks: 3, areas: 1 });
    expect(load.byDay).toHaveLength(7);
  });

  it("a range over two weeks has no row per day", () => expect(more(plan(), []).load.byDay).toBeNull());
});

describe("the time ahead", () => {
  it("is the plan's hours without a task, by part of the day, and adds up", async () => {
    const p = plan();
    const sched = await schedule(p, createNodeSolver(), [], { now: NOW });
    const { ahead } = more(p, [], { sched });
    expect(ahead![0].date).toBe(NOW.date);
    for (const d of ahead!.slice(1)) {
      const day = sched.days.find((x) => x.date === d.date)!;
      expect(d.free).toBeCloseTo(day.capacity - day.allocated, 5);
      expect(d.parts!.morning + d.parts!.afternoon + d.parts!.evening).toBeCloseTo(d.free, 5);
    }
    expect(byWeeks(ahead!)[0].days).toHaveLength(7);
    expect(more(p, []).ahead).toBeNull();
  });
});

describe("what holds work up", () => {
  it("the chain a task waits for, with what was skipped in it and since when", () => {
    const old = plan();
    const p = plan();
    p.work = p.work.map((w) => (w.id === "cv" ? { ...w, after: ["lab"] } : w.id === "lab" ? { ...w, after: ["essay"] } : w));
    p.work.push(task("idea", "Idea", { status: "inbox" }) as PlanInput["work"][number]);
    const l = [check("essay", "2026-12-01", "09:00", 0, { outcome: "skipped" }), check("essay", "2026-12-02", "09:00", 0, { outcome: "skipped" })];
    const versions = [{ at: at("2026-12-01"), inputs: old }, { at: at("2026-12-20", 60), inputs: p }, { at: at("2027-01-02", 60), inputs: p }];
    const { holding } = more(p, l, { versions });
    expect(holding.waiting.find((w) => w.workId === "cv")).toMatchObject({ since: "2026-12-20", chain: [{ workId: "lab", skipped: 0 }, { workId: "essay", skipped: 2 }] });
    expect(holding.inbox).toEqual([{ workId: "idea", name: "Idea", since: "2026-12-20" }]);
    // the last of the chain done: only what waits for something still open is listed
    const done = more(p, [...l, log({ kind: "done", workId: "essay", date: "2027-01-03" })], { versions }).holding;
    expect(done.waiting.map((w) => w.workId)).toEqual(["cv"]);
  });

  it("tasks two re-plans moved", () => {
    const accept = (from: string, date: string) => log({ kind: "accept", from, to: "2027-01-31", alloc: [{ workId: "essay", date, hours: 2 }] } as NewEntry);
    const { holding } = more(plan(), [accept("2026-12-01", "2026-12-10"), accept("2026-12-02", "2026-12-11"), accept("2026-12-03", "2026-12-14")]);
    expect(holding.drifting).toEqual([{ workId: "essay", name: "Essay", times: 2, hours: 4 }]);
  });
});

describe("how the routine holds", () => {
  it("counts what each day's change was, and the usual shift", () => {
    const p = plan();
    const days = dateRange("2026-12-01", "2026-12-07");
    const ch = (i: number, more: object) => ({ id: `c${i}`, eventId: "dinner", date: days[i], ...more });
    p.eventChanges = [ch(0, { start: "20:30", end: "21:30" }), ch(1, { start: "21:00", end: "22:00" }), ch(2, { start: "20:45", end: "21:45" }), ch(3, { cancel: true }), ch(4, { end: "20:30" }), ch(5, { free: "20:00" })] as PlanInput["eventChanges"];
    const later = structuredClone(p);
    later.events[0].start = "19:45";
    const { routine } = more(p, [], { range: { from: days[0], to: days[6] }, versions: [{ at: at("2026-11-30"), inputs: later }, { at: at("2026-12-03", 60), inputs: p }] });
    expect(routine).toMatchObject([{ title: "Dinner", due: 7, asSet: 1, moved: days.slice(0, 3), shift: 45, cancelled: [days[3]], shorter: [days[4]], during: [days[5]], otherDay: 0, edited: 1 }]);
  });
});

describe("what gets done, and what gets skipped", () => {
  const days = dateRange(START, addDays(START, 27));
  // a block at 09:00 always done, one at 21:30 skipped two times in three
  const month = (ds: string[]) => [
    log({ kind: "accept", from: START, to: "2027-01-31", alloc: ds.flatMap((date) => [{ workId: "essay", date, hours: 1, start: "09:00" }, { workId: "cv", date, hours: 1, start: "21:30" }]) } as NewEntry),
    ...ds.flatMap((date, i) => [check("essay", date, "09:00", 1, { at: at(date, 10 * 60 + 20) }), i % 3 ? check("cv", date, "21:30", 0, { outcome: "skipped", until: "22:30" }) : check("cv", date, "21:30", 1, { at: at(date, 22 * 60 + 50) })]),
  ];
  it("finds the kinds of block that are skipped more, with the counts", () => {
    const { habits } = more(plan(), month(days));
    expect(habits).toMatchObject({ blocks: 56, days: 28, enough: true });
    expect(habits.groups.time.map((r) => [r.name, r.blocks, r.went.skipped])).toEqual([["before 12:00", 28, 0], ["after 21:00", 28, 18]]);
    expect(habits.findings).toContainEqual({ kind: "time", name: "after 21:00", what: "skipped", part: 18, of: 28, restPart: 0, restOf: 28 });
    expect(habits.ticking).toMatchObject({ after: 20, early: 0, never: 0, of: 56 });
  });
  it("says nothing with under three weeks of days", () => {
    const { habits } = more(plan(), month(days.slice(0, 10)));
    expect(habits).toMatchObject({ enough: false, findings: [], days: 10 });
  });
});

describe("estimates and pace", () => {
  it("what finished tasks took, and when each project would be done at this pace", async () => {
    const p = plan();
    p.work.find((w) => w.id === "essay")!.deadline = "2027-01-20";
    p.work.find((w) => w.id === "cv")!.deadline = "2026-12-22";
    const l = [
      check("cv", "2026-12-10", "09:00", 10),
      check("cv", "2026-12-22", "09:00", 5),
      log({ kind: "done", workId: "cv", date: "2026-12-22" }),
      // 7h in the last two weeks: 3h30 a week, with 13h of SD left
      check("lab", "2026-12-28", "09:00", 7),
    ];
    const sched = await schedule(p, createNodeSolver(), l, { now: NOW });
    const m = more(p, l, { sched });
    expect(m.finished).toMatchObject([{ id: "cv", estimate: 10, logged: 15 }]);
    expect(m.lastMinute).toMatchObject({ hours: 15, last: 5 });
    const sd = m.forecasts.find((f) => f.id === "sd")!;
    expect(sd).toMatchObject({ left: 13, due: "2027-01-20" });
    expect(sd.pace).toBeCloseTo(3.5, 5);
    expect(sd.finishes).toBe(addDays(NOW.date, 26));
  });

  it("hours set and worked by weekday", () => {
    const p = plan();
    p.capacity.weekday = [4, 4, 4, 4, 4, 0, 0];
    p.events = [];
    const { weekdays } = more(p, [check("cv", START, "09:00", 2), check("cv", "2026-12-07", "09:00", 4)], { range: { from: START, to: "2026-12-13" } });
    expect(weekdays[0]).toEqual({ weekday: 0, days: 2, set: 4, worked: 3 });
    expect(weekdays[6]).toMatchObject({ set: 0, worked: 0 });
  });
});

describe("keeping the plan up", () => {
  it("accepts by day and time, and the inbox from the versions", () => {
    const p = plan();
    const withIdea = { ...p, work: [...p.work, task("idea", "Idea", { status: "inbox" })] as PlanInput["work"] };
    const accept = (date: string, minute: number) => log({ kind: "accept", from: date, alloc: [], at: at(date, minute) } as unknown as NewEntry);
    const { upkeep } = more(p, [accept("2026-12-01", 600), accept("2026-12-01", 660), accept("2026-12-02", 1200)], { versions: [{ at: at("2026-12-01"), inputs: p }, { at: at("2026-12-02"), inputs: withIdea }, { at: at("2026-12-05"), inputs: p }] });
    expect(upkeep).toMatchObject({ accepts: 3, busiest: { date: "2026-12-01", times: 2 }, when: { part: "morning", times: 2 }, inbox: { in: 1, out: 1, days: 3 } });
  });
});
