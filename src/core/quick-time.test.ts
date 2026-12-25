import { describe, expect, it } from "vitest";
import { quickDates, quickRanges, quickTimes, readDateText, readTime } from "./quick-time";

// Mon Dec 14 2026, 10:07
const TODAY = "2026-12-14";
const NOW = 10 * 60 + 7;

describe("quick times and typed times", () => {
  it("now and in a while, on the step; then the usual times of day", () => {
    const q = quickTimes(NOW, 5);
    expect(q.slice(0, 4).map((x) => [x.label, x.value])).toEqual([
      ["Now", "10:05"],
      ["In 15 min", "10:20"],
      ["In 30 min", "10:35"],
      ["In 1 hour", "11:05"],
    ]);
    expect(q.map((x) => x.label)).toContain("Evening");
  });

  it("late at night, the ones past midnight are left out", () => {
    expect(quickTimes(23 * 60 + 40).map((x) => x.label)).not.toContain("In 1 hour");
  });

  it("reads what people type", () => {
    expect(readTime("2pm", NOW)).toBe("14:00");
    expect(readTime("2:30 pm", NOW)).toBe("14:30");
    expect(readTime("12am", NOW)).toBe("00:00");
    expect(readTime("1430", NOW)).toBe("14:30");
    expect(readTime("9", NOW)).toBe("09:00");
    expect(readTime("noon", NOW)).toBe("12:00");
    expect(readTime("now", NOW)).toBe("10:07");
    expect(readTime("in 45m", NOW)).toBe("10:52");
    expect(readTime("+2h", NOW)).toBe("12:07");
    expect(readTime("25:00", NOW)).toBeNull();
    expect(readTime("13pm", NOW)).toBeNull();
    expect(readTime("soon", NOW)).toBeNull();
  });

  it("reads the time words in any case, and as people say them", () => {
    expect(readTime("Now", NOW)).toBe("10:07");
    expect(readTime("NOON", NOW)).toBe("12:00");
    expect(readTime("In 15 min", NOW)).toBe("10:22");
    expect(readTime("In 1 Hour", NOW)).toBe("11:07");
    expect(readTime("in one hour", NOW)).toBe("11:07");
    expect(readTime("In an hour", NOW)).toBe("11:07");
    expect(readTime("in half an hour", NOW)).toBe("10:37");
    expect(readTime("Next 15 minutes", NOW)).toBe("10:22");
    expect(readTime("next hour", NOW)).toBe("11:07");
    expect(readTime("Evening", NOW)).toBe("19:00");
    expect(readTime("2PM", NOW)).toBe("14:00");
    expect(readTime("in many hours", NOW)).toBeNull();
    expect(readTime("in 20 hours", NOW)).toBeNull();
  });
});

describe("quick dates and typed dates", () => {
  it("today, tomorrow, the weekend, next week (Monday), in a week, the end of the month", () => {
    expect(Object.fromEntries(quickDates(TODAY).map((q) => [q.label, q.value]))).toEqual({
      Today: "2026-12-14",
      Tomorrow: "2026-12-15",
      "This weekend": "2026-12-19",
      "Next week": "2026-12-21",
      "In a week": "2026-12-21",
      "In 2 weeks": "2026-12-28",
      "End of month": "2026-12-31",
    });
  });

  it("reads days by name, quick names and ISO dates", () => {
    expect(readDateText("2027-02-30", "2026-12-09")).toBeNull();
    expect(readDateText("fri", TODAY)).toBe("2026-12-18");
    expect(readDateText("tomorrow", TODAY)).toBe("2026-12-15");
    expect(readDateText("next week", TODAY)).toBe("2026-12-21");
    expect(readDateText("2027-01-04", TODAY)).toBe("2027-01-04");
    expect(readDateText("whenever", TODAY)).toBeNull();
  });
});

describe("quick ranges", () => {
  it("from now only on today", () => {
    expect(quickRanges(true, NOW)[0]).toEqual({ label: "Next hour", value: { start: 600, end: 660 } });
    expect(quickRanges(false, NOW).map((q) => q.label)).toEqual(["Morning", "Afternoon", "Evening", "All day"]);
  });
});
