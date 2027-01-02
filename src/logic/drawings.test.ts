import { afterEach, describe, expect, it } from "vitest";
import { addDays } from "@/core/dates";
import { setDevice } from "./device";
import { animationByDate, ANIMATIONS, chooseForDays, dayAnimation, dayChoice, EACH_DAY, endOf, knownAnimation, randomAnimation, stepAt } from "./drawings";

const store = new Map<string, string>();
const device = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), remove: (k: string) => void store.delete(k), desktop: () => false, narrow: () => false, send: () => {} };
afterEach(() => (store.clear(), setDevice(null)));

describe("the pictures", () => {
  it("each have steps that begin at nothing done and come in order", () => {
    for (const { id, steps } of ANIMATIONS) {
      expect(steps[0].at, id).toBe(0);
      expect(steps.every((s, i) => !i || s.at > steps[i - 1].at) && steps.at(-1)!.at < 100, id).toBe(true);
      expect(stepAt(id, 0, false)).toBe(0);
      expect(stepAt(id, 100, false)).toBe(steps.length - 1);
      expect(stepAt(id, 100, true)).toBe(endOf(id));
    }
  });
  it("at random is never the one it has", () => {
    for (const a of ANIMATIONS) for (const dice of [0, 0.3, 0.999999, 1]) expect(randomAnimation(a.id, dice)).not.toBe(a.id);
    expect(knownAnimation("from-a-newer-app")).toBeNull();
  });
});

describe("the day's picture", () => {
  it("a different one each day: never the same two days in a row, and all of them come round", () => {
    const days = Array.from({ length: 400 }, (_, i) => animationByDate(addDays("2027-01-01", i)));
    expect(days.some((d, i) => i > 0 && d === days[i - 1])).toBe(false);
    for (const { id } of ANIMATIONS) expect(days.filter((d) => d === id).length).toBeGreaterThan(50);
    expect(animationByDate("2027-01-05")).toBe(days[4]);
  });
  it("is the car until one is picked, and a word it doesn't know is the car too", () => {
    setDevice(device);
    expect(dayChoice()).toBe("car");
    chooseForDays("moon");
    expect(dayAnimation("2027-01-05", dayChoice())).toBe("moon");
    chooseForDays(EACH_DAY);
    expect(dayAnimation("2027-01-05", dayChoice())).toBe(animationByDate("2027-01-05"));
    store.set("shed.progressDay", "volcano");
    expect(dayChoice()).toBe("car");
  });
});
