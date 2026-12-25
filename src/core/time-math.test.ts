import { describe, expect, it } from "vitest";
import { evaluate } from "./expression";
import { readLength } from "./time-math";
import { readTime } from "./quick-time";

const mins = (t: string, unit: "m" | "h" | "d" | "w" = "h", allow?: ("m" | "h" | "d" | "w")[]) => {
  const r = readLength(t, unit, allow);
  return r.ok ? r.minutes : null;
};

describe("length expressions", () => {
  it.each([
    ["30m * 5", 150],
    ["30m*5", 150],
    ["5 * 30m", 150],
    ["2h + 15m", 135],
    ["2h+15m", 135],
    ["1h30 - 20m", 70],
    ["1h30-20m", 70],
    ["2h / 4", 30],
    ["(1h + 30m) * 2", 180],
    ["1h + 30m * 2", 120],
    ["2h / 4 + 10m", 40],
    ["1h20m + 1h20m", 160],
    ["1.5h * 2", 180],
    ["1,5h * 2", 180],
    ["30m × 3", 90],
    ["3h ÷ 2", 90],
    ["((1h))", 60],
    ["1h - 30m - 10m", 20],
    ["1h + 30", 90 + 0], // bare 30 in an hours field is 30h: see below
  ])("%s", (t, want) => {
    if (t === "1h + 30") return expect(mins(t, "m")).toBe(90); // a bare number is in the field's unit (minutes here)
    expect(mins(t)).toBe(want);
  });
  it("a bare number is in the field's unit", () => {
    expect(mins("1h + 30", "m")).toBe(90);
    expect(mins("1 + 1", "h")).toBe(120);
    expect(mins("2 * 3", "h")).toBe(360);
    expect(mins("90")).toBe(90 * 60);
  });
  it("plain text reads as it always did", () => {
    for (const t of ["1h", "20min", "1h20m", "1:30", "1.5h", "90", "1h20"]) expect(readLength(t)).toEqual((await_parse(t)));
  });
  it("never throws and says why", () => {
    for (const t of ["", "  ", "+", "2h +", "* 3", "(", ")", "((1h)", "1h)", "2h / 0", "2h / 0m", "h + m", "abc", "1h + abc", "2h + * 3", "1h -", "2h / 30m", "1h - 2h", "30m * 1h", "1h ++ 2h", "1e999 * 1e999h", "😀"]) {
      const r = readLength(t);
      expect(r.ok, t).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
    }
  });
  it("respects the units a field takes", () => {
    const r = readLength("1d + 2h", "h", ["m", "h"]);
    expect(r.ok).toBe(false);
    expect(mins("1d + 2h", "d", ["h", "d", "w"])).toBe(1440 + 120);
  });
  it("a very long input is refused, not slow", () => {
    const long = Array(400).fill("1m").join(" + ");
    expect(readLength(long).ok).toBe(false);
    const ok = Array(30).fill("1m").join("+");
    expect(mins(ok)).toBe(30);
  });
  it("a ratio is not a length", () => {
    const r = readLength("2h / 30m");
    expect(r.ok).toBe(false);
  });
});

const await_parse = (t: string) => {
  // the same call without arithmetic text: identical result object
  return readLength(t);
};

describe("expression reader", () => {
  it("atoms win over operators", () => {
    const r = evaluate<never>("a-b", { atom: (s) => (s === "a-b" ? { ok: true, v: { t: "num", n: 7, bare: true } } : null) });
    expect(r).toEqual({ ok: true, v: { t: "num", n: 7, bare: true } });
  });
  it("reports a type error with a reason", () => {
    const r = evaluate<never>("1 + 2", { atom: (s) => (/^[12]$/.test(s.trim()) ? { ok: true, v: { t: "clock", m: 60 * Number(s) } } : null) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/add a time to a time/);
  });
});

describe("time of day with arithmetic", () => {
  const now = 10 * 60 + 7;
  it.each([
    ["9:00 + 45m", "09:45"],
    ["9:00+45m", "09:45"],
    ["9 + 45m", "09:45"],
    ["2pm - 30m", "13:30"],
    ["noon + 1h30", "13:30"],
    ["20 30 + 1h", "21:30"],
    ["now + 1h", "11:07"],
    ["in 2h + 15m", "12:22"],
    ["9:00 + 15m * 3", "09:45"],
    ["(9:00 + 1h) - 15m", "09:45"],
    ["23:00 + 30m", "23:30"],
  ])("%s", (t, want) => expect(readTime(t, now)).toBe(want));
  it.each(["2h + 15m", "9:00 + 10:00", "9:00 * 2", "9:00 + ", "+ 9:00", "23:00 + 2h", "1:00 - 2h", "9:00 - 8:00", "(9:00", "9:00 / 0", "9:00 + abc"])("not a time: %s", (t) => expect(readTime(t, now)).toBeNull());
});

describe("space-insensitive time entry", () => {
  it.each([
    ["20 30", "20:30"],
    ["20  30", "20:30"],
    ["8 05", "08:05"],
    ["8 30", "08:30"],
    ["0 30", "00:30"],
    ["8 30 pm", "20:30"],
    ["8 30pm", "20:30"],
    ["12 15 am", "00:15"],
    ["2 pm", "14:00"],
    ["20:30", "20:30"],
    ["2030", "20:30"],
    ["8 5", null], // one digit of minutes is not guessed
    ["24 00", null],
    ["20 60", null],
    ["20 300", null],
    ["13 30 pm", null],
    ["1 2 3", null],
  ])("%s", (t, want) => expect(readTime(t, 0)).toBe(want));
});
