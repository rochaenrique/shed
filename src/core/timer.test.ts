import { describe, expect, it } from "vitest";
import { UNSURE } from "./log";
import { pauseRun, readRun, runState, skipPeriod, stopRun, type PomodoroRun } from "./pomodoro";
import { addShare, asksNow, bothOn, dropShare, newTimer, onNow, setBoth, setShare, setStyle, setTotal, sharesOf, sincePress, stillOn, stopAfter, stretches, switchTo, tickedOn, timeOf, toggleOn, totalOf, workedMs } from "./timer";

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
    r = setStyle(r, m(67), "open");
    expect(runState(r, m(200)).phase).toBe("focus");
    expect(min(r, 77)).toEqual({ a: 75 });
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
