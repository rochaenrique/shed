import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { type LogEntry, type NewEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();
const START = "2026-12-07"; // Monday
const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
let n = 0;
const log = (e: NewEntry): LogEntry => ({ id: `l${++n}`, at: e.at ?? n, ...e }) as LogEntry;

function plan(work: Work[], patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.work = work;
  patch(p);
  return p;
}
const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#ffffff", demand: fixed(4), ...extra });

describe("task status", () => {
  it("plans only next work; inbox, backlog and dropped are kept but not scheduled, also for parts", async () => {
    const s = await schedule(
      plan([w("a"), w("b", { status: "inbox" }), w("c", { status: "backlog" }), w("d", { status: "dropped" }), w("g", { status: "backlog", demand: fixed(0) }), w("g1", { parent: "g" })]),
      solver,
    );
    expect(s.buckets.map((b) => b.id)).toEqual(["a"]);
  });
});

describe("done marks", () => {
  it("count what was logged as enough and plan nothing after", async () => {
    const p = plan([w("a", { demand: fixed(10) }), w("b", { demand: fixed(10) })], (p) => (p.replanFrom = "2026-12-09"));
    const s = await schedule(p, solver, [log({ kind: "checkin", workId: "a", date: START, hours: 2, block: "day" }), log({ kind: "done", workId: "a", date: "2026-12-08" })]);
    const a = s.buckets.find((b) => b.id === "a")!;
    expect(a.demand).toBe(2);
    expect(a.shortfall).toBe(0);
    expect(a.doneOn).toBe("2026-12-08");
    expect(s.alloc[0].slice(2).every((h) => h === 0)).toBe(true);
  });
});

describe("Big 3", () => {
  it("an item in the Big 3 gets time that day", async () => {
    // b is due later and would normally wait; in the Big 3 for Monday it gets a session then
    const s = await schedule(plan([w("a", { deadline: "2026-12-08", demand: fixed(7) }), w("b", { today: START, demand: fixed(2) })]), solver);
    expect(s.alloc[1][0]).toBeGreaterThan(0);
    expect(s.buckets[0].shortfall).toBe(0);
  });

  it("warns past three on one day", async () => {
    const s = await schedule(plan(["a", "b", "c", "d"].map((id) => w(id, { today: START, demand: fixed(1) }))), solver);
    expect(s.issues.some((i) => i.message.includes("Big 3"))).toBe(true);
  });
});

describe("re-plan from now", () => {
  it("keeps today's check-ins at their time and plans only the free time after now", async () => {
    const p = plan([w("a", { demand: fixed(20) })], (p) => (p.replanFrom = START));
    const s = await schedule(p, solver, [log({ kind: "checkin", workId: "a", date: START, hours: 1, block: "09:00", outcome: "done" })], { now: { date: START, minute: 11 * 60 } });
    const today = s.days[0];
    // 4h day from 09:00 to 13:00: 1h done, now 11:00 → 2h left
    expect(s.alloc[0][0]).toBeLessThanOrEqual(3);
    expect(s.alloc[0][0]).toBeGreaterThanOrEqual(1);
    expect(today.sessions[0]).toMatchObject({ start: 9, duration: 1, done: true });
    expect(today.sessions.filter((x) => !x.done).every((x) => x.start >= 11)).toBe(true);
  });
});

describe("stability", () => {
  it("a small change moves less of an accepted plan", async () => {
    const work = [w("a", { demand: fixed(9) }), w("b", { demand: fixed(9) }), w("c", { demand: fixed(6), deadline: "2026-12-10" })];
    const p = plan(work);
    const first = await schedule(p, solver);
    const accept = log({
      kind: "accept",
      from: START,
      alloc: first.buckets.flatMap((b, bi) => first.days.map((d, di) => ({ workId: b.id, date: d.date, hours: first.alloc[bi][di] }))).filter((a) => a.hours > 0),
    });
    // one more small item due mid-week
    const changed = plan([...work, w("d", { demand: fixed(1.5), deadline: "2026-12-09" })]);
    const moved = (s: Awaited<ReturnType<typeof schedule>>) =>
      first.buckets.reduce((sum, _, bi) => sum + first.days.reduce((t, _d, di) => t + Math.abs(first.alloc[bi][di] - s.alloc[bi][di]), 0), 0);
    const loose = await schedule(changed, solver);
    const sticky = await schedule(changed, solver, [accept]);
    expect(moved(sticky)).toBeLessThanOrEqual(moved(loose));
    expect(moved(sticky)).toBeLessThanOrEqual(3); // about the 1h30 that had to make room, both ways
  });

  it("keeps accepted blocks at their clock time when a day's hours didn't change", async () => {
    const p = plan([w("a", { demand: fixed(4) })]);
    const first = await schedule(p, solver);
    const di = first.alloc[0].findIndex((h) => h > 0);
    const date = first.days[di].date;
    const accept = log({ kind: "accept", from: START, alloc: [{ workId: "a", date, hours: first.alloc[0][di], start: "11:00" }] });
    const again = await schedule(p, solver, [accept]);
    expect(again.days[di].sessions[0].start).toBe(11);
  });

  it("today is laid out freely before its first free time starts, unless the setting says otherwise", async () => {
    const p = plan([w("a", { demand: fixed(4) })]);
    const first = await schedule(p, solver);
    const di = first.alloc[0].findIndex((h) => h > 0);
    const date = first.days[di].date;
    const firstFree = Math.min(...first.days[di].windows.map((x) => x[0])) / 60;
    const accept = log({ kind: "accept", from: START, alloc: [{ workId: "a", date, hours: first.alloc[0][di], start: "11:00" }] });
    // 05:00, nothing of the day has begun: the accepted 11:00 doesn't hold it
    const early = await schedule(p, solver, [accept], { now: { date, minute: 5 * 60 } });
    expect(early.days[di].sessions[0].start).toBe(firstFree);
    // the same with "freely before the day starts" off: it stays at 11:00
    const off = await schedule({ ...p, modifiers: { ...p.modifiers, today: { changes: "better", beforeStart: false } } }, solver, [accept], { now: { date, minute: 5 * 60 } });
    expect(off.days[di].sessions[0].start).toBe(11);
  });
});

describe("accepting a plan", () => {
  it("records the blocks and lists what changed since", async () => {
    const { acceptEntry, changesSinceAccepted } = await import("./accept");
    const { viewLog } = await import("./log");
    const p = plan([w("a", { demand: fixed(6) }), w("b", { demand: fixed(6) })]);
    const first = await schedule(p, solver);
    const acc = acceptEntry(first, START);
    const view = viewLog([acc]);
    expect(view.accepted?.alloc.reduce((s, a) => s + a.hours, 0)).toBe(12);
    expect(changesSinceAccepted(first, view.accepted, START)).toEqual([]);
    // drop b: its accepted hours show as removed
    const s2 = await schedule(plan([w("a", { demand: fixed(6) }), w("b", { demand: fixed(6), status: "dropped" })]), solver, [acc]);
    const ch = changesSinceAccepted(s2, view.accepted, START);
    expect(ch.find((c) => c.workId === "b")?.less.reduce((s, x) => s + x.hours, 0)).toBe(6);
  });
});

describe("stability scope", () => {
  it("doesn't hold back work the accepted plan didn't include", async () => {
    const accept = log({ kind: "accept", from: START, alloc: [{ workId: "other", date: START, hours: 2 }] });
    const p = plan([w("a", { demand: fixed(10) })]);
    const free = await schedule(p, solver);
    const withAccept = await schedule(p, solver, [accept]);
    expect(withAccept.alloc).toEqual(free.alloc);
  });
});

describe("done tasks are history only", () => {
  it("keep exactly the logged hours on the logged days, without re-planning", async () => {
    const p = plan([w("a", { demand: fixed(10) }), w("b", { demand: fixed(10) })]);
    const s = await schedule(p, solver, [
      log({ kind: "checkin", workId: "a", date: "2026-12-08", hours: 1.5, block: "day" }),
      log({ kind: "done", workId: "a", date: "2026-12-09" }),
    ]);
    expect(s.alloc[0]).toEqual([0, 1.5, 0, 0, 0, 0, 0]);
    expect(s.buckets[0]).toMatchObject({ demand: 1.5, shortfall: 0, doneOn: "2026-12-09" });
  });
});

describe("re-plan late in the day", () => {
  it("stays feasible when a Big 3 item's session no longer fits, and keeps the check-ins", async () => {
    const { dailyExample } = await import("./examples");
    const p = dailyExample("2026-11-30");
    p.replanFrom = "2026-11-30";
    const l = [
      log({ kind: "checkin", workId: "taxes", date: "2026-11-30", hours: 0.5, block: "09:00", outcome: "done" }),
      log({ kind: "checkin", workId: "taxes", date: "2026-11-30", hours: 0.5, block: "17:00", outcome: "done" }),
    ];
    const s = await schedule(p, solver, l, { now: { date: "2026-11-30", minute: 18 * 60 + 52 } });
    expect(s.status).toBe("ok");
    expect(s.days[0].sessions.map((x) => [x.start, x.duration, x.done])).toEqual([
      [9, 0.5, true],
      [17, 0.5, true],
    ]);
  });
});
