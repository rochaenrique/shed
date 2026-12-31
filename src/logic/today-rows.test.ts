import { beforeAll, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { aheadIn, behindToday, catchUp, dueInAWeek, earlierResults, hoursNow, overdueRows, settled } from "./catch-up";
import { checkIn, checkInPartly, checkInRow, needsMore, removeShown, withoutRowCheckin, type CheckingIn } from "./today-checkins";
import { behindText, refitOffer, replanFromNow, setTodayChanges, todayChanges, withRefit } from "./today-plan";
import { aroundNow, dayAgenda, hostRows, keptRows, markedRow, nowAndNext, progressText, projectPaths, railOf, rowToFocus, type AgendaRow, type SessionRow } from "./today-rows";

const MON = "2026-12-07";
const TUE = "2026-12-08";
const D9 = "2026-12-09";

/** Two tasks of a project, one that was due on Monday, and a class at noon. */
function plan(): PlanInput {
  const p = emptyPlan(MON);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.events = [{ id: "sd", title: "SD", category: "class", start: "12:00", end: "13:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }];
  p.work = [
    { id: "p", name: "Thesis", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "a", parent: "p", name: "Essay", color: "#111111", deadline: D9, demand: { kind: "fixed", hours: 6 } },
    { id: "b", name: "Reading", color: "#222222", demand: { kind: "fixed", hours: 5, max: 5 } },
    { id: "late", name: "Form", color: "#333333", deadline: MON, status: "inbox", demand: { kind: "fixed", hours: 1.5 } },
  ];
  return p;
}
const inputs = plan();
let sched: Schedule;
beforeAll(async () => void (sched = await schedule(inputs, createNodeSolver())));

const session = (workId: string, start: number, end: number, more: Partial<SessionRow> = {}): SessionRow => ({ kind: "session", start, end, workId, bucketIndex: 0, status: undefined, pinned: false, outside: false, past: false, now: false, ...more });
const event = (title: string, start: number, end: number, more: object = {}): AgendaRow => ({ kind: "event", start, end, event: { eventId: title, date: MON, title, category: "class", start, end, before: 0, after: 0, ...more }, past: false, now: false });

/** The acting side of Today, keeping what was done. */
function acting(more: Partial<CheckingIn> = {}) {
  const said = { log: [] as LogEntry[], plan: structuredClone(inputs), updates: 0, resolved: 0 };
  const p: CheckingIn = {
    inputs, sched, log: [], date: MON, today: MON, now: 600,
    record: (es) => void said.log.push(...es),
    update: (m) => void (said.updates++, m(said.plan)),
    resolve: () => void said.resolved++,
    ...more,
  };
  return { p, said };
}
const checkins = (log: LogEntry[]) => log.flatMap((e) => (e.kind === "checkin" ? [[e.workId, e.block, e.hours, e.outcome, !!e.free]] : []));

describe("the rows of a day", () => {
  it("are the plan's blocks and events, each task with its progress and its place", () => {
    const { o, rows, progress } = dayAgenda(inputs, sched, [], MON, 0, MON);
    expect(rows.some((r) => r.kind === "event" && r.event.title === "SD")).toBe(true);
    expect(o.planned).toBeCloseTo(rows.reduce((h, r) => h + (r.kind === "session" ? (r.end - r.start) / 60 : 0), 0));
    expect(progressText(progress.get("a")!)).toBe("0m of 6h · 6h left · due Dec 9");
    expect(projectPaths(inputs)("a")).toBe("Thesis");
    expect(projectPaths(inputs)("nothing")).toBeUndefined();
  });

  it("what's on, what's next and what stays in sight", () => {
    const over = { past: true };
    const rows = [session("a", 400, 430, over), session("b", 500, 530, over), session("a", 540, 560, over), session("b", 570, 590, over), session("a", 590, 620, { now: true }), event("SD", 720, 780), session("b", 800, 830)];
    const { current, next, nowIndex } = nowAndNext(rows, 600);
    expect([current, next, nowIndex]).toEqual([rows[4], rows[5], 5]);
    expect([...keptRows(rows, 5, 600, null)]).toEqual([2, 3, 4]);
    expect([...keptRows(rows, 5, 600, (r) => r.start === 400)]).toEqual([2, 3, 4, 0]);
    expect(rowToFocus([rows[4], rows[6]] as SessionRow[], 600)).toBe(rows[4]);
    expect(rowToFocus([{ ...rows[4], status: "done" }, rows[6]] as SessionRow[], 600)).toBe(rows[6]);
    expect(aroundNow(rows, 600)).toEqual([rows[3], rows[4], rows[5], rows[6]]);
  });

  it("marks one row: the picked one, else the task's next open block", () => {
    const rows = [session("a", 400, 430, { past: true }), event("SD", 720, 780), session("a", 800, 830), session("a", 900, 930)];
    expect(markedRow(rows, "a", null)).toBe(2);
    expect(markedRow(rows, "a", { workId: "a", start: 890 })).toBe(3);
    expect(markedRow(rows, null, { eventId: "SD", start: 720 })).toBe(1);
    expect(markedRow(rows, "gone", null)).toBe(-1);
  });

  it("an event worked during and its blocks share a rail", () => {
    const rows = [event("SD", 720, 780, { freeFrom: 720 }), session("a", 720, 740), session("b", 740, 780), session("a", 800, 830)];
    const hosts = hostRows(rows);
    expect(hosts).toEqual([null, 0, 0, null]);
    expect(railOf(rows, hosts)).toEqual(["first", "middle", "last", undefined]);
  });
});

describe("check-ins", () => {
  it("over already: just logged; ticked early: it holds no time and today re-plans", () => {
    const over = acting();
    checkInRow(over.p, session("a", 540, 600, { parts: [{ start: 540, end: 570 }, { start: 570, end: 600 }] }), "done");
    expect(checkins(over.said.log)).toEqual([["a", "09:00", 0.5, "done", false], ["a", "09:30", 0.5, "done", false]]);
    expect(over.said.resolved).toBe(0);
    const early = acting();
    checkInRow(early.p, session("a", 660, 720), "done");
    expect(checkins(early.said.log)).toEqual([["a", "11:00", 1, "done", true]]);
    expect(early.said.plan.replanFrom).toBe(MON);
    expect(early.said.resolved).toBe(1);
  });

  it("time logged at a time is never early", () => {
    const { p, said } = acting();
    checkIn(p, "a", [{ start: 900, hours: 1 }], "done");
    expect(checkins(said.log)).toEqual([["a", "15:00", 1, "done", false]]);
    expect(said.updates + said.resolved).toBe(0);
  });

  it("partly: the minutes go over the row's blocks in order", async () => {
    const { p, said } = acting();
    const r = session("a", 480, 600, { parts: [{ start: 480, end: 540 }, { start: 540, end: 600 }] });
    await checkInPartly(p, r, "Essay", async (o) => (expect(o.fields[0].value).toBe("60"), ["75"]));
    expect(checkins(said.log)).toEqual([["a", "08:00", 1, "partial", false], ["a", "09:00", 0.25, "partial", false]]);
    // taken back: both
    expect(withoutRowCheckin(said.log, r, MON).map((e) => e.kind === "remove" && e.target)).toEqual(said.log.map((e) => e.id));
    await checkInPartly(p, r, "Essay", async () => null);
    expect(said.log).toHaveLength(2);
    // to the minute: a few are time done, not a skip
    const few = acting();
    await checkInPartly(few.p, session("a", 480, 540), "Essay", async () => ["5"]);
    expect(checkins(few.said.log)).toEqual([["a", "08:00", 5 / 60, "partial", false]]);
    expect(few.said.updates).toBe(0);
  });

  it("a generated task goes for its date only", async () => {
    const { p, said } = acting();
    said.plan.locks = [{ workId: "x@2026-12-07", date: MON, hours: 1 }];
    await removeShown(p, "x@2026-12-07", "X");
    expect([said.plan.dismissed, said.plan.locks]).toEqual([["x@2026-12-07"], []]);
  });

  it("an estimate used up can grow", () => {
    const d = structuredClone(inputs);
    needsMore(d, "b", 5, 1);
    expect(d.work.find((w) => w.id === "b")!.demand).toEqual({ kind: "fixed", hours: 6 });
  });
});

describe("today's plan", () => {
  it("re-plans from now: one change of the plan, none when it's from today already", () => {
    const { p, said } = acting();
    replanFromNow(p, MON);
    replanFromNow({ ...p, inputs: said.plan }, MON);
    expect([said.plan.replanFrom, said.updates, said.resolved]).toEqual([MON, 1, 2]);
  });

  it("says why it's behind, by reason", () => expect(behindText({ hours: 2, unchecked: 1.5, skipped: 0, unplanned: 0.5 })).toBe("1h30 not checked in, 30m done outside the plan"));

  it("offers a better fit with what moves, and gives the plan with it", () => {
    expect(refitOffer(sched, MON)).toBeNull();
    const day = sched.days[0];
    const s = { bucketIndex: 0, start: 20, duration: 1, outside: true } as (typeof day.sessions)[number];
    const offered: Schedule = { ...sched, days: [{ ...day, sessions: [s], refit: { sessions: [{ ...s, start: 9, outside: false }], saved: 60 } } as typeof day, ...sched.days.slice(1)] };
    expect(refitOffer(offered, MON)).toEqual({ saved: 60, moves: [{ i: 0, name: sched.buckets[0].name, from: 1200, to: 540, wasOutside: true }] });
    expect(withRefit(offered, MON).days[0].sessions[0].start).toBe(9);
  });

  it("when it may change on its own is a setting, with a usual value", () => {
    const d = structuredClone(inputs);
    delete d.modifiers.today;
    expect(todayChanges(d)).toEqual({ changes: "better", beforeStart: true });
    setTodayChanges(d, { ...todayChanges(d), changes: "ask" });
    expect(todayChanges(d)).toEqual({ changes: "ask", beforeStart: true });
  });
});

describe("catching up", () => {
  it("lists what's overdue with its hours left, and work for the free time now", () => {
    const { rows } = dayAgenda(inputs, sched, [], TUE, 1200, TUE);
    const c = catchUp(inputs, sched, [], rows, TUE, 1200);
    expect(overdueRows(inputs, [entry({ kind: "checkin", workId: "late", date: MON, hours: 0.5, block: "day", outcome: "partial" })], c.overdue)).toMatchObject([{ id: "late", left: 1, inbox: true, planned: false }]);
    expect(c.free).toMatchObject({ start: 1200, end: 1320 });
    expect(aheadIn(c.free, { overdue: [], missed: [] }).map((x) => x.workId).sort()).toEqual(["a", "b"]);
    expect(aheadIn(c.free, { overdue: [inputs.work[1]], missed: [] }).map((x) => x.workId)).toEqual(["b"]);
    expect(aheadIn(null, c)).toEqual([]);
    expect(behindToday(inputs, sched, [], TUE, 1200).nothing).toBe(false);
  });

  it("does what fits in the free time, to the quarter hour", () => {
    expect(hoursNow({ start: 600, end: 700 }, 5)).toBe(1.5);
    expect(hoursNow({ start: 600, end: 610 }, 5)).toBe(0.25);
    expect(hoursNow({ start: 600, end: 700 }, 0.1)).toBeNull();
  });

  it("an earlier day's result is settled by what was done", () => {
    const l = [entry({ kind: "accept", from: MON, to: "2026-12-13", alloc: [{ workId: "a", date: MON, hours: 2 }] })];
    const [r] = earlierResults(inputs, sched, l, TUE, TUE);
    expect(r).toMatchObject({ date: MON, back: true, notDone: [{ workId: "a", hours: 2 }] });
    expect(earlierResults(inputs, sched, l, TUE, MON)).toHaveLength(1);
    expect(earlierResults(inputs, sched, l, TUE, D9)).toEqual([]);
    expect(checkins(settled(MON, r.notDone, true))).toEqual([["a", "day", 2, "done", false]]);
    expect(earlierResults(inputs, sched, [...l, ...settled(MON, r.notDone, false)], TUE, TUE)).toEqual([]);
  });

  it("a new deadline is a week from today", () => {
    const d = structuredClone(inputs);
    dueInAWeek(d, "late", TUE);
    expect(d.work.find((w) => w.id === "late")!.deadline).toBe("2026-12-15");
  });
});
