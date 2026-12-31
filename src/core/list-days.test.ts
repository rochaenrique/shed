import { describe, expect, it } from "vitest";
import { offeredHours } from "./compile";
import { clearDayKind, kindOn, setDayKind, setOver } from "./day-kind";
import { EXAMPLES, emptyPlan } from "./examples";
import { entry, UNSURE, type LogEntry } from "./log";
import { parsePlanText, planToText } from "./plan-text";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput, type Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();
const D = "2026-12-07"; // Monday
const NEXT = "2026-12-08";
let n = 0;
const newId = () => `k${++n}`;
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
function plan(work: Work[], more: Partial<PlanInput> = {}): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.work = work;
  return Object.assign(p, more);
}
const list = (date: string, hours?: number, more = {}) => ({ id: `d${date}`, from: date, to: date, kind: "list" as const, ...(hours !== undefined && { hours }), ...more });
const log = (workId: string, minutes: number, extra: Partial<Extract<LogEntry, { kind: "checkin" }>> = {}): LogEntry =>
  entry({ kind: "checkin", workId, date: D, hours: minutes / 60, block: `s:${workId}`, free: true, outcome: "partial", ...extra });
const run = (p: PlanInput, l: LogEntry[] = [], minute = 18 * 60) => schedule(p, solver, l, { now: { date: D, minute } });
const sum = (xs: { hours: number }[] | undefined) => (xs ?? []).reduce((s, x) => s + x.hours, 0);

describe("which kind a day is", () => {
  it("the day's own switch wins over its routine, and that over the plan's usual kind", () => {
    const p = plan([], { dayKind: "timeline", routines: [{ id: "h", name: "Holiday", dayKind: "list" }], ranges: [{ id: "g", routine: "h", from: NEXT, to: "2026-12-10" }], dayKinds: [{ id: "x", from: "2026-12-09", to: "2026-12-09", kind: "timeline" }] });
    expect(kindOn(p, D)).toEqual({ kind: "timeline", by: "plan" });
    expect(kindOn(p, NEXT)).toEqual({ kind: "list", by: "routine" });
    expect(kindOn(p, "2026-12-09")).toEqual({ kind: "timeline", by: "day" });
  });

  it("switching a day inside a range cuts the range, days in a row that say the same are one line, and it goes back", () => {
    const p = plan([], { dayKinds: [{ id: "r", from: D, to: "2026-12-11", kind: "list", hours: 4 }] });
    setDayKind(p, ["2026-12-09"], "list", () => 2, newId);
    expect(p.dayKinds!.map((k) => [k.from, k.to, k.hours])).toEqual([[D, NEXT, 4], ["2026-12-09", "2026-12-09", 2], ["2026-12-10", "2026-12-11", 4]]);
    expect(new Set(p.dayKinds!.map((k) => k.id)).size).toBe(3);
    // back to a Timeline day: its hours are kept for the next time
    setDayKind(p, ["2026-12-09"], "timeline", undefined, newId);
    expect(kindOn(p, "2026-12-09")).toEqual({ kind: "timeline", by: "day", hours: 2 });
    setDayKind(p, ["2026-12-09"], "list", undefined, newId);
    expect(kindOn(p, "2026-12-09").hours).toBe(2);
    setDayKind(p, ["2026-12-12", "2026-12-13"], "list", () => 3, newId);
    expect(p.dayKinds!.at(-1)).toMatchObject({ from: "2026-12-12", to: "2026-12-13", hours: 3 });
    clearDayKind(p, [D, NEXT, "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"], newId);
    expect(p.dayKinds).toBeUndefined();
  });

  it("offers what the day would have had for work", () => {
    const p = plan([], { events: [{ id: "m", title: "Meeting", category: "", start: "10:00", end: "12:00", weekdays: [0] }] });
    p.capacity.weekGrid = p.capacity.weekday.map(() => "0".repeat(18) + "1".repeat(16) + "0".repeat(14));
    expect(offeredHours(PlanInputSchema.parse(p), D)).toBe(6);
  });
});

describe("a List day's hours", () => {
  it("3h at 18:00 are 3h, with no clock times; 1h worked leaves 2h, and 5 minutes round what's left up", async () => {
    const p = plan([w("a", 6), w("b", 6)], { dayKinds: [list(D, 3)] });
    const day = (await run(p)).days[0];
    expect(day).toMatchObject({ sessions: [], windows: [], listHours: { of: 3, worked: 0, left: 3, typed: true } });
    expect(sum(day.list)).toBe(3);
    const s = (await run(p, [log("a", 60)])).days[0];
    expect(s.listHours).toMatchObject({ worked: 1, left: 2 });
    expect(sum(s.list)).toBeCloseTo(3);
    expect(s.list!.find((x) => x.done)!.done).toBe(1);
    const five = (await run(p, [log("a", 65)])).days[0];
    expect(five.listHours!.left).toBe(2);
    expect(sum(five.list!.map((x) => ({ hours: x.hours - x.done })))).toBeCloseTo(2);
    // more than the hours: nothing is planned
    expect((await run(p, [log("a", 240)])).days[0].listHours).toMatchObject({ worked: 4, left: 0 });
  });

  it("time on two tasks at once counts once for the day, and time not sure on what counts too", async () => {
    const p = plan([w("a", 6), w("b", 6)], { dayKinds: [list(D, 3)] });
    const s = await run(p, [log("a", 60), log("b", 60, { also: 1 }), log(UNSURE, 30)]);
    expect(s.days[0].listHours).toEqual({ of: 3, worked: 1.5, left: 1.5, typed: true });
    expect(sum(s.days[0].list!.map((x) => ({ hours: x.hours - x.done })))).toBeCloseTo(1.5);
    expect(s.issues.filter((i) => i.message.includes("log entries"))).toEqual([]);
  });

  it("without hours typed it has what its week gives; the painted week and events take nothing, unless they take time", async () => {
    const ev = { title: "Lunch", category: "", start: "10:00", end: "12:00", weekdays: [0, 1] };
    const p = plan([w("a", 40)], { dayKind: "list", events: [{ id: "l", ...ev }, { id: "m", ...ev, title: "Standup", takes: 30 }, { id: "n", ...ev, title: "Workshop", takes: "all" }] });
    p.capacity.workCap = [6, null, null, null, null, null, null];
    p.eventChanges = [{ id: "c", eventId: "n", date: NEXT, takes: "none" }];
    const s = await run(p, [], 0);
    expect(s.days[0].listHours!.of).toBe(3.5);
    expect(s.days[1].listHours!.of).toBe(7.5);
  });

  it("the buffer applies, and what was kept beyond the hours is on top", async () => {
    const p = plan([w("a", 40)], { dayKinds: [list(D, 3)] });
    p.modifiers.buffer = 0.1;
    expect(sum((await run(p)).days[0].list)).toBe(2.5);
    setOver(p, D, 1, newId);
    expect(p.dayKinds).toMatchObject([{ hours: 3, over: 1 }]);
    expect((await run(p)).days[0].listHours!.of).toBeCloseTo(3.7);
    expect(sum((await run(p)).days[0].list)).toBe(3.5);
  });

  it("a time you set keeps its time and counts towards the hours; a deadline's time doesn't cut the day", async () => {
    const p = plan([w("a", 6), w("call", 1), w("due", 2, { deadline: D, deadlineTime: "23:00" })], { dayKinds: [list(D, 4)] });
    p.locks = [{ workId: "call", date: D, hours: 1, start: "15:00" }];
    const s = await run(p, [], 9 * 60);
    const of = (id: string) => s.days[0].list!.find((x) => s.buckets[x.bucketIndex].id === id);
    expect(s.days[0].sessions).toEqual([{ bucketIndex: 1, start: 15, duration: 1, pinned: true }]);
    expect(of("call")).toMatchObject({ at: 900, hours: 1 });
    expect(of("due")).toMatchObject({ hours: 2, by: 23 * 60 });
    expect(sum(s.days[0].list)).toBe(4);
  });

  it("says what must be done today: what the days after can't hold, and what that waits for", async () => {
    const p = plan([w("x", 4), w("late", 9, { deadline: NEXT }), w("first", 1), w("free", 5)], { dayKind: "list", dayKinds: [list(D, 4), list(NEXT, 8)] });
    p.work[1].after = ["first"];
    const s = await run(p);
    const must = s.days[0].list!.filter((x) => x.must).map((x) => s.buckets[x.bucketIndex].id).sort();
    expect(must).toEqual(["first", "late"]);
  });

  it("must be done today too: the part of a task that something due soon waits for", async () => {
    const p = plan([w("late", 6, { deadline: NEXT, after: ["first"], afterPart: { first: { hours: 4 } } }), w("first", 9), w("free", 5)], { dayKind: "list", dayKinds: [list(D, 4), list(NEXT, 8)] });
    const must = (s: Awaited<ReturnType<typeof run>>) => s.days[0].list!.filter((x) => x.must).map((x) => s.buckets[x.bucketIndex].id);
    expect(must(await run(p))).toEqual(["first"]);
    p.work[0].afterPart = { first: { hours: 1 } };
    expect(must(await run(p))).toEqual([]);
  });

  it("0h plans nothing", async () => {
    expect((await run(plan([w("a", 6)], { dayKinds: [list(D, 0)] }))).days[0]).toMatchObject({ list: [], listHours: { of: 0, left: 0 } });
  });
});

describe("the text, and plans without a List day", () => {
  it("a plan mixing both kinds loads back from its text", () => {
    const p = PlanInputSchema.parse(
      plan([w("a", 6)], {
        dayKind: "list",
        keepHours: true,
        dayKinds: [list(D, 3, { over: 1 }), { id: "z", from: NEXT, to: "2026-12-10", kind: "timeline", hours: 2.5 }],
        routines: [{ id: "h", name: "Holiday", dayKind: "timeline" }],
        ranges: [{ id: "g", routine: "h", from: NEXT, to: "2026-12-10" }],
        events: [{ id: "m", title: "Standup", category: "", start: "10:00", end: "12:00", weekdays: [0, 1], takes: 30 }, { id: "n", title: "Workshop", category: "", start: "10:00", end: "12:00", weekdays: [0, 1], takes: "all" }, { id: "o", title: "Lunch", category: "", start: "13:00", end: "14:00", weekdays: [0], takesNothing: true }],
        eventChanges: [{ id: "c", eventId: "n", date: NEXT, takes: "none" }, { id: "c2", eventId: "m", date: NEXT, start: "11:00", takes: 45 }],
        dayOrders: [{ date: D, first: ["a"] }],
      }),
    );
    const text = planToText(p);
    expect(text).toContain("# days\nusually list\nkeep to the hours\n2026-12-07 list 3h, 1h over\n2026-12-08..2026-12-10 timeline 2h30");
    const back = parsePlanText(text, { base: p, palette: ["#fff"], newId });
    expect(back.ok, back.ok ? "" : back.errors.join("; ")).toBe(true);
    expect(back.ok && PlanInputSchema.parse(back.value)).toEqual(p);
    const bad = parsePlanText("# plan\ndates: 2026-12-07 to 2026-12-13\n# days\n2026-12-07 lst 3h\n", { palette: ["#fff"], newId });
    expect(!bad.ok && bad.errors[0]).toMatch(/^Line 4: expected "2026-12-24 list 3h"/);
  });

  it("no example says a word about it", async () => {
    for (const ex of EXAMPLES.filter((x) => x.id !== "holiday")) expect(planToText(ex.make(D))).not.toMatch(/^# days|takes /m);
    const s = await run(plan([w("a", 6)]));
    expect(s.days.every((d) => !("list" in d) && !("listHours" in d))).toBe(true);
  });
});

it("puts the most important work on a List day, not whatever fits", async () => {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [4, 4, 4, 4, 4, 0, 0];
  p.dayKind = "list";
  const w = (id: string, hours: number, extra: object = {}) => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed" as const, hours }, ...extra });
  p.work = [w("low", 15, { priority: 0.5 }), w("mid", 6), w("high", 6, { priority: 2 }), w("must", 1, { essential: true, priority: 0.1 }), w("late", 2, { priority: 0.1, deadline: "2026-12-07" })];
  const s = await schedule(p, createNodeSolver());
  const on = (d: number) => Object.fromEntries(s.days[d].list!.map((t) => [s.buckets[t.bucketIndex].id, t.hours]));
  // the deadline holds, whatever its priority; then must-do, then priority
  expect(on(0)).toEqual({ late: 2, must: 1, high: 1 });
  expect(on(1)).toEqual({ high: 4 });
  expect(on(2)).toEqual({ high: 1, mid: 3 });
  // nothing lost
  for (const b of s.buckets) expect(s.alloc[s.buckets.indexOf(b)].reduce((a, h) => a + h, 0)).toBeCloseTo(b.demand);
});
