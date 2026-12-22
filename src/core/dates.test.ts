import { describe, expect, it } from "vitest";
import { addDays, dateRange, daysBetweenInclusive, inRange, isDate, weekdayIndex, weekStart } from "./dates";

describe("dates", () => {
  it("adds days across month, year and leap-day boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("is unaffected by DST transitions (UTC calendar days)", () => {
    // EU and US DST changes in 2026
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(dateRange("2026-03-07", "2026-03-10")).toHaveLength(4);
  });

  it("counts and lists inclusive ranges", () => {
    expect(daysBetweenInclusive("2026-12-07", "2026-12-07")).toBe(1);
    expect(daysBetweenInclusive("2026-12-07", "2026-12-13")).toBe(7);
    expect(dateRange("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(dateRange("2026-12-10", "2026-12-09")).toEqual([]);
  });

  it("uses Monday = 0 weekday indexing and Monday week starts", () => {
    expect(weekdayIndex("2026-12-07")).toBe(0); // Monday
    expect(weekdayIndex("2026-12-13")).toBe(6); // Sunday
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });

  it("a date is one that is on the calendar", () => {
    for (const d of ["2026-02-28", "2028-02-29", "2026-12-31"]) expect(isDate(d), d).toBe(true);
    for (const d of ["2026-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-00-10", "2026-01-00", "2026-1-5", "soon", ""]) expect(isDate(d), d).toBe(false);
  });

  it("checks inclusive ranges", () => {
    expect(inRange("2026-12-07", "2026-12-07", "2026-12-08")).toBe(true);
    expect(inRange("2026-12-09", "2026-12-07", "2026-12-08")).toBe(false);
  });
});
