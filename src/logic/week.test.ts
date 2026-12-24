import { beforeAll, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { markGone, markLabel, markPlace, markScopes, marksText, followTo } from "./mark-label";
import { marksIn } from "./marks";
import { dayBand, deadlinesOf, finishesOf, paintDay, paintedDays, timelineDay, timelineHits } from "./timeline";
import { blockKey, holds, hoursOfWeek, plannedByWeek, replanIfToday, routinesOfWeek, weekBlocks, weekDays, weekEvents } from "./week";

const MON = "2026-12-07";
const TUE = "2026-12-08";
function plan(): PlanInput {
  const p = emptyPlan(MON);
  p.horizon.end = "2026-12-13";
  p.events = [{ id: "gym", title: "Gym", category: "sport", weekdays: [1], start: "06:30", end: "07:30" }] as PlanInput["events"];
  p.work = [
    { id: "proj", name: "Thesis", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "a", parent: "proj", name: "Essay", color: "#123456", deadline: "2026-12-10", demand: { kind: "fixed", hours: 3 } },
  ] as PlanInput["work"];
  p.markers = [{ id: "m", title: "Hand in", date: "2026-12-10", kind: "deadline", time: "12:00" }] as PlanInput["markers"];
  return p;
}
const inputs = plan();
let sched: Schedule;
beforeAll(async () => {
  const s = await schedule(inputs, await createNodeSolver());
  const at = s.buckets.findIndex((b) => b.id === "a");
  // the plan's own layout doesn't matter here: Tuesday, two back-to-back blocks and one after a gap
  const sessions = [{ bucketIndex: at, start: 9, duration: 1 }, { bucketIndex: at, start: 10, duration: 0.5 }, { bucketIndex: at, start: 21, duration: 1.5 }];
  sched = { ...s, days: s.days.map((d) => ({ ...d, allocated: d.date === TUE ? 3 : 0, sessions: d.date === TUE ? sessions : [] })), alloc: s.alloc.map((_, b) => s.days.map((d) => (b === at && d.date === TUE ? 3 : 0))) };
}, 20_000);

describe("the Week", () => {
  it("draws back-to-back blocks as one, found by any time in it", () => {
    const blocks = weekBlocks(sched, [], MON);
    expect(blocks.map((b) => [b.d, b.s.start, b.s.end, b.about])).toEqual([[TUE, 540, 630, "Essay: 09:00–10:30"], [TUE, 1260, 1350, "Essay: 21:00–22:30"]]);
    expect(holds(blocks[0].key, 630, blockKey(sched, "a", TUE, 600))).toBe(true);
    expect(holds(blocks[0].key, 630, blockKey(sched, "a", TUE, 630))).toBe(false);
  });

  it("reaches as early and as late as what is in it", () => {
    const [days, events] = [weekDays(inputs, sched, MON), weekEvents(inputs, MON)];
    expect(hoursOfWeek(sched, days, events)).toMatchObject({ top: 6 });
    expect(hoursOfWeek(sched, days, events).bottom).toBeGreaterThanOrEqual(23);
    expect(events.get(TUE)).toMatchObject([{ title: "Gym", about: "Gym 06:30–07:30" }]);
    expect(days[3]).toMatchObject({ date: "2026-12-10", hours: "0m", markers: [{ about: "Hand in 12:00", due: true }] });
    // out of the plan: no hours
    expect(weekDays(inputs, sched, "2026-12-14")[0].hours).toBeUndefined();
  });

  it("names routines only in a plan that has them on dates", () => {
    expect(routinesOfWeek(inputs, MON)).toBeNull();
    expect(routinesOfWeek({ ...inputs, routines: [{ id: "t", name: "Trip" }], ranges: [{ id: "r", routine: "t", from: TUE, to: TUE }] }, MON)).toBe("Default, Trip");
    expect(plannedByWeek(sched, MON)).toEqual([]);
  });

  it("a range set today plans the rest of today again", () => {
    const d = plan();
    replanIfToday(d, TUE, MON);
    expect(d.replanFrom).toBeUndefined();
    replanIfToday(d, MON, MON);
    expect(d.replanFrom).toBe(MON);
  });
});

describe("the Timeline", () => {
  it("a day says its tasks and hours; the search finds it by them, or by a deadline", () => {
    const label = sched.buckets.find((b) => b.id === "a")!.label;
    expect(timelineDay(sched, 1, [])).toMatchObject({ rough: false, parts: [{ id: "a", hours: 3, drawn: 3 }] });
    expect(timelineDay(sched, 1, []).about).toContain(`${label}: 3h`);
    expect(timelineHits(inputs, sched, "essay")).toEqual([1, 3]);
    expect(timelineHits(inputs, sched, "")).toEqual([]);
  });

  it("a far week's hours are shared over its days", () => {
    const c = { from: MON, to: "2026-12-13", first: 0, last: 6, hours: 14 };
    const flat = { ...sched, days: sched.days.map((d) => ({ ...d, capacity: 2 })) };
    const day = timelineDay(flat, 2, [{ c, items: sched.buckets.map(() => 7) }]);
    expect(day.far).toEqual({ from: MON, first: 0, note: "~14h this week" });
    expect(day.parts[0]).toMatchObject({ hours: 7, drawn: 1 });
  });

  it("deadlines are a task's own, or the plan's end for one at the top; finishes only before them", () => {
    expect([...deadlinesOf(inputs)].map(([d, l]) => [d, l.map((x) => x.id)])).toEqual([["2026-12-13", ["proj"]], ["2026-12-10", ["a"]]]);
    expect(finishesOf(null).size).toBe(0);
  });

  it("days are painted, painted over and erased, beside the changes already there", () => {
    const d = plan();
    d.capacity.exceptions = [{ id: "e", from: MON, to: MON, op: "add", value: 1, label: "" }] as PlanInput["capacity"]["exceptions"];
    paintDay(d, MON, 2);
    paintDay(d, MON, 0);
    expect(d.capacity.exceptions.map((e) => [e.id, e.value])).toEqual([["e", 1], [`paint-${MON}`, 0]]);
    expect([...paintedDays(d)]).toEqual([MON]);
    paintDay(d, MON, null);
    expect(d.capacity.exceptions.map((e) => e.id)).toEqual(["e"]);
  });

  it("only another routine than Default has a band", () => {
    const p = { ...inputs, routines: [{ id: "t", name: "Trip" }], ranges: [{ id: "r", routine: "t", from: TUE, to: TUE }] };
    expect(dayBand(p, MON)).toBeNull();
    expect(dayBand(p, TUE)).toMatchObject({ name: "Trip", about: "Follows Trip" });
  });
});

describe("what is marked, in words", () => {
  it("says the task, its blocks and what it can be widened to", () => {
    const target = { kind: "task" as const, id: "a" };
    expect(markLabel(inputs, sched, target)).toMatchObject({ name: "Essay", project: "Thesis", when: "due Dec 10" });
    const marks = marksIn(inputs, sched, target)!;
    expect(marksText(marks)).toBe("2 blocks, 3h");
    expect(markPlace(marks, { workId: "a", date: TUE, start: 1260, end: 1350 })).toBe(1);
    expect(markScopes(inputs, sched, "a").map((s) => s.label)).toEqual(["This task", "Whole project"]);
    expect(markGone(inputs, sched, target)).toBe(false);
    expect(markGone(inputs, sched, { kind: "task", id: "gone" })).toBe(true);
  });

  it("another repeat selected keeps every repeat shown", () => {
    expect(followTo(inputs, sched, "a@2026-12-09", { kind: "series", id: `a@${TUE}` })).toBeNull();
    expect(followTo(inputs, sched, "a", { kind: "series", id: `b@${TUE}` })).toEqual({ kind: "task", id: "a" });
  });
});
