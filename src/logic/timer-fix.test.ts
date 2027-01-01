import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { entry, type LogEntry } from "@/core/log";
import { runState } from "@/core/pomodoro";
import { bothOn, timeOf, workedMs } from "@/core/timer";
import { emptyPlan } from "@/core/examples";
import { setDevice } from "./device";
import { pomodoroRun, setPomodoroRun } from "./pomodoro";
import { canUndoFix, fixForm, fixesNow, justBegan, keepFix, moreOf, openFix, readFix, readMoment, undoFix, type Fixed, type FixKind } from "./timer-fix";
import { runTimer, startOn, timerRun, timerView, type TimerCtx } from "./timer";

// The timer set right while it runs. A List day, 10:00.
const D = "2026-12-07";
const MIN = 60_000;
const at = (clock: string) => vi.setSystemTime(new Date(`${D}T${clock}:00`));
const inputs = { ...emptyPlan(D), dayKind: "list" as const };
let log: LogEntry[] = [];
let said = "";
let shown = 0;
const ctx = (target: string | null = null): TimerCtx => ({ inputs, sched: null, log, record: () => {}, update: () => {}, resolve: () => {}, name: (x) => x, target, show: () => void shown++, say: (x) => void (said = x) });
const run = (id: string) => runTimer(id, ctx());
const fix = (kind: FixKind, ...typed: string[]) => readFix(timerRun()!, log, kind, typed, Date.now());
const good = (f: Fixed | string): Fixed => {
  if (typeof f === "string") throw new Error(f);
  return f;
};
const keep = (f: Fixed | string) => keepFix(good(f), { inputs, log, now: Date.now() });
const minutes = () => Object.fromEntries([...timeOf(timerRun()!, Date.now())].map(([id, x]) => [id, Math.round(x.ms / MIN)]));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${D}T10:00:00`), toFake: ["Date"] });
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
  setPomodoroRun(null);
  openFix(null);
  [log, said, shown] = [[], "", 0];
  startOn(ctx(), ["essay"]);
});
afterEach(() => void vi.useRealTimers());

it("reads a time, how long ago, or now", () => {
  at("11:00");
  const now = Date.now();
  expect([readMoment("10:40", now), readMoment("20m", now), readMoment("20", now), readMoment("20m ago", now), readMoment("now", now)].map((t) => (now - (t as number)) / MIN)).toEqual([20, 20, 20, 20, 0]);
  expect(readMoment("", now)).toBe("");
  expect(readMoment("later", now)).toMatch(/Can’t read/);
});

describe("began", () => {
  it("earlier or later, and what it changes is said first", () => {
    at("11:00");
    const f = good(fix("began", "9:50"));
    expect(f.says).toBe("Began at 09:50. 1h → 1h10: 10m more for essay.");
    // nothing is kept yet
    expect(minutes()).toEqual({ essay: 60 });
    keep(f);
    expect(minutes()).toEqual({ essay: 70 });
    keep(fix("began", "10:30"));
    expect(minutes()).toEqual({ essay: 30 });
  });

  it("the first task on gets it; later than a switch, it began with what was on by then", () => {
    at("10:20");
    startOn(ctx(), ["read"]);
    at("11:00");
    expect(good(fix("began", "9:50")).says).toContain("10m more for essay.");
    keep(fix("began", "10:30"));
    expect(minutes()).toEqual({ read: 30 });
  });

  it("not over time that is logged already", () => {
    log = [entry({ kind: "checkin", workId: "read", date: D, hours: 0.75, block: "s:old", outcome: "partial", free: true, from: "09:10" })];
    at("11:00");
    expect(fix("began", "9:50")).toBe("Time until 09:55 is logged already: that is the earliest.");
    expect(good(fix("began", "9:55")).says).toContain("5m more");
    expect(fix("began", "23:30")).toBe("That is before the day it began.");
  });

  it("with several on at once, each still gets all of it", () => {
    startOn(ctx(), ["essay", "read"]);
    run("timer-both");
    at("11:00");
    keep(fix("began", "9:30"));
    expect(bothOn(timerRun()!)).toBe(true);
    expect(minutes()).toEqual({ essay: 90, read: 90 });
  });
});

describe("a break", () => {
  it("comes off what was on then", () => {
    at("10:30");
    startOn(ctx(), ["read"]);
    at("11:00");
    expect(good(fix("break", "10:20", "10:40")).says).toBe("A break from 10:20 to 10:40. 1h → 40m: 10m less for essay, 10m less for read.");
    keep(fix("break", "10:20", "10:40"));
    expect(minutes()).toEqual({ essay: 20, read: 20 });
    // it goes on
    at("11:10");
    expect(minutes()).toEqual({ essay: 20, read: 30 });
  });

  it("until now, across a pause there was, and while it's paused it stays so", () => {
    at("10:20");
    run("timer-pause");
    at("10:30");
    run("timer-pause");
    at("11:00");
    keep(fix("break", "10:10", "10:40"));
    expect(minutes()).toEqual({ essay: 30 });
    keep(fix("break", "10:50"));
    expect(minutes()).toEqual({ essay: 20 });
    expect(runState(timerRun()!, Date.now()).paused).toBe(false);
    run("timer-pause");
    at("11:10");
    keep(fix("break", "10:45", "11:05"));
    expect(runState(timerRun()!, Date.now()).paused).toBe(true);
    expect(fix("break", "10:40", "10:30")).toBe("The break ends before it begins.");
  });
});

describe("stopped, and went on", () => {
  it("stopped a while ago: Stop's question has the time until then", () => {
    at("10:50");
    startOn(ctx(), ["read"]);
    at("11:00");
    keep(fix("stopped", "10:40"));
    const v = timerView(timerRun(), log, Date.now())!;
    expect([v.state, v.worked / MIN]).toEqual(["stopped", 40]);
    expect(minutes()).toEqual({ essay: 40 });
  });

  it("went on is only for a pause", () => {
    at("10:30");
    expect(fixesNow(timerRun()!, Date.now()).map((f) => f.id)).toEqual(["began", "break", "stopped"]);
    expect(fix("on", "10:20")).toBe("It isn't paused.");
    run("timer-pause");
    at("11:00");
    expect(fixesNow(timerRun()!, Date.now()).map((f) => f.id)).toContain("on");
    expect(fix("on", "10:10")).toBe("The pause began at 10:30.");
    keep(fix("on", "10:45"));
    expect(minutes()).toEqual({ essay: 45 });
    at("11:05");
    expect(minutes()).toEqual({ essay: 50 });
  });
});

describe("some minutes more or less", () => {
  it("with no pause it moves the start, after one its end, on one its start", () => {
    at("10:30");
    run("timer-more-15");
    expect(minutes()).toEqual({ essay: 45 });
    run("timer-less-5");
    expect(minutes()).toEqual({ essay: 40 });
    run("timer-pause");
    at("10:50");
    run("timer-less-5");
    expect(minutes()).toEqual({ essay: 35 });
    run("timer-pause");
    at("11:00");
    run("timer-more-15");
    expect(minutes()).toEqual({ essay: 60 });
    expect(said).toBe("Went on at 10:35. 45m → 1h: 15m more for essay.");
    // the pause was from 10:25 to 10:35 by then
    expect(moreOf(timerRun()!, log, 15, Date.now())).toBe("The last pause was only 10m.");
  });

  it("not more off than there is", () => {
    at("10:03");
    run("timer-less-5");
    expect(said).toBe("It has only 3m.");
    expect(minutes()).toEqual({ essay: 3 });
  });
});

describe("with a pomodoro on it", () => {
  it("says where that leaves the pomodoro, and a skip still ends the focus it ended", () => {
    run("timer-focus");
    at("10:20");
    const f = good(fix("break", "10:05", "10:15"));
    expect(f.pomodoro).toBe("Its pomodoro was on a focus, 5m left; now it is on a focus, 15m left.");
    run("timer-skip");
    at("10:22");
    expect(timerView(timerRun(), log, Date.now())!.resting).toBe(true);
    keep(fix("began", "9:40"));
    // 25 of focus from 9:40, then a rest: the skip has nothing to end, and the next focus is on
    expect(workedMs(timerRun()!, Date.now()) / MIN).toBeGreaterThan(25);
  });
  it("a pomodoro turned on before a later start stays one", () => {
    at("10:05");
    run("timer-focus");
    at("10:40");
    keep(fix("began", "10:20"));
    expect(timerView(timerRun(), log, Date.now())).toMatchObject({ style: "focus", worked: 20 * MIN });
  });
});

describe("I started so long ago, in one press", () => {
  it("on one that is on, and one Undo takes it back", () => {
    at("10:01");
    expect(justBegan(timerRun()!, Date.now())).toBe(true);
    run("timer-ago-15");
    expect(minutes()).toEqual({ essay: 15 });
    expect(said).toMatch(/^Began at 09:46\./);
    expect(justBegan(timerRun()!, Date.now())).toBe(false);
    expect(undoFix({ inputs, log })).toBe(true);
    expect(minutes()).toEqual({ essay: 1 });
  });
  it("with no timer on it starts it first; not over time logged already, and then it has just begun", () => {
    setPomodoroRun(null);
    run("timer-ago-10");
    expect(minutes()[Object.keys(minutes())[0]] ?? 10).toBe(10);
    setPomodoroRun(null);
    log = [entry({ kind: "checkin", workId: "slides", date: D, block: "s:before", hours: 0.25, outcome: "partial", free: true, from: "09:40" })];
    startOn(ctx(), ["essay"]);
    run("timer-ago-30");
    expect(said).toMatch(/logged already/);
    expect(minutes().essay ?? 0).toBe(0);
  });
});

describe("kept and taken back", () => {
  it("Undo takes the last one back, until something else is done", () => {
    at("11:00");
    const before = pomodoroRun();
    keep(fix("began", "9:50"));
    expect(undoFix({ inputs, log })).toBe(true);
    expect(pomodoroRun()).toEqual(before);
    expect(undoFix({ inputs, log })).toBe(false);
    keep(fix("began", "9:50"));
    expect(canUndoFix({ inputs, log: [...log] })).toBe(false);
    run("timer-pause");
    expect(canUndoFix({ inputs, log })).toBe(false);
    run("timer-fix-undo");
    expect(said).toMatch(/Nothing to take back/);
  });

  it("stopped before a minute was worked, nothing is left; the command brings it back", () => {
    at("11:00");
    keep(fix("stopped", "10:00"));
    expect(timerRun()).toBeNull();
    run("timer-fix-undo");
    expect(minutes()).toEqual({ essay: 60 });
  });

  it("the commands open the form on what they say, where the timer is", () => {
    run("timer-fix-break");
    expect([fixForm(), shown]).toEqual(["break", 1]);
    run("timer-fix-on");
    expect([fixForm(), said]).toEqual(["break", "The timer isn't paused."]);
    at("10:30");
    run("timer-stop");
    expect(fixForm()).toBeNull();
  });
});
