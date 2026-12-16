import type { Schedule } from "./schedule";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import type { LogEntry, NewEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { dayOverview, duringHosts, freeHours, type AgendaRow } from "./today";

const D = "2026-12-07"; // Monday
let n = 0;
const log = (e: NewEntry): LogEntry => ({ id: `t${++n}`, at: n, ...e }) as LogEntry;

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.work = [
    { id: "a", name: "Essay", color: "#ffffff", deadline: "2026-12-09", demand: { kind: "fixed", hours: 6 } },
    { id: "b", name: "Reading", color: "#ffffff", demand: { kind: "fixed", hours: 2 } },
  ];
  patch(p);
  return p;
}

describe("Today overview", () => {
  it("shows the day's blocks with past / now, time left per task, and what was done", async () => {
    const p = plan();
    const s = await schedule(p, createNodeSolver());
    const first = s.days[0].sessions[0];
    const at = `${String(Math.floor(first.start)).padStart(2, "0")}:${String(Math.round((first.start % 1) * 60)).padStart(2, "0")}`;
    const workId = s.buckets[first.bucketIndex].id;
    const l = [log({ kind: "checkin", workId, date: D, hours: first.duration, block: at, outcome: "done" })];
    const s2 = await schedule(p, createNodeSolver(), l);
    const o = dayOverview(p, s2, l, D, Math.round((first.start + first.duration) * 60) + 5, D);
    const row = o.rows.find((r) => r.kind === "session" && r.workId === workId)!;
    expect(row).toMatchObject({ status: "done", past: true });
    expect(o.done).toBe(first.duration);
    const t = o.tasks.find((x) => x.workId === workId)!;
    expect(t.left).toBe(t.estimate! - first.duration);
    expect(o.behind).toBeNull();
  });

  it("shows time logged outside the plan, and says how far behind the day is", async () => {
    const p = plan();
    const s = await schedule(p, createNodeSolver());
    const blocks = s.days[0].sessions;
    const l = [log({ kind: "checkin", workId: "b", date: D, hours: 0.75, block: "20:00", outcome: "done" })];
    // late in the evening, nothing ticked
    const o = dayOverview(p, s, l, D, 23 * 60, D);
    expect(o.rows.find((r) => r.kind === "logged")).toMatchObject({ workId: "b", name: "Reading", hours: 0.75, start: 20 * 60 });
    const planned = blocks.reduce((a, x) => a + x.duration, 0);
    expect(o.behind).toMatchObject({ unchecked: planned, unplanned: 0.75 });
    // after "Re-plan from now" the plan accounts for it: no nudge
    expect(dayOverview({ ...p, replanFrom: D }, s, l, D, 23 * 60, D).behind).toBeNull();
  });

  it("flags a task whose logged time reached its estimate without being done", async () => {
    const p = plan();
    const l = [log({ kind: "checkin", workId: "b", date: D, hours: 2, block: "09:00", outcome: "done" })];
    const s = await schedule(p, createNodeSolver(), l);
    const o = dayOverview(p, s, l, D, 12 * 60, D);
    expect(o.overrun.map((t) => t.workId)).toEqual(["b"]);
    const l2 = [...l, log({ kind: "done", workId: "b", date: D })];
    const o2 = dayOverview(p, await schedule(p, createNodeSolver(), l2), l2, D, 12 * 60, D);
    expect(o2.overrun).toEqual([]);
    expect(o2.finishedToday.map((t) => t.workId)).toEqual(["b"]);
  });
});

describe("catch up", () => {
  it("lists blocks missed on earlier days since the last re-plan, and none once re-planned", async () => {
    const { missedSinceReplan } = await import("./today");
    const p = plan();
    const s = await schedule(p, createNodeSolver());
    const mon = s.days[0].sessions;
    // Monday: the first block done, the rest not ticked; viewed on Tuesday
    const first = mon[0];
    const at = `${String(Math.floor(first.start)).padStart(2, "0")}:${String(Math.round((first.start % 1) * 60)).padStart(2, "0")}`;
    const l = [log({ kind: "checkin", workId: s.buckets[first.bucketIndex].id, date: D, hours: first.duration, block: at, outcome: "done" })];
    const s2 = await schedule(p, createNodeSolver(), l);
    const missed = missedSinceReplan(p, s2, l, "2026-12-08");
    const expected = mon.slice(1).reduce((a, x) => a + x.duration, 0);
    expect(missed.reduce((a, m) => a + m.hours, 0)).toBeCloseTo(expected, 5);
    expect(missed.every((m) => m.dates.join() === D)).toBe(true);
    // after re-planning on Tuesday, Monday is settled
    const p3 = { ...p, replanFrom: "2026-12-08" };
    expect(missedSinceReplan(p3, await schedule(p3, createNodeSolver(), l), l, "2026-12-08")).toEqual([]);
  });
});

describe("duringHosts: work during an event or a commute is two things at once", () => {
  const ev = (start: number, end: number, extra: Record<string, unknown> = {}) =>
    ({ kind: "event", start, end, past: false, now: false, event: { eventId: "e", date: "2027-01-13", title: "Lecture", category: "", start, end, before: 0, after: 0, ...extra } }) as unknown as AgendaRow;
  const block = (start: number, end: number) => ({ kind: "session", start, end, workId: "w", bucketIndex: 0, status: undefined, pinned: false, outside: false }) as unknown as AgendaRow;
  it("a block inside an event you work during belongs to it; outside, or on a plain event, it doesn't", () => {
    const rows = [ev(540, 600, { freeFrom: 540 }), block(550, 580), block(600, 630), ev(700, 760), block(710, 730)];
    expect(duringHosts(rows)).toEqual([null, 0, null, null, null]);
  });
  it("from the time it was freed, not before", () => {
    expect(duringHosts([ev(540, 600, { freeFrom: 570 }), block(545, 560), block(575, 590)])).toEqual([null, null, 0]);
  });
  it("a block that starts before the event and runs through it is during it too", () => {
    expect(duringHosts([block(480, 700), ev(540, 600, { freeFrom: 540 })])).toEqual([1, null]);
  });
  it("a commute with time to work", () => {
    expect(duringHosts([ev(480, 530, { commute: { from: "home", to: "uni", work: 30 } }), block(485, 515)])).toEqual([null, 0]);
    expect(duringHosts([ev(480, 530, { commute: { from: "home", to: "uni" } }), block(485, 515)])).toEqual([null, null]);
  });
});

describe("free hours (the status bar's)", () => {
  it("adds what each day from today has left; a day past its free time counts none; past days don't count", () => {
    const day = (date: string, capacity: number, allocated: number, frozen = false) => ({ date, capacity, allocated, frozen, sessions: [] });
    const sched = { days: [day("2026-12-13", 5, 1, true), day("2026-12-14", 4, 3), day("2026-12-15", 7, 7.5), day("2026-12-16", 4.25, 3.25)] } as unknown as Schedule;
    expect(freeHours(sched, "2026-12-14")).toBe(2);
    expect(freeHours(null, "2026-12-14")).toBe(0);
  });
});
