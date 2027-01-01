import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toClock } from "@/core/events";
import { emptyPlan } from "@/core/examples";
import { viewLog, type LogEntry } from "@/core/log";
import { openBlocks, runState } from "@/core/pomodoro";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { setDevice } from "./device";
import { listView } from "./list-day";
import { doneNow, endsText, justOver, later, nowOn, nowText, shownWanted, toTell, turned, turnNumber } from "./now-on";
import { pomodoroRun, setPomodoroRun } from "./pomodoro";
import { runPomodoro, type PomodoroCtx } from "./pomodoro-commands";
import { timerOnTimeline } from "./switches";
import { onTimer, pending, runTimer, timerSaw, timerView, type TimerCtx } from "./timer";
import { dayAgenda } from "./today-rows";

const WORKED = { day: false, left: false };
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
    expect(nowText(n)).toEqual({ clock: "1:30:00", says: "left today", left: ["30m worked", "3h30 left of the day"], over: false, turns: true });
    expect(nowText(n, WORKED)).toEqual({ clock: "30:00", says: "worked", left: ["1h30 left today", "3h30 left of the day"], over: false, turns: true });
    expect(JSON.stringify(nowText(n, WORKED))).not.toMatch(/\d\d:\d\d(?!")/);
  });
  it("says when the task's time today is over: later while paused, with a pomodoro's rests, and not for one over it or without a length", async () => {
    const s = await app(true, (p) => void p.work.push(w("tidy", 1, { noLength: true, priority: 3 })));
    s.timer("timer-start", "essay");
    go(30);
    expect(endsText(s.now()!)).toBe("Ends at 12:00");
    // by itself the same as a new reading
    const was = s.now()!;
    go(10);
    expect(endsText(later(was, Date.now()))).toBe("Ends at 12:00");
    s.timer("timer-pause");
    go(20);
    expect(endsText(later(s.now()!, Date.now() + 5 * MIN))).toBe("Ends at 12:25");
    s.timer("timer-pause");
    expect(endsText(s.now()!)).toBe("Ends at 12:20");
    // 1h20 left: focuses of 25m with a rest of 5m between them
    s.timer("timer-focus");
    const p = runState(pomodoroRun()!, Date.now());
    const rests = (Date.now() + s.now()!.over! - (Date.now() + 80 * MIN)) / MIN;
    expect(rests).toBeGreaterThan(0);
    expect(rests % 5).toBe(0);
    expect(p.phase).toBe("focus");
    s.timer("timer-open");
    go(85);
    expect(endsText(s.now()!)).toBeNull();
    s.timer("timer-start", "tidy");
    expect(s.now()!.tasks[0].left).toBeGreaterThan(0);
    expect(endsText(s.now()!)).toBeNull();
    s.timer("timer-unsure");
    expect(endsText(s.now()!)).toBeNull();
  });
  it("set right while it runs, the small window, the day's hours and Stop's question all have the same time", async () => {
    const s = await app(true);
    s.timer("timer-start", "essay");
    go(30);
    s.timer("timer-more-15");
    expect(s.now()).toMatchObject({ worked: 45 * MIN, day: { left: 195 * MIN, worked: 45 * MIN, list: true }, tasks: [{ id: "essay", ms: 45 * MIN, left: 75 * MIN }] });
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
    expect(nowText(s.now()!, WORKED).clock).toBe("1:00");
  });
  it("the large number goes round four: this task or the whole day, left or worked; the day's is Today's own, and counts over", async () => {
    const s = await app(true);
    s.timer("timer-start", "slides");
    go(15);
    s.timer("timer-start", "essay");
    go(30);
    const today = () => listView(s.inputs, s.sched, s.log, D, null, "best", onTimer(pomodoroRun(), s.log, D, Date.now()))!;
    const says = () => {
      const t = nowText(s.now()!, shownWanted());
      return [t.clock, t.says, ...t.left];
    };
    const round = [
      ["1:30:00", "left today", "30m worked", "3h15 left of the day"],
      ["30:00", "worked", "1h30 left today", "3h15 left of the day"],
      ["3:15:00", "left of the day", "45m worked today", "1h30 left of this task"],
      ["45:00", "worked today", "3h15 left of the day", "1h30 left of this task"],
    ];
    for (const one of [...round, round[0]]) {
      expect(says()).toEqual(one);
      turnNumber(s.now());
    }
    turnNumber(s.now());
    expect(s.now()!.day!.left / 3_600_000).toBeCloseTo(today().left, 6);
    expect(s.now()!.day!.worked / 3_600_000).toBeCloseTo(today().worked, 6);
    // by itself the same as a new reading
    const was = s.now()!;
    go(215);
    expect(nowText(later(was, Date.now()), shownWanted())).toEqual(nowText(s.now()!, shownWanted()));
    expect(nowText(s.now()!, { day: true, left: true })).toMatchObject({ clock: "20:00", says: "over today's hours", over: true });
    s.timer("timer-pause");
    expect(nowText(s.now()!, { day: true, left: true }).says).toBe("over today's hours, paused");
    // no task on: nothing of a task is left, and the round is the other three
    s.timer("timer-unsure");
    expect(nowText(s.now()!).says).toMatch(/^(worked|paused)$/);
    expect(turned(s.now()!, { day: true, left: false })).toEqual(WORKED);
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
    expect(nowText(s.now()!, WORKED).left[0]).toBe("15m over today");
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
  it("the whole day is what Today says is done and ahead, with the timer's time in it too", async () => {
    at("09:10");
    const s = await app(false);
    const today = () => dayAgenda(s.inputs, s.sched, s.log, D, new Date().getHours() * 60 + new Date().getMinutes(), D, pending(pomodoroRun(), s.log, D, Date.now())?.hours).o;
    const day = { day: true, left: true };
    expect(s.now()!.day).toEqual({ left: today().ahead * 3_600_000, worked: 0, list: false });
    expect(nowText(s.now()!, day)).toMatchObject({ clock: "4:00:00", says: "ahead today", left: ["0m worked today", expect.stringMatching(/left, until/)] });
    timerOnTimeline.set(true);
    s.timer("timer-start", s.blocks()[0].workId);
    go(30);
    expect(today().done).toBeCloseTo(0.5, 6);
    expect(s.now()!.day).toEqual({ left: today().ahead * 3_600_000, worked: today().done * 3_600_000, list: false });
    expect(nowText(s.now()!, { day: true, left: false })).toMatchObject({ clock: "30:00", says: "worked today" });
  });
  it("has the block on now and counts it down; its end is told once, with what comes next", async () => {
    const s = await app(false);
    const [a, b] = s.blocks();
    at(toClock(a.block.start));
    go(10);
    const n = s.now()!;
    expect(n).toMatchObject({ how: "block", tasks: [{ id: a.workId, done: true }], ends: { clock: toClock(a.block.end) } });
    expect(nowText(n)).toEqual({ clock: expect.stringMatching(/:00$/), says: `left, until ${toClock(a.block.end)}`, left: ["4h ahead today"], over: false, turns: true });
    expect(nowText(n, WORKED)).toMatchObject({ clock: "10:00", says: `since ${toClock(a.block.start)}` });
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
