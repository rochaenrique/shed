import { describe, expect, it } from "vitest";
import { editRange, readRange, shiftRange, writeRange } from "./time-range";

const r = { start: 19 * 60, end: 20 * 60 + 15 }; // 19:00-20:15, 75 min

describe("editing a time range with a lock", () => {
  it("length locked: changing the start or the end moves it", () => {
    expect(editRange(r, "start", 18 * 60, "duration")).toEqual({ start: 18 * 60, end: 19 * 60 + 15 });
    expect(editRange(r, "end", 21 * 60, "duration")).toEqual({ start: 19 * 60 + 45, end: 21 * 60 });
  });

  it("start locked: the end or the length grow it from the start", () => {
    expect(editRange(r, "end", 21 * 60, "start")).toEqual({ start: 19 * 60, end: 21 * 60 });
    expect(editRange(r, "duration", 120, "start")).toEqual({ start: 19 * 60, end: 21 * 60 });
  });

  it("end locked: the start or the length grow it back from the end", () => {
    expect(editRange(r, "start", 18 * 60, "end")).toEqual({ start: 18 * 60, end: 20 * 60 + 15 });
    expect(editRange(r, "duration", 120, "end")).toEqual({ start: 18 * 60 + 15, end: 20 * 60 + 15 });
  });

  it("nothing locked: a new start keeps the length, a new end or length keeps the start", () => {
    expect(editRange(r, "start", 18 * 60, null)).toEqual({ start: 18 * 60, end: 19 * 60 + 15 });
    expect(editRange(r, "end", 21 * 60, null)).toEqual({ start: 19 * 60, end: 21 * 60 });
    expect(editRange(r, "duration", 30, null)).toEqual({ start: 19 * 60, end: 19 * 60 + 30 });
  });

  it("editing the locked one moves the range", () => {
    expect(editRange(r, "start", 18 * 60, "start")).toEqual({ start: 18 * 60, end: 19 * 60 + 15 });
    expect(editRange(r, "end", 21 * 60, "end")).toEqual({ start: 19 * 60 + 45, end: 21 * 60 });
  });

  it("stays inside the day and never shorter than 5 minutes", () => {
    expect(editRange(r, "end", 18 * 60, "start")).toEqual({ start: 19 * 60, end: 19 * 60 + 5 });
    expect(shiftRange(r, 10 * 60)).toEqual({ start: 24 * 60 - 75, end: 24 * 60 });
    expect(shiftRange(r, -24 * 60)).toEqual({ start: 0, end: 75 });
    expect(editRange(r, "duration", 0, "end")).toEqual({ start: 20 * 60 + 10, end: 20 * 60 + 15 });
  });

  it("reads and writes the text form", () => {
    expect(readRange("19:00-20:15")).toEqual(r);
    expect(writeRange(r)).toBe("19:00-20:15");
    expect(readRange("20:00-19:00")).toBeNull();
  });
});
