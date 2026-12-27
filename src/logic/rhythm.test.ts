import { beforeEach, expect, it } from "vitest";
import { newRun, runState } from "@/core/pomodoro";
import { newTimer, setStyle } from "@/core/timer";
import { setDevice } from "./device";
import { pomodoroRun, setPomodoroRun } from "./pomodoro";
import { phaseText, pomodoroNow, setRhythmNow } from "./pomodoro-view";
import { aboutRhythm, CLASSIC, keepRhythm, pomodoroRhythm, presetOf, PRESETS } from "./rhythm";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
  setPomodoroRun(null);
});
const T0 = Date.UTC(2026, 11, 7, 10, 0);
const at = (m: number) => T0 + m * 60_000;
const timer = (style: "open" | "focus") => newTimer({ id: "r", ids: ["a"], names: { a: "A" }, style, date: "2026-12-07", minute: 600, now: T0 });
const now = (run: Parameters<typeof runState>[0], m: number) => pomodoroNow(run, runState(run, at(m)));

it("the lengths are kept within bounds, the classic ones as nothing; what can't be read is classic", () => {
  expect(pomodoroRhythm()).toEqual(CLASSIC);
  keepRhythm({ focus: 500, rest: 20, long: 5, every: 3 });
  expect(pomodoroRhythm()).toEqual({ focus: 180, rest: 20, long: 20, every: 3 });
  keepRhythm(CLASSIC);
  expect(kept.size).toBe(0);
  for (const bad of ["{", "5", '{"focus":25}']) {
    kept.set("shed.pomodoro.rhythm", bad);
    expect(pomodoroRhythm()).toEqual(CLASSIC);
  }
});

it("no suggestion rests too much; one that does says so, and its fix is enough", () => {
  for (const p of PRESETS) {
    expect(aboutRhythm(p.rhythm).warning, p.id).toBeNull();
    expect(presetOf({ ...p.rhythm })).toBe(p);
  }
  expect(aboutRhythm(CLASSIC).sums).toBe("1h40 of focus in every 2h10");
  expect(aboutRhythm({ focus: 25, rest: 20, long: 20, every: 4 }).warning).toEqual({ text: "Too much rest: 44% of the time. For 25m of focus, 5m is usual, and 15m after 4.", fix: CLASSIC });
  for (let focus = 5; focus <= 180; focus += 5)
    for (const rest of [1, 5, 20, 60])
      for (const every of [0, 1, 2, 4, 8]) {
        const w = aboutRhythm({ focus, rest, long: Math.max(rest, 45), every }).warning;
        if (w) expect(aboutRhythm(w.fix).warning, JSON.stringify(w.fix)).toBeNull();
      }
});

it("draws the set: which focus, how much of each is done, and the longer rest", () => {
  const r = timer("focus");
  expect(now(r, 10)).toMatchObject({ kind: "focus", nth: 1, set: [0.4, 0, 0, 0], before: 0, next: { kind: "rest" } });
  expect(phaseText(now(r, 40)!)).toBe("Focus 2 of 4");
  // four focuses and three rests are 115m
  expect(now(r, 116)).toMatchObject({ kind: "rest", long: true, set: [1, 1, 1, 1] });
  expect(phaseText(now(r, 116)!)).toBe("Long rest");
  expect(now(r, 131)).toMatchObject({ kind: "focus", nth: 1, before: 4 });
  // begun on a timer: what went by before it isn't one of its focuses
  expect(now(timer("open"), 5)).toBeNull();
  expect(now(setStyle(timer("open"), at(15), "focus"), 20)).toMatchObject({ nth: 1, set: [0.2, 0, 0, 0] });
  // a block's shows the focuses it has
  const block = newRun({ id: "b", workId: "a", name: "A", fill: { minutes: 45, text: "", block: null }, way: "split", today: "2026-12-07", minute: 600, now: T0 });
  expect(now(block, 30)).toMatchObject({ nth: 2, set: [1, 0.25] });
});

it("other lengths hold for the one going too", () => {
  setPomodoroRun({ ...timer("focus"), startedAt: Date.now() - 60_000 });
  setRhythmNow({ focus: 50, rest: 10, long: 20, every: 3 });
  const s = runState(pomodoroRun()!, Date.now());
  expect(Math.round(s.left / 60_000)).toBe(49);
  expect(pomodoroNow(pomodoroRun()!, s)!.set).toHaveLength(3);
  setPomodoroRun(null);
  expect(pomodoroRhythm().focus).toBe(50);
});
