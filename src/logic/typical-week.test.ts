import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { addWorkingHours, brushValue, cellState, changeHours, cursorText, forgetTimes, freeRanges, mondayToFriday, noFreeTime, paintCells, paintText, readWeekText, setGrid, setWeek, setWorkCap, startingGrid, weekText, weekTextWith, weekTotals } from "./typical-week";

it("paints cells, says what they are, and counts the week", () => {
  const g = addWorkingHours(noFreeTime());
  expect(weekTotals(g)).toEqual({ days: ["8h", "8h", "8h", "8h", "8h", "0m", "0m"], week: "40h" });
  const lunch = paintCells(g, { d0: 0, c0: 27, d1: 0, c1: 26 }, false);
  expect(freeRanges(lunch[0])).toEqual([{ from: 18, to: 26, length: "4h" }, { from: 28, to: 34, length: "3h" }]);
  expect(freeRanges(mondayToFriday(lunch)[4])).toHaveLength(2);
  expect([brushValue(g, "auto", 0, 18), brushValue(g, "auto", 0, 17), brushValue(g, "available", 0, 18), brushValue(g, "busy", 0, 17)]).toEqual([false, true, true, false]);
  expect(cellState(0, 18, true)).toBe("Mon 09:00–09:30 work time");
  expect(paintText({ d0: 2, c0: 24, d1: 0, c1: 18 }, true)).toBe("Mon–Wed 09:00–12:30 · 3h30 each → work time");
  expect(cursorText(g, 0, 17, null)).toBe("Mon 08:30 not work time");
  expect(cursorText(g, 1, 20, { d0: 0, c0: 18, d1: 1, c1: 20 })).toBe("Tue 10:00 work time, range Mon–Tue 09:00–10:30");
});

it("the hours follow the grid, and stay when its times are forgotten", () => {
  const d = emptyPlan("2026-12-07");
  setGrid(d, addWorkingHours(noFreeTime()));
  expect(d.capacity.weekday).toEqual([8, 8, 8, 8, 8, 0, 0]);
  forgetTimes(d);
  expect("weekGrid" in d.capacity).toBe(false);
  changeHours(d, [0, 5], (h) => h + 0.5);
  expect(d.capacity.weekday).toEqual([8.5, 8, 8, 8, 8, 0.5, 0]);
  expect(startingGrid(d.capacity)[0].indexOf("1")).toBe(18);
});

it("a limit on one day; none left, none kept", () => {
  const d = emptyPlan("2026-12-07");
  setWorkCap(d, 1, 4);
  expect(d.capacity.workCap).toEqual([null, 4, null, null, null, null, null]);
  setWorkCap(d, 1, null);
  expect("workCap" in d.capacity).toBe(false);
});

it("as text and back", () => {
  const d = emptyPlan("2026-12-07");
  const r = readWeekText("Mon 09:00-12:00\nTue 2h");
  if (!r.ok) throw new Error(r.errors.join());
  const after = weekTextWith(d.capacity, r.value);
  setWeek(d, r.value);
  expect(weekText(d.capacity)).toBe(after);
  expect(d.capacity.weekday.slice(0, 2)).toEqual([3, 2]);
});
