import { describe, expect, it } from "vitest";
import { addDays, dateRange } from "./dates";
import { emptyPlan } from "./examples";
import type { LogEntry } from "./log";
import { presetRange, rangeReview, rangeTitle, rangeUnit, REVIEW_PRESETS, stepRange, weeklyReview } from "./review";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";

// a Wednesday; its week is Dec 7–13
const TODAY = "2026-12-09";
const HORIZON = { start: "2026-11-02", end: "2027-01-31" };

const plan = (): PlanInput => ({
  ...emptyPlan(HORIZON.start),
  horizon: HORIZON,
  markers: [
    { id: "m1", title: "Exam", date: "2026-12-15", kind: "exam" },
    { id: "m2", title: "Trip", date: "2027-01-04", kind: "other" },
  ] as PlanInput["markers"],
  work: [
    { id: "sd", name: "SD", color: "#111", demand: { kind: "fixed", hours: 0 }, priority: 1 },
    { id: "essay", name: "Essay", color: "#111", parent: "sd", demand: { kind: "fixed", hours: 40 }, priority: 1 },
    { id: "gym", name: "Gym", color: "#222", demand: { kind: "fixed", hours: 40 }, priority: 1 },
  ],
});

/** One hour of the essay on every day of the plan. */
const sched = (): Schedule => {
  const days = dateRange(HORIZON.start, HORIZON.end).map((date) => ({ date, sessions: [] }));
  return { days, buckets: [{ id: "essay" }, { id: "gym" }], alloc: [days.map(() => 1), days.map(() => 0)] } as unknown as Schedule;
};
const every = (from: string, to: string, workId: string, hours: number) => dateRange(from, to).map((date) => ({ workId, date, hours }));
const accept = (at: number, from: string, to: string, alloc: ReturnType<typeof every>): LogEntry => ({ id: `a${at}`, at, kind: "accept", from, to, alloc });
const checkin = (at: number, workId: string, date: string, hours: number): LogEntry => ({ id: `c${at}`, at, kind: "checkin", workId, date, hours, block: "day" });
const row = (r: ReturnType<typeof rangeReview>, id: string) => {
  const a = r.areas.find((x) => x.id === id);
  return a && [a.planned, a.actual];
};

describe("review ranges", () => {
  const of = (key: (typeof REVIEW_PRESETS)[number]["key"], today = TODAY) => {
    const r = presetRange(key, today, HORIZON);
    return [r.from, r.to];
  };

  it("presets: weeks from Monday, months, 28 days to today, the plan", () => {
    expect(of("this-week")).toEqual(["2026-12-07", "2026-12-13"]);
    expect(of("last-week")).toEqual(["2026-11-30", "2026-12-06"]);
    expect(of("this-month")).toEqual(["2026-12-01", "2026-12-31"]);
    expect(of("last-month")).toEqual(["2026-11-01", "2026-11-30"]);
    expect(of("last-month", "2027-01-31")).toEqual(["2026-12-01", "2026-12-31"]);
    expect(of("last-4-weeks")).toEqual(["2026-11-12", "2026-12-09"]);
    expect(of("whole-plan")).toEqual([HORIZON.start, HORIZON.end]);
  });

  it("steps by its own length, a month by months", () => {
    expect(stepRange({ from: "2026-12-07", to: "2026-12-13" }, 1)).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(stepRange({ from: "2026-12-01", to: "2026-12-31" }, -1)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(stepRange({ from: "2027-01-01", to: "2027-01-31" }, 1)).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(stepRange({ from: "2026-12-01", to: "2026-12-10" }, -1)).toEqual({ from: "2026-11-21", to: "2026-11-30" });
  });

  it("says what it covers", () => {
    expect(rangeTitle({ from: "2026-12-07", to: "2026-12-13" })).toBe("Week of Dec 7 – Dec 13");
    expect(rangeTitle({ from: "2026-12-28", to: "2027-01-03" })).toBe("Week of Dec 28, 2026 – Jan 3, 2027");
    expect(rangeTitle({ from: "2026-12-01", to: "2026-12-31" })).toBe("Dec 2026");
    expect(rangeTitle({ from: "2026-12-08", to: "2026-12-14" })).toBe("Dec 8 – Dec 14");
    expect(rangeUnit({ from: "2026-12-01", to: "2026-12-31" })).toBe("month");
    expect(rangeUnit({ from: "2026-12-08", to: "2026-12-14" })).toBe("7 days");
  });
});

describe("review over a range", () => {
  it("this week: the latest accepted plan where it has the day, else the schedule", () => {
    // accepted again on Wednesday: Monday and Tuesday read the schedule, as they always have
    const log = [accept(1, "2026-12-01", "2026-12-31", every("2026-12-01", "2026-12-31", "gym", 3)), accept(2, "2026-12-09", "2026-12-11", every("2026-12-09", "2026-12-11", "gym", 2)), checkin(3, "essay", "2026-12-08", 1.5)];
    const r = weeklyReview(plan(), sched(), log, "2026-12-07", TODAY);
    expect(row(r, "gym")).toEqual([6, 0]);
    expect(row(r, "sd")).toEqual([4, 1.5]);
    expect(r.nextMarkers.map((m) => m.id)).toEqual(["m1"]);
    expect(r.routines).toEqual([{ name: "Default", days: 7, planned: 10, actual: 1.5 }]);
  });

  it("days before this week: the plan accepted then, not the latest", () => {
    const log = [
      accept(1, "2026-11-16", "2026-12-31", every("2026-11-16", "2026-12-31", "gym", 3)),
      accept(2, "2026-11-25", "2026-12-31", every("2026-11-25", "2026-12-31", "essay", 2)),
      accept(3, TODAY, "2026-12-31", every(TODAY, "2026-12-31", "gym", 1)),
    ];
    // Nov 1–15 (14 days of the plan): none accepted, so the schedule; 16–24 the first accept; 25–30 the second
    const r = rangeReview(plan(), sched(), log, presetRange("last-month", TODAY, HORIZON), TODAY);
    expect(row(r, "gym")).toEqual([27, 0]);
    expect(row(r, "sd")).toEqual([14 + 12, 0]);
  });

  it("a day the plan accepted then left empty had nothing planned", () => {
    const log = [accept(1, "2026-11-23", "2026-12-31", every("2026-11-23", "2026-11-23", "gym", 3))];
    const r = rangeReview(plan(), sched(), log, { from: "2026-11-23", to: "2026-11-29" }, TODAY);
    expect(row(r, "gym")).toEqual([3, 0]);
    expect(row(r, "sd")).toBeUndefined();
  });

  it("an accept taken back (undo) isn't read", () => {
    const log: LogEntry[] = [accept(1, "2026-11-23", "2026-12-31", every("2026-11-23", "2026-12-31", "gym", 3)), { id: "x", at: 2, kind: "remove", target: "a1" }];
    expect(row(rangeReview(plan(), sched(), log, { from: "2026-11-23", to: "2026-11-29" }, TODAY), "gym")).toBeUndefined();
  });

  it("what was finished, in the range's dates only", () => {
    const log: LogEntry[] = [
      { id: "d1", at: 1, kind: "done", workId: "essay", date: "2026-11-20" },
      { id: "d2", at: 2, kind: "done", workId: "gym", date: "2026-12-08" },
    ];
    const done = (from: string, to: string) => rangeReview(plan(), sched(), log, { from, to }, TODAY).done.map((d) => d.work.id);
    expect(done("2026-12-07", "2026-12-13")).toEqual(["gym"]);
    expect(done("2026-11-01", "2026-11-30")).toEqual(["essay"]);
    expect(done("2026-11-12", TODAY)).toEqual(["essay", "gym"]);
  });

  it("weeks add up to the range they make", () => {
    const log = [accept(1, "2026-11-20", "2027-01-10", every("2026-11-20", "2027-01-10", "gym", 2)), checkin(2, "gym", "2026-11-21", 1), checkin(3, "essay", "2026-12-01", 2)];
    const whole = rangeReview(plan(), sched(), log, { from: HORIZON.start, to: HORIZON.end }, TODAY);
    const sum = { planned: 0, actual: 0 };
    for (let w = HORIZON.start; w <= HORIZON.end; w = addDays(w, 7)) for (const a of weeklyReview(plan(), sched(), log, w, TODAY).areas) {
      sum.planned += a.planned;
      sum.actual += a.actual;
    }
    expect(whole.areas.reduce((t, a) => t + a.planned, 0)).toBeCloseTo(sum.planned);
    expect(whole.areas.reduce((t, a) => t + a.actual, 0)).toBeCloseTo(sum.actual);
    expect(sum.actual).toBe(3);
  });

  it("generated tasks' hours are said apart: they're in no area", () => {
    const log = [accept(1, "2026-12-07", "2026-12-13", every("2026-12-07", "2026-12-13", "plants@2026-12-07", 0.5)), checkin(2, "plants@2026-12-07", "2026-12-08", 0.25)];
    const r = weeklyReview(plan(), sched(), log, "2026-12-07", TODAY);
    expect(r.areas).toEqual([]);
    expect(r.generated).toEqual({ planned: 3.5, actual: 0.25 });
  });

  it("counted together: a repeating task's hours in its area, an event's in its project, and what has none stays apart", () => {
    const p: PlanInput = {
      ...plan(),
      work: [...plan().work, { id: "cards", name: "Cards", color: "#111", parent: "sd", demand: { kind: "fixed", hours: 1 }, priority: 1, repeat: { every: 1 } }],
      events: [
        { id: "class", title: "Class", category: "class", start: "10:00", end: "11:00", weekdays: [1], project: "SD" },
        { id: "club", title: "Club", category: "", start: "10:00", end: "11:00", weekdays: [1] },
      ],
    };
    const log = [
      accept(1, "2026-12-07", "2026-12-13", [...every("2026-12-07", "2026-12-08", "cards@2026-12-07", 0.5), ...every("2026-12-07", "2026-12-07", "class@2026-12-08#0", 2), ...every("2026-12-07", "2026-12-07", "club@2026-12-08#0", 4)]),
      checkin(2, "cards@2026-12-07", "2026-12-07", 0.25),
    ];
    const week = { from: "2026-12-07", to: "2026-12-13" };
    const apart = rangeReview(p, null, log, week, TODAY);
    expect(row(apart, "sd")).toBeUndefined();
    expect(apart.generated).toEqual({ planned: 7, actual: 0.25 });
    const together = rangeReview(p, null, log, week, TODAY, true);
    expect(row(together, "sd")).toEqual([3, 0.25]);
    expect(together.generated).toEqual({ planned: 4, actual: 0 });
  });

  it("a range outside the plan is empty", () => {
    const r = rangeReview(plan(), sched(), [], { from: "2025-01-01", to: "2025-01-31" }, TODAY);
    expect([r.areas, r.routines, r.done]).toEqual([[], [], []]);
  });
});
