import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { toClock } from "@/core/events";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { openBlocks } from "@/core/pomodoro";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { setDevice } from "./device";
import { listSort, listView } from "./list-day";
import { pomodoroRun, setPomodoroRun } from "./pomodoro";
import { timerOnTimeline } from "./switches";
import { giveShare, onTimer, runTimer, stopSheet, tick, timerRun, timerSaw, timerState, timerText, timerView, type TimerCtx } from "./timer";

const D = "2026-12-07"; // Monday
const MIN = 60_000;
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
const go = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MIN);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${D}T10:00:00`), toFake: ["Date"] });
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
  setPomodoroRun(null);
});
afterEach(() => {
  timerOnTimeline.set(false);
  vi.useRealTimers();
});

async function app(change: (p: PlanInput) => void = () => {}) {
  const inputs = emptyPlan(D);
  inputs.horizon.end = "2026-12-20";
  inputs.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
  inputs.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 4 }];
  inputs.work = [w("essay", 2, { deadline: "2026-12-08", priority: 2 }), w("slides", 1), w("read", 20, { priority: 0.5 })];
  change(inputs);
  const s = {
    inputs,
    log: [] as LogEntry[],
    sched: null as Schedule | null,
    said: "",
    shown: 0,
    name: (id: string) => id,
    minute: () => new Date().getHours() * 60 + new Date().getMinutes(),
    update: (m: (d: PlanInput) => PlanInput | void) => void m(inputs),
    resolve: () => {},
    // as the session does it (session.ts): the timer hears of what's finished
    record: (made: LogEntry[]) => {
      s.log = [...s.log, ...made];
      const done = made.flatMap((e) => (e.kind === "done" ? [e.workId] : []));
      if (done.length) timerSaw(s, done);
    },
    plan: async () => void (s.sched = await schedule(structuredClone(inputs), createNodeSolver(), s.log, { now: { date: D, minute: s.minute() } })),
    run: (id: string, target: string | null = null) => runTimer(id, { ...s, target, show: () => void s.shown++, say: (x: string) => void (s.said = x) } as TimerCtx),
    list: () => listView(inputs, s.sched, s.log, D, s.minute(), listSort(), onTimer(timerRun(), s.log, D, Date.now()))!,
    view: () => timerView(pomodoroRun(), s.log, Date.now()),
    checkins: () => [...viewLog(s.log).checkins.values()].sort((a, b) => a.workId.localeCompare(b.workId)),
    checking: () => ({ inputs, sched: s.sched, log: s.log, date: D, today: D, now: s.minute(), record: s.record, update: s.update, resolve: s.resolve }) as unknown as Parameters<typeof tick>[0],
  };
  await s.plan();
  return s;
}
const on = (s: Awaited<ReturnType<typeof app>>) => s.view()!.on.map((x) => x.id);

describe("start and switch", () => {
  it("S starts on the first of the list, or on what is selected, and stops", async () => {
    const s = await app();
    s.run("timer-toggle");
    expect(on(s)).toEqual(["essay"]);
    go(10);
    s.run("timer-toggle");
    expect(s.view()!.state).toBe("stopped");
    expect(s.log).toEqual([]);
    setPomodoroRun(null);
    s.run("timer-toggle", "read");
    expect(on(s)).toEqual(["read"]);
  });
  it("the list's numbers switch, with Shift one more; 0 is not sure", async () => {
    const s = await app();
    s.run("timer-toggle");
    s.run("timer-2");
    expect(on(s)).toEqual([s.list().rows[1].workId]);
    s.run("timer-add-1");
    expect(on(s)).toHaveLength(2);
    s.run("timer-both");
    expect(s.view()!.both).toBe(true);
    s.run("timer-unsure");
    expect(on(s)).toEqual([]);
    s.run("timer-9");
    expect(s.said).toBe("The list has no task 9.");
  });
  it("the day's hours count as they go, before they are logged", async () => {
    const s = await app();
    s.run("timer-toggle");
    go(30);
    expect(s.list().worked).toBeCloseTo(0.5);
    expect(s.list().left).toBeCloseTo(3.5);
  });
  it("a Timeline day has it only with the switch on", async () => {
    const s = await app((p) => delete p.dayKinds);
    s.run("timer-start", "essay");
    expect(s.view()).toBeNull();
    expect(s.said).toContain("The timer is for List days");
    s.run("timer-timeline-on");
    s.run("timer-start", "essay");
    expect(on(s)).toEqual(["essay"]);
  });
  it("a stretch with its time still to log isn't lost to a new one", async () => {
    const s = await app();
    s.run("timer-toggle");
    go(20);
    s.run("timer-stop");
    const run = timerRun();
    s.run("timer-start", "read");
    expect(timerRun()).toEqual(run);
    expect(s.said).toContain("where the time of the last stretch went");
  });
});

describe("finishing", () => {
  it("a task finished anywhere: the clock runs on, with the next of the list", async () => {
    const s = await app();
    s.run("timer-start", "essay");
    go(25);
    tick(s.checking(), s.list().rows.find((t) => t.workId === "essay")!, s.name, true);
    expect(viewLog(s.log).done.has("essay")).toBe(true);
    expect(s.view()!.state).toBe("going");
    expect(on(s)).toEqual(["slides"]);
  });
  it("two on, one finished: the other goes on", async () => {
    const s = await app();
    s.run("timer-start", "essay");
    s.run("timer-add", "read");
    tick(s.checking(), s.list().rows.find((t) => t.workId === "essay")!, s.name, true);
    expect(on(s)).toEqual(["read"]);
  });
  it("not sure: what is ticked gets the time since the last press", async () => {
    const s = await app();
    s.run("timer-unsure");
    go(15);
    tick(s.checking(), s.list().rows.find((t) => t.workId === "slides")!, s.name, true);
    go(5);
    s.run("timer-stop");
    expect(stopSheet(timerRun()!, s.inputs, s.sched, s.log).lines.map((x) => [x.name, x.minutes])).toEqual([["slides", 15], ["Not sure", 5]]);
  });
  it("a part ticked logs nothing by itself, and leaves the list", async () => {
    const s = await app();
    const read = s.list().rows.find((t) => t.workId === "read")!;
    expect(read.last).toBe(false);
    s.run("timer-start", "read");
    go(20);
    tick(s.checking(), read, s.name);
    expect(s.log).toEqual([]);
    expect(s.list().rows.map((t) => t.workId)).not.toContain("read");
    expect(on(s)).toEqual(["essay"]);
  });
});

describe("Stop", () => {
  it("asks, adds up, can be changed, and one log holds it all", async () => {
    const s = await app();
    s.run("timer-start", "essay");
    go(30);
    s.run("timer-start", "slides");
    go(17);
    s.run("timer-stop");
    const lines = () => stopSheet(timerRun()!, s.inputs, s.sched, s.log).lines.map((x) => [x.id, x.minutes]);
    expect(lines()).toEqual([["essay", 30], ["slides", 17]]);
    giveShare(timerRun()!, "slides", 7);
    expect(lines()).toEqual([["essay", 40], ["slides", 7]]);
    s.run("timer-log");
    expect(s.checkins().map((c) => [c.workId, Math.round(c.hours * 60)])).toEqual([["essay", 40], ["slides", 7]]);
    expect(s.view()).toBeNull();
    expect(s.list().worked).toBeCloseTo(47 / 60);
    // taken back: the question is there again
    s.log = [];
    expect(timerState(timerRun(), s.log, Date.now())).toBe("stopped");
  });
  it("two that both got it all: each has it, the day counts it once", async () => {
    const s = await app();
    s.run("timer-start", "essay");
    s.run("timer-add", "read");
    s.run("timer-both");
    go(60);
    s.run("timer-stop");
    s.run("timer-log");
    expect(s.checkins().map((c) => c.hours)).toEqual([1, 1]);
    expect(s.list().worked).toBeCloseTo(1);
  });
  it("not logged, on request; under a minute there's nothing to ask", async () => {
    const s = await app();
    s.run("timer-toggle");
    go(12);
    s.run("timer-discard");
    expect([s.view(), s.log]).toEqual([null, []]);
    s.run("timer-toggle");
    go(0.5);
    s.run("timer-stop");
    expect(timerRun()).toBeNull();
  });
  it("a task gone from the plan meanwhile is said to be", async () => {
    const s = await app();
    s.run("timer-start", "slides");
    go(10);
    s.inputs.work = s.inputs.work.filter((x) => x.id !== "slides");
    await s.plan();
    s.run("timer-stop");
    expect(stopSheet(timerRun()!, s.inputs, s.sched, s.log).lines).toMatchObject([{ id: "slides", name: "slides", gone: true }]);
  });
});

it("asks after two hours whether you still work, and says what's on", async () => {
  const s = await app();
  s.run("timer-toggle");
  go(119);
  expect(s.view()!.asks).toBeNull();
  go(2);
  expect(s.view()!.asks).toBe(121);
  expect(timerText(s.view()!)).toBe("essay · 2h01");
  s.run("timer-still");
  expect(s.view()!.asks).toBeNull();
});

describe("on a Timeline day, to try out", () => {
  /** the plan with clock times, and the blocks of the day not checked in */
  async function clock(change: (p: PlanInput) => void = () => {}) {
    const s = await app((p) => {
      delete p.dayKinds;
      change(p);
    });
    timerOnTimeline.set(true);
    const blocks = () => openBlocks(s.sched, viewLog(s.log), D).map((b) => ({ id: b.workId, ...b.block }));
    return { ...s, s, blocks };
  }
  const minutes = (s: { checkins: () => { workId: string; hours: number; block?: string; also?: number }[] }) => s.checkins().map((c) => [c.workId, Math.round(c.hours * 60)]);

  it("the numbers count the day's blocks from now on, a task once", async () => {
    const { s, blocks } = await clock();
    const ids = [...new Set(blocks().filter((b) => b.end > s.minute()).map((b) => b.id))];
    expect(ids.length).toBeGreaterThan(1);
    s.run("timer-toggle");
    expect(on(s)).toEqual([ids[0]]);
    s.run("timer-2");
    expect(on(s)).toEqual([ids[1]]);
  });
  it("a stretch in a block checks that block in; one Undo asks again", async () => {
    const { s, blocks } = await clock();
    const b = blocks()[0];
    vi.setSystemTime(new Date(`${D}T00:00:00`).getTime() + b.start * MIN);
    s.run("timer-start", b.id);
    go(20);
    s.run("timer-stop");
    s.run("timer-log");
    expect(minutes(s)).toEqual([[b.id, 20]]);
    expect(s.checkins()[0]).toMatchObject({ block: toClock(b.start), outcome: "partial" });
    // (stopped before its end, so the rest of it is free, as with a tick on the block)
    expect(s.checkins()[0].free).toBe(true);
    expect(s.view()).toBeNull();
    s.log = [];
    expect(timerState(timerRun(), s.log, Date.now())).toBe("stopped");
  });
  it("as long as the block or longer, the block is done", async () => {
    const { s, blocks } = await clock();
    const b = blocks()[0];
    vi.setSystemTime(new Date(`${D}T00:00:00`).getTime() + b.start * MIN);
    s.run("timer-start", b.id);
    go(b.end - b.start + 5);
    s.run("timer-stop");
    s.run("timer-log");
    expect(minutes(s)).toEqual([[b.id, b.end - b.start + 5]]);
    expect(s.checkins()[0].outcome).toBe("done");
  });
  it("with no block of the task there, it's time logged when it was", async () => {
    const { s } = await clock();
    vi.setSystemTime(new Date(`${D}T21:10:00`));
    s.run("timer-start", "slides");
    go(12);
    s.run("timer-stop");
    s.run("timer-log");
    expect(minutes(s)).toEqual([["slides", 12]]);
    expect(s.checkins()[0].block).toBe("21:10");
  });
  it("two that both got it all: the day counts it once", async () => {
    const { s } = await clock();
    vi.setSystemTime(new Date(`${D}T21:00:00`));
    s.run("timer-start", "essay");
    s.run("timer-add", "slides");
    s.run("timer-both");
    go(30);
    s.run("timer-stop");
    s.run("timer-log");
    expect(minutes(s)).toEqual([["essay", 30], ["slides", 30]]);
    expect(s.checkins().reduce((n, c) => n + c.hours - (c.also ?? 0), 0)).toBeCloseTo(0.5);
  });
  it("a block checked in meanwhile isn't logged twice, and that is said", async () => {
    const { s, blocks } = await clock();
    const b = blocks()[0];
    vi.setSystemTime(new Date(`${D}T00:00:00`).getTime() + b.start * MIN);
    s.run("timer-start", b.id);
    go(20);
    s.record([entry({ kind: "checkin", workId: b.id, date: D, hours: 0.25, block: toClock(b.start), outcome: "partial" })]);
    s.run("timer-stop");
    s.run("timer-log");
    expect(minutes(s)).toEqual([[b.id, 15]]);
    expect(s.said).toContain("checked in already");
    expect(s.view()).toBeNull();
  });
});
