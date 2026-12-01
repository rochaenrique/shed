import { describe, expect, it } from "vitest";
import { formatDuration, parseDuration, type DurationUnit } from "./duration";

const mins = (raw: string, unit?: DurationUnit, allow?: DurationUnit[]) => {
  const r = parseDuration(raw, unit, allow);
  return r.ok ? r.minutes : r.error;
};

describe("parseDuration", () => {
  it.each([
    ["1h", 60],
    ["20min", 20],
    ["20m", 20],
    ["1h20m", 80],
    ["1h 20m", 80],
    ["1 h 20 min", 80],
    ["1h20", 80],
    ["1:30", 90],
    ["0:45", 45],
    ["1.5h", 90],
    ["1,5h", 90],
    ["2 hours", 120],
    ["2 horas", 120],
    ["45 minutos", 45],
    ["2d", 2880],
    ["3 días", 4320],
    ["1w", 10080],
    ["1w 2d", 12960],
    ["2d4", 2880 + 240],
    ["  90m  ", 90],
    ["1H30M", 90],
  ])("%s → %i minutes", (raw, expected) => {
    expect(mins(raw)).toBe(expected);
  });

  it("reads a bare number in the field's unit", () => {
    expect(mins("90", "m")).toBe(90);
    expect(mins("2", "h")).toBe(120);
    expect(mins("1.5", "h")).toBe(90);
    expect(mins("3", "d")).toBe(4320);
  });

  it("refuses what it can't read, with a hint", () => {
    expect(mins("")).toMatch(/Type a length/);
    expect(mins("abc")).toMatch(/Can't read/);
    expect(mins("1x")).toMatch(/"x" isn't a unit/);
    expect(mins("1h 2h")).toMatch(/twice/);
    expect(mins("1h-20m")).toMatch(/Can't read/);
    expect(mins("20m5")).toMatch(/Can't read/);
  });

  it("keeps to the units a field allows", () => {
    expect(mins("1w", "m", ["m", "h"])).toMatch(/takes minutes or hours/);
    expect(mins("2h", "m", ["m", "h"])).toBe(120);
  });
});

describe("formatDuration", () => {
  it.each([
    [80, "h", "1h20m"],
    [45, "h", "45m"],
    [120, "h", "2h"],
    [0, "h", "0m"],
    [30 * 60, "h", "30h"],
    [2880, "d", "2d"],
    [2880 + 240, "d", "2d 4h"],
    [12960, "w", "1w 2d"],
    [0, "d", "0d"],
    [15, "h", "15m"],
  ] as [number, DurationUnit, string][])("%i in %s → %s", (m, largest, text) => {
    expect(formatDuration(m, largest)).toBe(text);
  });

  it("prints what parses back to the same length", () => {
    for (const m of [5, 15, 45, 60, 75, 90, 135, 600, 1440, 1500, 10080 + 60])
      for (const u of ["h", "d", "w"] as DurationUnit[]) expect(mins(formatDuration(m, u))).toBe(m);
  });
});
