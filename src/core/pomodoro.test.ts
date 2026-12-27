import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { viewLog, type LogEntry, type NewEntry } from "./log";
import { blockToDo, fillFor, focusedMinutes, loggedHours, newRun, pauseRun, readRun, reshapeRun, runState, runTarget, skipPeriod, leastSplit, splitMinutes, stopRun, type Fill, type Way } from "./pomodoro";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";

const D = "2026-12-07";
const T0 = Date.UTC(2026, 11, 7, 10, 0);
const min = (m: number) => T0 + m * 60_000;
const said = (total: number, way?: Way) => splitMinutes(total, way).map((p) => (p.kind === "rest" ? `(${p.minutes})` : p.minutes)).join(" ");

describe("splitting a stretch into focus and rest", () => {
  it("short blocks get no rest, 45m is 20 · 5 · 20, long ones a longer rest after the fourth focus", () => {
    expect(said(10)).toBe("10");
    expect(said(30)).toBe("30");
    expect(said(44)).toBe("44");
    expect(said(45)).toBe("20 (5) 20");
    expect(said(47)).toBe("21 (5) 21");
    expect(said(60)).toBe("30 (5) 25");
    expect(said(75)).toBe("25 (5) 20 (5) 20");
    expect(said(90)).toBe("30 (5) 25 (5) 25");
    expect(said(120)).toBe("30 (5) 25 (5) 25 (5) 25");
    expect(said(150)).toBe("25 (5) 25 (5) 25 (5) 25 (15) 20");
    expect(said(45, "whole")).toBe("45");
  });

  it("any length adds up to the minute, in whole minutes, with focus first and last and never two alike in a row", () => {
    for (let m = 1; m <= 720; m++) {
      const ps = splitMinutes(m);
      expect(ps.reduce((s, p) => s + p.minutes, 0)).toBe(m);
      ps.forEach((p, i) => {
        expect(Number.isInteger(p.minutes)).toBe(true);
        expect(p.kind).toBe(i % 2 ? "rest" : "focus");
        if (ps.length > 1 && p.kind === "focus") expect(p.minutes).toBeGreaterThanOrEqual(20);
        if (p.kind === "focus" && m >= 45) expect(p.minutes).toBeLessThanOrEqual(35);
      });
      expect(ps.length % 2).toBe(1);
    }
    expect(said(0)).toBe("1");
    // other lengths, the same way
    const long = { focus: 50, rest: 10, long: 20, every: 3 };
    const as = (m: number) => splitMinutes(m, "split", long).map((p) => (p.kind === "rest" ? `(${p.minutes})` : p.minutes)).join(" ");
    expect(as(leastSplit(long) - 1)).toBe("89");
    expect(as(leastSplit(long))).toBe("40 (10) 40");
    expect(as(240)).toBe("50 (10) 50 (10) 50 (20) 50");
    expect(said(20.9)).toBe("20");
  });
});

const fill = (o: Partial<Fill> = {}): Fill => ({ minutes: 45, text: "", block: { date: D, start: 600, end: 645 }, ...o });
const start = (minutes = 45, way: Way = "split") => newRun({ id: "r", workId: "a", name: "Essay", fill: fill({ minutes }), way, today: D, minute: 600, now: T0 });

describe("where a run is", () => {
  it("comes from the clock alone, however long nobody looked", () => {
    const run = start();
    expect(runState(run, min(0))).toMatchObject({ phase: "focus", index: 0, left: 20 * 60_000, runLeft: 45 * 60_000, focused: 0, endsAt: min(20), runEndsAt: min(45), next: { kind: "rest" } });
    expect(runState(run, min(22))).toMatchObject({ phase: "rest", index: 1, left: 3 * 60_000, focused: 20 * 60_000, switches: [{ index: 0, at: min(20) }] });
    // asleep past the end: over when it ended, all of it focused
    const late = runState(run, min(500));
    expect(late).toMatchObject({ phase: "over", stopped: false, left: 0, endsAt: null, next: null });
    expect(late.switches.map((s) => s.at)).toEqual([min(20), min(25), min(45)]);
    expect(focusedMinutes(late)).toBe(40);
    // stored and read back, it's the same
    expect(runState(readRun(JSON.stringify(run))!, min(22))).toEqual(runState(run, min(22)));
  });

  it("a pause holds it, and a clock set back takes nothing away", () => {
    let run = pauseRun(start(), min(5));
    expect(runState(run, min(100))).toMatchObject({ phase: "focus", paused: true, left: 15 * 60_000, focused: 5 * 60_000, endsAt: null });
    run = pauseRun(run, min(100));
    expect(runState(run, min(101))).toMatchObject({ paused: false, focused: 6 * 60_000, endsAt: min(115) });
    expect(runState(run, min(50))).toMatchObject({ focused: 5 * 60_000 });
  });

  it("skipping goes on to the next period, once per period, and past the last one it's over", () => {
    const at12 = skipPeriod(start(), min(12));
    expect(runState(at12, min(13))).toMatchObject({ phase: "rest", index: 1, focused: 12 * 60_000, switches: [] });
    // pressed twice for the same period (the second just after it ended): one skip
    const twice = { ...at12, events: [...at12.events, { kind: "skip" as const, at: min(12), index: 0 }] };
    expect(runState(twice, min(13)).index).toBe(1);
    const last = skipPeriod(skipPeriod(at12, min(13)), min(20));
    expect(runState(last, min(20))).toMatchObject({ phase: "over", focused: 19 * 60_000 });
    expect(skipPeriod(last, min(30))).toBe(last);
  });

  it("stopping keeps what was focused; rests don't count", () => {
    const run = stopRun(start(), min(30));
    const s = runState(run, min(300));
    expect(s).toMatchObject({ phase: "over", stopped: true });
    expect(s.periods).toHaveLength(3);
    expect(focusedMinutes(s)).toBe(25);
    expect(stopRun(run, min(31))).toBe(run);
    expect(focusedMinutes(runState(stopRun(start(), min(12.9)), min(20)))).toBe(12);
  });

  it("another length or way once it's going keeps what went by and ends on the minute asked", () => {
    const lengths = (r: ReturnType<typeof start>, now: number) => runState(r, now).periods.map((p) => Math.round(p.ms / 600) / 100);
    // 10m in, 60 in all: 30 · 5 · 25, the first going on
    const longer = reshapeRun(start(), min(10), { minutes: 60 });
    expect(lengths(longer, min(10))).toEqual([30, 5, 25]);
    expect(runState(longer, min(10)).runEndsAt).toBe(min(60));
    // all in one go, and back
    const whole = reshapeRun(start(), min(10), { way: "whole" });
    expect(lengths(whole, min(10))).toEqual([45]);
    expect(whole.way).toBe("whole");
    expect(lengths(reshapeRun(whole, min(12), { way: "split" }), min(12))).toEqual([20, 5, 20]);
    // focused as long as a focus should be: a rest first, and no notification for it
    const rested = reshapeRun(whole, min(32), { way: "split", minutes: 60 });
    expect(lengths(rested, min(32))).toEqual([32, 5, 23]);
    expect(runState(rested, min(32))).toMatchObject({ phase: "rest", index: 1, switches: [] });
    // in a rest: it's kept, unless there's no time for it
    expect(lengths(reshapeRun(start(), min(22), { minutes: 70 }), min(22))).toEqual([20, 5, 20, 5, 20]);
    expect(runState(reshapeRun(start(), min(22), { minutes: 25 }), min(22))).toMatchObject({ phase: "focus", index: 2, runEndsAt: min(25) });
    // shorter than what went by: a minute more
    expect(runState(reshapeRun(start(), min(15), { minutes: 5 }), min(15)).runEndsAt).toBe(min(16));
    // whatever the moment, what's left is what was asked, to the millisecond or so
    for (const m of [0.31, 7.77, 19.99, 20.01, 24.5, 25.2, 44.1])
      for (const minutes of [46, 60, 83, 125]) for (const way of ["split", "whole"] as const) expect(Math.abs(runState(reshapeRun(start(), min(m), { minutes, way }), min(m)).runEndsAt! - min(minutes))).toBeLessThan(2);
  });

  it("reads nothing from a store it can't make sense of", () => {
    for (const raw of [null, "", "{", "[]", '{"id":"r"}']) expect(readRun(raw)).toBeNull();
  });
});

/** A schedule with these blocks of tasks a and b (hours of the day). */
function plan(days: { date: string; blocks: [string, number, number][] }[]) {
  const input: PlanInput = emptyPlan(D);
  input.work = ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase(), color: "#ffffff", demand: { kind: "fixed", hours: id === "c" ? 5 : 3 } }));
  const buckets = [
    { id: "a", mode: "fixed", demand: 3 },
    { id: "b", mode: "fixed", demand: 0.5 },
  ];
  const sched = { stats: {}, buckets, days: days.map((d) => ({ date: d.date, sessions: d.blocks.map(([id, s, e]) => ({ bucketIndex: buckets.findIndex((b) => b.id === id), start: s, duration: e - s })) })) } as unknown as Schedule;
  return { input, sched };
}
let n = 0;
const log = (e: NewEntry & { at?: number }): LogEntry => ({ id: `t${++n}`, at: T0 + 1, ...e }) as LogEntry;
const none = viewLog([]);

describe("the time filled in", () => {
  const { input, sched } = plan([
    { date: D, blocks: [["a", 10, 10.5], ["a", 10.5, 11], ["b", 14, 15]] },
    { date: "2026-12-08", blocks: [["a", 9, 10.5]] },
  ]);
  it("is what's left of the block on now, back-to-back ones as one", () => {
    expect(fillFor(input, sched, none, "a", D, 615)).toMatchObject({ minutes: 45, block: { date: D, start: 600, end: 660 }, text: "the time left in its block, until 11:00" });
  });
  it("is the next block's length, less when the task needs less, and only today's block is checked in", () => {
    expect(fillFor(input, sched, none, "a", D, 500)).toMatchObject({ minutes: 60, block: { start: 600 } });
    expect(fillFor(input, sched, none, "a", D, 700)).toMatchObject({ minutes: 90, block: null, text: "the length of its next block, Dec 8 09:00–10:30" });
    expect(fillFor(input, sched, none, "b", D, 600)).toMatchObject({ minutes: 30, block: { start: 840 } });
    // one already checked in is no block to go by
    const v = viewLog([log({ kind: "checkin", workId: "b", date: D, hours: 0.25, block: "14:00", outcome: "done" })]);
    expect(fillFor(input, sched, v, "b", D, 600)).toMatchObject({ minutes: 15, block: null });
  });
  it("with no block is what's left on the task, at most 2h, or one focus", () => {
    expect(fillFor(input, sched, none, "c", D, 600)).toMatchObject({ minutes: 120, block: null });
    expect(fillFor(input, sched, none, "x", D, 600)).toMatchObject({ minutes: 25, block: null });
  });
  it("the block to do now is Focus's: on now, else next, else one still open from earlier", () => {
    expect(blockToDo(sched, none, D, 610)).toMatchObject({ workId: "a", block: { start: 600, end: 660 } });
    expect(blockToDo(sched, none, D, 700)).toMatchObject({ workId: "b" });
    expect(blockToDo(sched, none, D, 1000)).toMatchObject({ workId: "a" });
    expect(blockToDo(null, none, D, 610)).toBeNull();
  });
});

describe("where the focused time goes", () => {
  const run = start();
  const target = (blocks: [string, number, number][], entries: LogEntry[] = [], today = D, exists = true, r = run) => runTarget(r, plan([{ date: D, blocks }]).sched, viewLog(entries), today, exists);

  it("to its block, longer or moved since, and to no block when it isn't there any more", () => {
    expect(target([["a", 10, 10.75]])).toMatchObject({ kind: "block", block: { start: 600, end: 645 } });
    expect(target([["a", 10, 11.5]])).toMatchObject({ kind: "block", block: { start: 600, end: 690 } });
    expect(target([["a", 10.25, 11]])).toMatchObject({ kind: "block", block: { start: 615 } });
    expect(target([["a", 15, 16], ["b", 10, 11]])).toEqual({ kind: "time", date: D, start: 600 });
    // the next day: the block as it was
    expect(target([], [], "2026-12-08")).toMatchObject({ kind: "block", block: { start: 600 } });
  });

  it("nowhere when the block was checked in since, or the task is gone", () => {
    const done = log({ kind: "checkin", workId: "a", date: D, hours: 0.75, block: "10:00", outcome: "done" });
    expect(target([["a", 10, 10.75]], [done])).toEqual({ kind: "already", outcome: "done" });
    expect(target([], [done])).toEqual({ kind: "already", outcome: "done" });
    expect(target([["a", 10, 10.75]], [], D, false)).toEqual({ kind: "gone" });
  });

  it("a skipped block has no time in it, and an older check-in at that time isn't replaced: time at the run's start", () => {
    const skipped = log({ kind: "checkin", workId: "a", date: D, hours: 0, block: "10:00", outcome: "skipped" });
    expect(target([], [skipped])).toEqual({ kind: "time", date: D, start: 601 });
    const before = log({ kind: "checkin", workId: "a", date: D, hours: 1, block: "10:00", outcome: "done", free: true, at: T0 - 1 });
    expect(target([["a", 10, 10.75]], [before])).toEqual({ kind: "time", date: D, start: 601 });
  });

  it("logged by the run is logged once; taken back, it's offered again", () => {
    const r = { ...run, logged: { date: D, block: "10:00", minutes: 45 } };
    const e = log({ kind: "checkin", workId: "a", date: D, hours: 0.75, block: "10:00", outcome: "done" });
    expect(target([], [e], D, true, r)).toEqual({ kind: "logged", minutes: 45 });
    expect(target([["a", 10, 10.75]], [e, log({ kind: "remove", target: e.id })], D, true, r)).toMatchObject({ kind: "block" });
  });

  it("counts in whole minutes, as every check-in", () => {
    expect([0.4, 5, 20, 45].map((m) => Math.round(loggedHours(m) * 60))).toEqual([0, 5, 20, 45]);
  });
});
