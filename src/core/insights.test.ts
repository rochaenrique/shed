import { describe, expect, it } from "vitest";
import { addDays, dateRange } from "./dates";
import { emptyPlan } from "./examples";
import { deadlineRooms, insights, keptTasks, roomId, roomWhen, summaryText, type InsightNow } from "./insights";
import type { LogEntry, NewEntry } from "./log";
import { rangeReview } from "./review";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { freeTime } from "./free-time";

// Thursday noon; the week is Mon Dec 7 – Sun Dec 13
const NOW: InsightNow = { date: "2026-12-10", minute: 12 * 60 };
const WEEK = { from: "2026-12-07", to: "2026-12-13" };
const [MON, TUE, WED, THU, FRI, SAT] = dateRange(WEEK.from, WEEK.to);

const task = (id: string, name: string, parent?: string) => ({ id, name, color: "#4488cc", ...(parent && { parent }), demand: { kind: "fixed" as const, hours: parent || !["sd"].includes(id) ? 10 : 0 } });
const plan = (): PlanInput => {
  const p = emptyPlan(MON);
  p.horizon = { start: MON, end: "2026-12-20" };
  p.work = [task("sd", "SD"), task("essay", "Essay", "sd"), task("lab", "Lab", "sd"), task("career", "Career"), task("cv", "CV", "career"), { ...task("cards", "Cards"), repeat: { every: 1 } }] as PlanInput["work"];
  p.events = [
    { id: "cls", title: "Calculus", category: "class", start: "10:00", end: "12:00", weekdays: [0, 2] },
    { id: "lunch", title: "Lunch", category: "meal", start: "11:30", end: "12:30", weekdays: [0, 1, 2, 3, 4] },
  ] as PlanInput["events"];
  return p;
};

let n = 0;
const log = (e: NewEntry): LogEntry => ({ id: `e${++n}`, at: n, ...e }) as LogEntry;
const check = (workId: string, date: string, block: string, hours: number, outcome: "done" | "partial" | "skipped" = "done", until?: string) => log({ kind: "checkin", workId, date, block, hours, outcome, ...(until && { until }) });
type Block = [workId: string, date: string, hours: number, start?: string];
const accept = (from: string, blocks: Block[], more: object = {}) => log({ kind: "accept", from, to: "2026-12-20", alloc: blocks.map(([workId, date, hours, start]) => ({ workId, date, hours, ...(start && { start }) })), ...more } as NewEntry);

/** What was planned on Monday, and what the days until Thursday noon made of it. */
const first = () =>
  accept(MON, [
    ["essay", MON, 2, "09:00"], ["cv", MON, 1, "14:00"],
    ["essay", TUE, 2, "09:00"], ["lab", TUE, 1, "11:00"],
    ["cv", WED, 2, "09:00"],
    ["essay", THU, 1, "09:00"], ["lab", THU, 1, "15:00"],
    ["lab", FRI, 1, "09:00"],
  ]);
const checkins = () => [
  check("essay", MON, "09:00", 2),
  check("cv", MON, "14:00", 0, "skipped", "15:00"),
  check("essay", TUE, "13:00", 1.5),
  check("lab", TUE, "11:00", 0.5, "partial"),
  check(`cards@${WED}`, WED, "10:00", 1),
  check("essay", THU, "09:00", 1),
];

describe("where the time went", () => {
  it("by project, with what repeats apart; the shares are of everything logged", () => {
    const { where } = insights(plan(), null, [first(), ...checkins()], WEEK, NOW);
    // Essay 2 + 1.5 + 1 = 4.5 and Lab 0.5: SD 5h. Cards 1h, apart. 6h in all: 5/6 and 1/6
    expect(where.logged).toBe(6);
    expect(where.rows.map((r) => [r.id, r.hours, +r.share.toFixed(3)])).toEqual([["sd", 5, 0.833], ["", 1, 0.167]]);
    expect(where.rows[0].tasks).toEqual([
      { workId: "essay", name: "Essay", hours: 4.5, dates: [MON, TUE, THU] },
      { workId: "lab", name: "Lab", hours: 0.5, dates: [TUE] },
    ]);
    // only the cards weren't in the plan accepted for their day (Tuesday's 1h30 of essay is within its 2h)
    expect(where.outside).toMatchObject({ hours: 1, tasks: [{ workId: `cards@${WED}` }] });
    // a row per day so far
    expect(where.periods.map((p) => [p.from, p.hours])).toEqual([[MON, 2], [TUE, 2], [WED, 1], [THU, 1]]);
  });

  it("agrees with Review's hours by area, with the switch off and on", () => {
    const p = plan();
    const l = [first(), ...checkins(), check("nothing-now", TUE, "18:00", 1)];
    for (const together of [false, true]) {
      const { where } = insights(p, null, l, WEEK, NOW, { together });
      const r = rangeReview(p, null, l, WEEK, NOW.date, together);
      expect(Object.fromEntries(where.rows.filter((x) => x.id).map((x) => [x.id, x.hours]))).toEqual(Object.fromEntries(r.areas.filter((a) => a.actual > 0).map((a) => [a.id, a.actual])));
      expect(where.rows.find((x) => !x.id)!.hours).toBe(r.generated.actual);
      expect(where.rows.some((x) => x.id === "cards")).toBe(together);
    }
    expect(insights(p, null, l, WEEK, NOW).where.rows.at(-1)).toMatchObject({ name: "Repeating tasks and what events make, or deleted", tasks: [{}, { name: "Deleted task", gone: true }] });
  });

  it("the calendar's hours until now, an overlap counted once", () => {
    const { where } = insights(plan(), null, [], WEEK, NOW);
    // class Mon and Wed, 2h each: 4h. Lunch Mon and Wed after class ends at 12:00, 30m each; Tue 1h; Thu until now (12:00) 30m: 2h30
    expect(where.events.map((e) => [e.category, e.hours])).toEqual([["class", 4], ["meal", 2.5]]);
    expect(where.eventHours).toBe(6.5);
    expect(where.days).toBe(4);
  });

  it("a longer range goes by week", () => {
    const { where } = insights(plan(), null, [check("essay", MON, "09:00", 2), check("essay", "2026-12-15", "09:00", 1)], { from: "2026-12-01", to: "2026-12-31" }, { date: "2026-12-16", minute: 0 });
    expect(where.unit).toBe("week");
    expect(where.periods.map((p) => [p.from, p.to, p.hours])).toEqual([[MON, "2026-12-13", 2], ["2026-12-14", "2026-12-16", 1]]);
  });
});

describe("how much of the plan was kept", () => {
  it("each planned hour so far: at its time, at another, skipped, or not checked in", () => {
    const { kept } = insights(plan(), null, [first(), ...checkins()], WEEK, NOW);
    // Mon 3h: essay 2 as planned, cv 1 skipped
    // Tue 3h: essay 1.5 at another time and 0.5 not; lab 0.5 as planned and 0.5 cut short
    // Wed 2h: cv not checked in
    // Thu 1h: essay as planned; the lab at 15:00 is still ahead
    expect(kept.days.map((d) => [d.date, d.asPlanned, d.another, d.skipped, d.untouched])).toEqual([[MON, 2, 0, 1, 0], [TUE, 0.5, 1.5, 0.5, 0.5], [WED, 0, 0, 0, 2], [THU, 1, 0, 0, 0]]);
    expect(kept).toMatchObject({ planned: 9, asPlanned: 3.5, another: 1.5, skipped: 1.5, untouched: 2.5, missing: null, noPlan: [] });
    expect(keptTasks(kept.days, "untouched")).toEqual([{ workId: "cv", name: "CV", hours: 2, dates: [WED] }, { workId: "essay", name: "Essay", hours: 0.5, dates: [TUE] }]);
  });

  it("one planned block ticked in two parts is kept; a finished task's hours aren't missed", () => {
    const l = [accept(MON, [["essay", MON, 2, "09:00"], ["cv", TUE, 1, "09:00"]]), check("essay", MON, "09:00", 1), check("essay", MON, "10:00", 1), log({ kind: "done", workId: "cv", date: MON })];
    expect(insights(plan(), null, l, WEEK, NOW).kept).toMatchObject({ planned: 2, asPlanned: 2, untouched: 0, notNeeded: 1 });
  });

  it("a List day is compared by hours per task, whenever they were worked", () => {
    const l = [accept(MON, [["essay", MON, 2], ["cv", MON, 1]]), check("essay", MON, "s:a", 1.5, "partial"), check("cv", MON, "s:b", 2)];
    expect(insights({ ...plan(), dayKind: "list" }, null, l, WEEK, NOW).kept).toMatchObject({ planned: 3, asPlanned: 2.5, another: 0, untouched: 0.5 });
  });
  it("a day is held to the plan accepted for it then, not to a later one", () => {
    const l = [first(), ...checkins(), accept(WED, [["essay", WED, 1, "09:00"]])];
    const { kept } = insights(plan(), null, l, WEEK, NOW);
    // Wed is 1h of essay now; Thu has nothing planned
    expect(kept.days.map((d) => [d.date, d.asPlanned + d.another + d.skipped + d.untouched])).toEqual([[MON, 3], [TUE, 3], [WED, 1]]);
  });

  it("says what is missing instead of 0%", () => {
    const of = (l: LogEntry[], range = WEEK) => insights(plan(), null, l, range, NOW).kept;
    expect(of([first()]).missing).toBe("no-log");
    expect(of(checkins()).missing).toBe("no-plan");
    expect(of([first(), ...checkins()], { from: "2026-12-14", to: "2026-12-20" }).missing).toBe("future");
    // accepted on Wednesday: Mon and Tue had no plan
    expect(of([...checkins(), accept(WED, [["cv", WED, 2, "09:00"]])]).noPlan).toEqual([MON, TUE]);
    // days it only had by week then are no plan for a day
    expect(of([...checkins(), accept(MON, [["cv", WED, 2, "09:00"]], { cells: [{ from: WED, to: "2026-12-20" }] })])).toMatchObject({ missing: "nothing-planned", noPlan: [WED] });
  });
});

describe("how much the plan changed", () => {
  const second = () =>
    accept(WED, [
      ["cv", WED, 1, "09:00"],
      ["cv", THU, 1, "14:00"], ["essay", THU, 1, "09:00"],
      ["lab", FRI, 2, "09:00"], ["apply", FRI, 1, "14:00"],
      ["essay", SAT, 0.5, "09:00"],
    ]);

  it("hours moved between two accepted plans, from which days to which, and why", () => {
    const p = plan();
    p.work.push(task("apply", "Apply") as PlanInput["work"][number]);
    const later = { ...p, locks: [{ workId: "lab", date: FRI, hours: 2 }] } as PlanInput;
    const a = first();
    const l = [a, ...checkins(), second()];
    const { changed } = insights(p, null, l, WEEK, NOW, { versions: [{ at: 0, inputs: p }, { at: a.at + 1, inputs: later }] });
    // CV 1h Wed → Thu; Lab 1h Thu → Fri; Essay: 30m of Mon and Tue's 4h wasn't done, so Sat has it. Apply is new
    expect(changed.moved).toBe(2.5);
    expect(changed.replans).toHaveLength(1);
    const r = changed.replans[0];
    expect(r).toMatchObject({ date: WED, before: MON, moved: 2.5, back: 0.5, more: 1, less: 0, why: ["hours not done on their day", "new tasks", "blocks fixed or freed"] });
    expect(Object.fromEntries(r.tasks.map((t) => [t.workId, [t.kind, t.moved, t.from, t.to]]))).toEqual({
      cv: ["changed", 1, [WED], [THU]],
      lab: ["changed", 1, [THU], [FRI]],
      essay: ["changed", 0.5, [TUE], [SAT]],
      apply: ["new", 0, [], [FRI]],
    });
  });

  it("an occurrence told apart from its summed series is neither new nor moved", () => {
    const cells = [{ from: SAT, to: "2026-12-20" }];
    const l = [accept(MON, [["cards@~2026-12-12", SAT, 3]], { cells }), accept(WED, [[`cards@${SAT}`, SAT, 1, "09:00"]])];
    expect(insights(plan(), null, l, WEEK, NOW).changed.replans).toEqual([]);
  });
});

/** 2h free a day until Dec 20. Essay 3h due Dec 12, Lab 8h due Dec 15, CV 2h due Dec 18. */
const sched = (): Schedule => {
  const days = dateRange(NOW.date, "2026-12-20").map((date) => ({ date, capacity: 2, allocated: date <= "2026-12-15" ? 2 : 0.5, frozen: false, events: [], sessions: [] }));
  const alloc = (h: number) => days.map((_, i) => (i === 0 ? h : 0));
  const b = (id: string, deadline: string) => ({ id, name: id, mode: "fixed", deadline, shortfall: 0 });
  return { days, buckets: [b("essay", "2026-12-12"), b("lab", "2026-12-15"), b("cv", "2026-12-18")], alloc: [alloc(3), alloc(8), alloc(2)], stats: {} } as unknown as Schedule;
};

const free = (s: Schedule) => freeTime(plan(), s, new Map(), NOW);

describe("room before deadlines", () => {
  it("each deadline's room, the tight one with the status bar's number", () => {
    const p = plan();
    p.markers = [{ id: "m", title: "Final", date: "2026-12-16", kind: "exam" }] as PlanInput["markers"];
    const rooms = deadlineRooms(p, sched(), WEEK, NOW.date, free(sched()));
    // by Dec 12: 3 days, 6h − 3 = 3; by Dec 15: 12h − 11 = 1; by Dec 18: 18h − 13 = 5. Room before Dec 12 can't be
    // more than before Dec 15: what is added before the 12th is due by the 15th too
    expect(rooms.map((r) => [r.date, r.have, r.due, r.room, r.critical, r.inRange])).toEqual([["2026-12-12", 6, 3, 1, false, true], ["2026-12-15", 12, 11, 1, true, false], ["2026-12-18", 18, 13, 5, false, false]]);
    expect(rooms[1].exam).toEqual({ title: "Final", date: "2026-12-16" });
    expect(rooms[1].tasks.map((t) => [t.workId, t.hours, t.dates[0]])).toEqual([["essay", 3, "2026-12-12"], ["lab", 8, "2026-12-15"]]);
  });

  it("a deadline with a time counts its day only until then, apart from the rest of that day, as the status bar does", () => {
    const s = sched();
    for (const d of s.days) d.windows = [[720, 840]];
    Object.assign(s.buckets[1], { deadlineTime: "13:00" });
    s.buckets[2].deadline = "2026-12-15";
    // by Dec 15 13:00: 5 days and an hour, 11h, for 11h; by the end of that day 12h for 13h
    const rooms = deadlineRooms(plan(), s, WEEK, NOW.date, free(s));
    expect(rooms.map((r) => [r.date, r.time, r.have, r.due, r.over])).toEqual([["2026-12-12", undefined, 6, 3, 0], ["2026-12-15", "13:00", 11, 11, 0], ["2026-12-15", undefined, 12, 13, 1]]);
    expect(rooms.map(roomId)).toEqual(["room:2026-12-12", "room:2026-12-15 13:00", "room:2026-12-15"]);
    expect(roomWhen(rooms[1], NOW.date)).toBe("by Dec 15 13:00");
    // with the rest of the day's work gone, the time is the tight one, for both
    s.buckets[2].deadline = "2026-12-18";
    expect(deadlineRooms(plan(), s, WEEK, NOW.date, free(s)).filter((r) => r.critical)).toMatchObject([{ date: "2026-12-15", time: "13:00", room: 0 }]);
  });

  it("more due than there is time: no room, and by how much", () => {
    const s = sched();
    s.buckets[1].shortfall = 4;
    // by Dec 15: 12h − 15h
    expect(deadlineRooms(plan(), s, WEEK, NOW.date, free(s)).find((r) => r.critical)).toMatchObject({ date: "2026-12-15", room: 0, over: 3 });
    // by Dec 12 its own 3h fit in 6h: nothing over, but later work needs the rest
    expect(deadlineRooms(plan(), s, WEEK, NOW.date, free(s))[0]).toMatchObject({ date: "2026-12-12", room: 0, over: 0, later: true });
    // the whole plan's shortage is said as the status bar says it
    s.overcommit = { total: 4, byWhen: "2026-12-15", groups: [], suggestions: [] } as unknown as Schedule["overcommit"];
    const x = insights(plan(), s, [], WEEK, NOW);
    expect(x.short).toMatchObject({ hours: 4, tasks: [{ workId: "lab", hours: 4 }] });
    expect(summaryText(x.summary)).toContain("4h more than you have, first by Dec 15; 7h30 free after that.");
  });
});

describe("the summary", () => {
  it("is a paragraph from the same numbers", () => {
    const { summary } = insights(plan(), sched(), [first(), ...checkins()], WEEK, NOW);
    // kept 3.5 of 9: 39%. Career: 0 of 3h. Free Dec 11–17: only Dec 16 and 17 have room, 2h − 30m each
    expect(summaryText(summary)).toBe(
      "Week of Dec 7 – Dec 13: 6h logged on 4 days so far: SD (5h, 83%) and repeating and event tasks (1h, 17%). 39% of the planned hours were done as planned (3h30 of 9h); 1h30 at another time that day, 1h30 skipped or cut short, 2h30 not checked in. Career slipped: 0m done of 3h. All of today free (about 1h). About 1h free by Dec 15, the critical deadline. 3h with no task in the next 7 days, mostly Wed and Thu.",
    );
  });

  it("without a log or a plan says so, with no share", () => {
    const text = (l: LogEntry[], range = WEEK) => summaryText(insights(plan(), null, l, range, NOW).summary);
    expect(text([])).toBe("Week of Dec 7 – Dec 13: not enough logged yet to say where the time went or how much of the plan was kept.");
    expect(text([first()])).not.toContain("%");
    expect(text(checkins())).toContain("No plan was accepted for these days");
    expect(text([], { from: addDays(MON, 7), to: addDays(MON, 13) })).toBe("Week of Dec 14 – Dec 20: these dates haven't come yet.");
  });
});
