import { describe, expect, it } from "vitest";
import { readFieldRef } from "./date-ref";
import { findEvents } from "./event-query";
import { emptyPlan } from "./examples";
import { readDate } from "./palette";
import { quickDates, readDateText } from "./quick-time";
import { readRelative } from "./relative-date";
import { readField } from "./task-fields";

const WED = "2026-12-09";
const day = (text: string, due = false) => readDate(text, WED, due);

describe("relative dates in the date fields", () => {
  it("next friday is the Friday of next week, from any day of this one", () => {
    expect(day("fri")).toBe("2026-12-11");
    expect(day("next friday")).toBe("2026-12-18");
    expect(day("Next Fri")).toBe("2026-12-18");
    expect(day("next monday")).toBe("2026-12-14");
    expect(readDate("next monday", "2026-12-14")).toBe("2026-12-21");
    expect(readDate("next sunday", "2026-12-13")).toBe("2026-12-20");
    expect(day("go to next friday")).toBe("2026-12-18");
    for (const es of ["próximo viernes", "el proximo viernes", "viernes que viene", "el viernes que viene"]) expect(day(es)).toBe("2026-12-18");
  });

  it("in so many days or weeks", () => {
    for (const x of ["in 3 days", "in three days", "en 3 días", "dentro de 3 dias", "dentro de tres días"]) expect(day(x)).toBe("2026-12-12");
    for (const x of ["in a week", "in 1 week", "en una semana"]) expect(day(x)).toBe("2026-12-16");
    expect(day("in 2 weeks")).toBe("2026-12-23");
    expect(day("in a day")).toBe("2026-12-10");
    for (const x of ["in 3", "in half days", "in 3 hours", "in days", "next", "next chapter", "next week or so"]) expect(day(x)).toBeNull();
  });

  it("next week is its Monday, and its Sunday for a deadline", () => {
    for (const x of ["next week", "próxima semana", "la semana que viene"]) {
      expect(day(x)).toBe("2026-12-14");
      expect(day(x, true)).toBe("2026-12-20");
    }
    expect(quickDates(WED, true).find((q) => q.label === "Next week")!.value).toBe("2026-12-20");
    expect(readDateText("Next week", WED, true)).toBe("2026-12-20");
    const ctx = { input: emptyPlan(WED), today: WED };
    expect(readField("deadline", "next week", ctx)).toMatchObject({ said: "Sun Dec 20" });
    expect(readField("start", "next week", ctx)).toMatchObject({ said: "Mon Dec 14" });
    expect(readFieldRef("next friday + 1 week", ctx)).toMatchObject({ ok: true, date: "2026-12-25" });
  });

  it("the search means the same days by the same words", () => {
    const p = emptyPlan(WED);
    for (const x of ["next friday", "in 3 days", "in 2 weeks", "próximo viernes"]) {
      const { from, to } = findEvents(`exam ${x}`, p, WED).query;
      expect([from, to]).toEqual([day(x), day(x)]);
    }
    const { from, to } = findEvents("next week", p, WED).query;
    expect([from, to]).toEqual([day("next week"), day("next week", true)]);
    expect(readRelative(["next", "week", "exam"], WED)).toEqual({ from, to, n: 2 });
  });
});
