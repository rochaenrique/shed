import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toClock } from "@/core/events";
import { emptyPlan } from "@/core/examples";
import { viewLog, type LogEntry } from "@/core/log";
import { openBlocks } from "@/core/pomodoro";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { setDevice } from "./device";
import { doneNow, justOver, later, nowOn, nowText, toTell } from "./now-on";
import { pomodoroRun, setPomodoroRun } from "./pomodoro";
import { runPomodoro, type PomodoroCtx } from "./pomodoro-commands";
import { pending, runTimer, timerSaw, timerView, type TimerCtx } from "./timer";

const D = "2026-12-07"; // Monday
const MIN = 60_000;
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
const go = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MIN);
const at = (clock: string) => vi.setSystemTime(new Date(`${D}T${clock}:00`));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${D}T10:00:00`), toFake: ["Date"] });
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => true, narrow: () => false, send: () => {} });
  setPomodoroRun(null);
});
afterEach(() => void vi.useRealTimers());

async function app(list: boolean, change: (p: PlanInput) => void = () => {}) {
  const inputs = emptyPlan(D);
  inputs.horizon.end = "2026-12-20";
  inputs.capacity.weekday = [4, 4, 4, 4, 4, 0, 0];
  if (list) inputs.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 4 }];
  inputs.work = [w("thesis", 1, { color: "#ff0000", demand: { kind: "fixed", hours: 0 } }), w("essay", 2, { parent: "thesis", deadline: "2026-12-08", priority: 2 }), w("slides", 1, { deadline: "2026-12-08" }), w("read", 20, { priority: 0.5 })];
  change(inputs);
  const s = {
    inputs,
    log: [] as LogEntry[],
    sched: null as Schedule | null,
    update: (m: (d: PlanInput) => PlanInput | void) => void m(inputs),
    resolve: () => {},
    record: (made: LogEntry[]) => {
      s.log = [...s.log, ...made];
      const done = made.flatMap((e) => (e.kind === "done" ? [e.workId] : []));
      if (done.length) timerSaw({ ...s, name: (x) => x }, done);
    },
    timer: (id: string, target: string | null = null) => runTimer(id, { ...s, name: (x: string) => x, target, show: () => {} } as TimerCtx),
    pomodoro: (id: string, target: string) => runPomodoro(id, { ...s, name: (x: string) => x, target, show: () => {}, notify: () => {}, editLength: () => {} } as PomodoroCtx),
    now: () => nowOn(s, pomodoroRun(), Date.now()),
    tell: () => toTell(justOver(s, pomodoroRun(), Date.now()).tell).map((t) => `${t.title} / ${t.body}`),
    next: () => justOver(s, pomodoroRun(), Date.now()).next,
    blocks: () => openBlocks(s.sched, viewLog(s.log), D),
  };
  const n = new Date();
  s.sched = await schedule(structuredClone(inputs), createNodeSolver(), s.log, { now: { date: D, minute: n.getHours() * 60 + n.getMinutes() } });
  return s;
}

describe("a List day with the timer on", () => {
  it("has the task, its project and what's left of its part and of the day, and no clock times", async () => {
    const s = await app(true);
    expect(s.now()).toBeNull();
    s.timer("timer-start", "essay");
    go(30);
    const n = s.now()!;
    expect(n).toMatchObject({ how: "timer", state: "going", tasks: [{ id: "essay", project: "thesis", color: "#ff0000", ms: 30 * MIN, left: 90 * MIN, done: true }], worked: 30 * MIN, ends: null });
    // what's left of it first, as a block's on a Timeline day; turned, the time worked
    expect(nowText(n)).toEqual({ clock: "1:30:00", says: "left today", left: ["30m worked", "3h30 left of the day"], turns: true });
    expect(nowText(n, false)).toEqual({ clock: "30:00", says: "worked", left: ["1h30 left today", "3h30 left of the day"], turns: true });
    expect(JSON.stringify(nowText(n, false))).not.toMatch(/\d\d:\d\d(?!")/);
  });
  it("set right while it runs, the small window, the day's hours and Stop's question all have the same time", async () => {
    const s = await app(true);
    s.timer("timer-start", "essay");
    go(30);
    s.timer("timer-more-15");
    expect(s.now()).toMatchObject({ worked: 45 * MIN, day: 195 * MIN, tasks: [{ id: "essay", ms: 45 * MIN, left: 75 * MIN }] });
    expect(pending(pomodoroRun(), s.log, D, Date.now())).toEqual({ hours: 0.75, of: new Map([["essay", 0.75]]) });
    expect(timerView(pomodoroRun(), s.log, Date.now())!.worked).toBe(45 * MIN);
    s.timer("timer-stop");
    s.timer("timer-log");
    expect(s.log).toMatchObject([{ workId: "essay", hours: 0.75 }]);
  });
  it("counts on by itself the same as a new reading, one task or two, and not while paused", async () => {
    const s = await app(true);
    s.timer("timer-start", "essay");
    go(5);
    s.timer("timer-add", "slides");
    for (const how of ["timer-share", "timer-both", "timer-pause"]) {
      s.timer(how);
      const was = s.now()!;
      go(7);
      const [a, b] = [later(was, Date.now()), s.now()!];
      expect(nowText(a), how).toEqual(nowText(b));
      a.tasks.forEach((t, i) => {
        expect(t.ms).toBeCloseTo(b.tasks[i].ms, 3);
        expect(t.left!).toBeCloseTo(b.tasks[i].left!, 3);
      });
    }
    expect(s.now()!.state).toBe("paused");
    // the clock is the task's own time, not the stretch's
    s.timer("timer-start", "read");
    go(1);
    expect(nowText(s.now()!, false).clock).toBe("1:00");
  });
  it("tells once when a task's time is used up, with what's next, and once when the day's hours are", async () => {
    const s = await app(true);
    s.timer("timer-start", "essay");
    const start = Date.now();
    expect(s.next()).toBe(start + 120 * MIN);
    go(119);
    expect(s.tell()).toEqual([]);
    go(1);
    expect(s.tell()).toEqual([expect.stringMatching(/^Time's up for today: essay \/ Its 2h of the day are done\. Next: \w+, 1h\.$/)]);
    expect(s.tell()).toEqual([]);
    expect(nowText(s.now()!)).toMatchObject({ clock: "0:00", says: "left today" });
    go(15);
    expect(nowText(s.now()!)).toMatchObject({ clock: "15:00", says: "over today" });
    expect(nowText(s.now()!, false).left[0]).toBe("15m over today");
    expect(s.next()).toBe(start + 240 * MIN);
    go(105);
    expect(s.tell()).toEqual(["Today's hours are done / 4h worked, the last on “essay”."]);
    expect(s.next()).toBeNull();
  });
  it("says nothing of what ran out while the computer slept, nor while paused", async () => {
    const s = await app(true);
    s.timer("timer-start", "essay");
    go(130);
    expect(s.tell()).toEqual([]);
    s.timer("timer-1");
    s.timer("timer-pause");
    go(300);
    expect(s.tell()).toEqual([]);
    expect(s.next()).toBeNull();
  });
  it("Done ticks its part and goes on with the next, as in Today", async () => {
    const s = await app(true);
    s.timer("timer-start", "read");
    go(30);
    doneNow(s, pomodoroRun(), "read", Date.now());
    expect(s.now()!.tasks.map((t) => t.id)).not.toContain("read");
    expect(s.now()!.tasks).toHaveLength(1);
    expect(viewLog(s.log).done.size).toBe(0);
  });
  it("is over with Stop", async () => {
    const s = await app(true);
    s.timer("timer-start", "essay");
    go(10);
    s.timer("timer-stop");
    expect(s.now()).toBeNull();
  });
});

describe("a Timeline day", () => {
  it("has the block on now and counts it down; its end is told once, with what comes next", async () => {
    const s = await app(false);
    const [a, b] = s.blocks();
    at(toClock(a.block.start));
    go(10);
    const n = s.now()!;
    expect(n).toMatchObject({ how: "block", tasks: [{ id: a.workId, done: true }], ends: { clock: toClock(a.block.end) } });
    expect(nowText(n)).toEqual({ clock: expect.stringMatching(/:00$/), says: `left, until ${toClock(a.block.end)}`, left: [], turns: true });
    expect(nowText(n, false)).toMatchObject({ clock: "10:00", says: `since ${toClock(a.block.start)}` });
    expect(s.tell()).toEqual([]);
    vi.setSystemTime(s.next()!);
    const said = s.tell();
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`Its block is over: ${a.workId} / ${toClock(a.block.start)}–${toClock(a.block.end)}.`);
    expect(said[0]).toContain(b.workId);
    expect(s.tell()).toEqual([]);
  });
  it("Done checks the block in, and then nothing is told of it", async () => {
    const s = await app(false);
    const [a] = s.blocks();
    at(toClock(a.block.start));
    go(10);
    doneNow(s, null, a.workId, Date.now());
    expect([...viewLog(s.log).checkins.values()]).toMatchObject([{ workId: a.workId, outcome: "done", hours: (a.block.end - a.block.start) / 60 }]);
    at(toClock(a.block.end));
    expect(s.tell()).toEqual([]);
  });
  it("a pomodoro shows its focus and rest, and tells of its block's end itself", async () => {
    const s = await app(false);
    const [a] = s.blocks();
    at(toClock(a.block.start));
    s.pomodoro("pomodoro-start", a.workId);
    go(5);
    const n = s.now()!;
    expect(n).toMatchObject({ how: "pomodoro", state: "going", worked: 5 * MIN, tasks: [{ id: a.workId }] });
    const [a5, a7] = [nowText(n), nowText(later(n, Date.now() + 2 * MIN))];
    expect(a5.says).toMatch(/^focus/);
    expect(a5.left).toEqual(["5m worked"]);
    // it has its own countdown
    expect(a5.turns).toBe(false);
    // the focus counts down, as in the app
    expect(parseInt(a5.clock) - parseInt(a7.clock)).toBe(2);
    at(toClock(a.block.end));
    expect(s.tell()).toEqual([]);
  });
});
