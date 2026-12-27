import { describe, expect, it } from "vitest";
import { UNSURE } from "./log";
import { CLASSIC, pauseRun, readRun, runState, skipPeriod, stopRun, type PomodoroRun } from "./pomodoro";
import { addShare, asksNow, bothOn, countsBefore, dropShare, newTimer, onNow, setBoth, setCountsBefore, setRhythm, setShare, setStyle, setTotal, sharesOf, sincePress, stillOn, stopAfter, stretches, switchTo, tickedOn, timeOf, toggleOn, totalOf, workedMs } from "./timer";

const T0 = Date.UTC(2026, 11, 24, 9);
const m = (n: number) => T0 + n * 60_000;
const names = { a: "A", b: "B", c: "C" };
const start = (ids: string[] = ["a"], style: "open" | "focus" = "open") => newTimer({ id: "r", ids, names, style, date: "2026-12-24", minute: 540, now: T0 });
const min = (r: PomodoroRun, at: number) => Object.fromEntries([...timeOf(r, m(at))].map(([id, x]) => [id, Math.round(x.ms / 60_000)]));
const shares = (r: PomodoroRun, at: number) => Object.fromEntries(sharesOf(r, m(at)).map((x) => [x.id, x.minutes]));

describe("where the time goes", () => {
  it("to what is on, from each press on", () => {
    let r = start();
    r = switchTo(r, m(25), ["b"], names);
    r = switchTo(r, m(40), []);
    expect(onNow(r)).toEqual([]);
    expect(min(r, 50)).toEqual({ a: 25, b: 15, [UNSURE]: 10 });
    // the same task pressed again is no switch
    expect(switchTo(switchTo(r, m(50), ["a"]), m(51), ["a"]).events).toHaveLength(4);
  });
  it("two on share it, or both get all of it and the day counts it once", () => {
    let r = toggleOn(start(), m(10), "b", "B");
    expect(min(r, 40)).toEqual({ a: 25, b: 15 });
    r = setBoth(r, true);
    expect(bothOn(r)).toBe(true);
    expect(min(r, 40)).toEqual({ a: 40, b: 30 });
    expect(workedMs(r, m(40)) / 60_000).toBe(40);
    expect(totalOf(sharesOf(r, m(40)))).toBe(40);
    expect(sharesOf(r, m(40))).toEqual([{ id: "a", minutes: 40, also: 0 }, { id: "b", minutes: 30, also: 30 }]);
    // off again: the other goes on, alone
    r = toggleOn(r, m(40), "b", "B");
    expect(onNow(r)).toEqual(["a"]);
    expect(bothOn(r)).toBe(false);
  });
  it("pauses and rests never count", () => {
    let r = pauseRun(start(), m(10));
    // pressing a task goes on from a pause
    r = switchTo(r, m(30), ["b"], names);
    expect(min(r, 40)).toEqual({ a: 10, b: 10 });
    // 25 focus, 5 rest, focus again; a switch during the rest
    let f = start(["a"], "focus");
    f = switchTo(f, m(27), ["b"], names);
    expect(min(f, 40)).toEqual({ a: 25, b: 10 });
    expect(runState(skipPeriod(f, m(40)), m(41)).phase).toBe("rest");
  });
  it("changes style on the way, keeping what went by", () => {
    let r = setStyle(start(), m(40), "focus");
    expect(runState(r, m(64)).phase).toBe("focus");
    expect(runState(r, m(66)).phase).toBe("rest");
    expect(min(r, 70)).toEqual({ a: 65 });
    // 25m of its own, not 40 and 25
    expect(runState(r, m(50))).toMatchObject({ first: 1, index: 1, left: 15 * 60_000 });
    r = setStyle(r, m(67), "open");
    expect(runState(r, m(200)).phase).toBe("focus");
    expect(min(r, 77)).toEqual({ a: 75 });
  });
});

describe("a pomodoro begun on a timer that was on", () => {
  const phase = (r: PomodoroRun, at: number) => [runState(r, m(at)).phase, Math.round(runState(r, m(at)).left / 60_000)];
  it("counts the time before for its first focus, or not, and that can be said after the start", () => {
    const here = setStyle(start(), m(15), "focus", CLASSIC, false);
    const counted = setStyle(start(), m(15), "focus", CLASSIC, true);
    expect([phase(here, 16), phase(counted, 16)]).toEqual([["focus", 24], ["focus", 9]]);
    expect(countsBefore(here, m(16))).toEqual({ counts: false, ms: 15 * 60_000 });
    expect(setCountsBefore(here, m(16), true)).toEqual(counted);
    expect(setCountsBefore(counted, m(16), false)).toEqual(here);
    // the time itself is the task's either way
    expect(min(here, 20)).toEqual({ a: 20 });
    expect(min(counted, 20)).toEqual({ a: 20 });
    // past the first rest there is nothing to change
    expect(countsBefore(counted, m(29))).not.toBeNull();
    expect(countsBefore(counted, m(31))).toBeNull();
    expect(setCountsBefore(counted, m(31), false)).toBe(counted);
  });
  it("time as long as a focus, counted: a rest is due", () => {
    const r = setStyle(start(), m(40), "focus", CLASSIC, true);
    expect(phase(r, 41)).toEqual(["rest", 4]);
    expect(runState(r, m(41)).first).toBe(0);
  });
  it("just begun, or stopped and begun again, there's nothing before it", () => {
    expect(countsBefore(setStyle(start(), m(0.5), "focus"), m(5))).toBeNull();
    expect(countsBefore(start(["a"], "focus"), m(5))).toBeNull();
    expect(runState(setStyle(start(), m(0), "focus"), m(5))).toMatchObject({ first: 0, index: 0, left: 20 * 60_000 });
  });
  it("other lengths hold from the period on now, and the longer rest stays where it was due", () => {
    const deep = { focus: 50, rest: 10, long: 30, every: 2 };
    let r = setRhythm(start(["a"], "focus"), m(10), deep);
    expect(phase(r, 10)).toEqual(["focus", 40]);
    expect(phase(r, 55)).toEqual(["rest", 5]);
    // 50 · 10 · 50, then the long one
    expect(phase(r, 111)).toEqual(["rest", 29]);
    // in a rest: that rest changes, and the next focus is the second
    r = setRhythm(start(["a"], "focus"), m(26), deep);
    expect(phase(r, 27)).toEqual(["rest", 8]);
    expect(phase(r, 86)).toEqual(["rest", 29]);
    // shorter than what went by: over now
    expect(phase(setRhythm(start(["a"], "focus"), m(20), { focus: 15, rest: 3, long: 10, every: 4 }), 21)).toEqual(["rest", 2]);
  });
});

describe("a tick while it's on", () => {
  const next = { id: "c", name: "C" };
  it("on now: the next one starts, or the others go on", () => {
    expect(onNow(tickedOn(start(), m(20), "a", "A", next))).toEqual(["c"]);
    expect(onNow(tickedOn(start(), m(20), "a", "A", null))).toEqual([]);
    expect(onNow(tickedOn(start(["a", "b"]), m(20), "a", "A", next))).toEqual(["b"]);
  });
  it("while not sure: the time since the last press was its", () => {
    let r = tickedOn(start([]), m(20), "a", "A", next);
    r = tickedOn(r, m(50), "b", "B", next);
    expect(onNow(r)).toEqual([]);
    expect(min(r, 55)).toEqual({ a: 20, b: 30, [UNSURE]: 5 });
  });
  it("while another has the time: only ticked, and offered at Stop", () => {
    const r = tickedOn(start(), m(20), "b", "B", next);
    expect(onNow(r)).toEqual(["a"]);
    expect(shares(r, 30)).toEqual({ a: 30, b: 0 });
  });
});

describe("forgotten", () => {
  it("asks after two hours without a press, and again after a yes", () => {
    let r = switchTo(start(), m(30), ["b"], names);
    expect(asksNow(r, m(149))).toBe(false);
    expect(asksNow(r, m(150))).toBe(true);
    expect(sincePress(r, m(155))).toBe(125);
    r = stillOn(r, m(155));
    expect(asksNow(r, m(200))).toBe(false);
    expect(asksNow(r, m(275))).toBe(true);
    expect(min(r, 160)).toEqual({ a: 30, b: 130 });
    // not while paused
    expect(asksNow(pauseRun(r, m(200)), m(900))).toBe(false);
  });
  it("stopped a while ago", () => {
    const r = stopAfter(switchTo(start(), m(30), ["b"], names), 45, m(600));
    expect(shares(r, 600)).toEqual({ a: 30, b: 45 });
  });
});

describe("Stop's shares", () => {
  const three = [{ id: "a", minutes: 30, also: 0 }, { id: "b", minutes: 20, also: 0 }, { id: "c", minutes: 10, also: 0 }];
  it("whole minutes that add up", () => {
    let r = toggleOn(toggleOn(start(), T0, "b", "B"), T0, "c", "C");
    r = stopRun(r, m(10) + 59_000);
    const s = sharesOf(r, m(99));
    expect(totalOf(s)).toBe(10);
    expect(s.map((x) => x.minutes).sort()).toEqual([3, 3, 4]);
  });
  it("one changed, the others make up for it", () => {
    expect(setShare(three, "a", 45).map((x) => x.minutes)).toEqual([45, 10, 5]);
    expect(setShare(three, "a", 0).map((x) => x.minutes)).toEqual([0, 40, 20]);
    expect(setShare(three, "a", 500).map((x) => x.minutes)).toEqual([60, 0, 0]);
    expect(setShare([three[0]], "a", 5)).toEqual([three[0]]);
  });
  it("not sure gives and takes first", () => {
    const s = [...three, { id: UNSURE, minutes: 15, also: 0 }];
    expect(setShare(s, "a", 40).map((x) => x.minutes)).toEqual([40, 20, 10, 5]);
    expect(setShare(s, "a", 60).map((x) => x.minutes)).toEqual([60, 10, 5, 0]);
    expect(setShare(s, "a", 20).map((x) => x.minutes)).toEqual([20, 20, 10, 25]);
  });
  it("one more, one less, another length", () => {
    const s = setShare(addShare(three, "d"), "d", 6);
    expect(totalOf(s)).toBe(60);
    expect(s.at(-1)).toEqual({ id: "d", minutes: 6, also: 0 });
    expect(dropShare(three, "a").map((x) => x.minutes)).toEqual([40, 20]);
    expect(setTotal(three, 30).map((x) => x.minutes)).toEqual([15, 10, 5]);
    expect(totalOf(setTotal(three, 61))).toBe(61);
  });
  it("time two tasks both got stays counted once", () => {
    const both = [{ id: "a", minutes: 40, also: 0 }, { id: "b", minutes: 30, also: 30 }];
    for (const s of [setShare(both, "b", 35), setShare(both, "b", 10), setShare(both, "a", 20)]) expect(totalOf(s)).toBe(40);
  });
});

it("a morning of switches, two on both ways, a finish, a sleep and a reload adds up to the minute", () => {
  let r = start([]);
  r = switchTo(r, m(7), ["a"], names); // 7 not sure
  r = toggleOn(r, m(30), "b", "B"); // a 23, then shared
  r = switchTo(r, m(50), ["c"], names); // a +10, b 10
  r = toggleOn(r, m(65), "a", "A"); // c 15, then both get all
  r = setBoth(r, true);
  r = tickedOn(r, m(80), "c", "C", null); // a +15, c +15 (once)
  r = pauseRun(r, m(90)); // a +10
  // the computer sleeps, the page opens again
  r = readRun(JSON.stringify(r))!;
  r = switchTo(r, m(300), ["b"], names);
  r = stopRun(r, m(311)); // b +11
  expect(min(r, 999)).toEqual({ [UNSURE]: 7, a: 58, b: 21, c: 30 });
  expect(workedMs(r, m(999)) / 60_000).toBe(101);
  expect(totalOf(sharesOf(r, m(999)))).toBe(101);
  expect(stretches(r, m(999)).reduce((s, x) => s + x.ms, 0) / 60_000).toBe(101);
});

it("reads a pomodoro kept by an older version", () => {
  const old = { id: "x", workId: "a", name: "A", block: null, filled: "", date: "2026-12-24", start: 540, startedAt: T0, way: "split", periods: [{ kind: "focus", minutes: 25 }], events: [{ kind: "pause", at: m(5) }] };
  expect(readRun(JSON.stringify(old))).toMatchObject({ id: "x", workId: "a" });
  expect(readRun(JSON.stringify(old))!.timer).toBeUndefined();
});
