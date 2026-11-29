import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { PlanInputSchema } from "./schema";
import { cellLabel, copyDay, dayRanges, emptyGrid, gridFromWeekday, gridToWeekday, paintRect } from "./week-grid";

describe("week grid", () => {
  it("round-trips plain weekday hours (half-hour resolution)", () => {
    const weekday = [7, 7, 6.5, 0, 4, 2, 24];
    expect(gridToWeekday(gridFromWeekday(weekday))).toEqual(weekday);
  });

  it("seeds one block from the start hour, shifted earlier if it would pass midnight", () => {
    const [mon, , , , , , sun] = gridFromWeekday([2, 0, 0, 0, 0, 0, 20], 9);
    expect(dayRanges(mon)).toEqual([[18, 22]]); // 09:00–11:00
    expect(dayRanges(sun)).toEqual([[8, 48]]); // 04:00–24:00
  });

  it("paints rectangles in any drag direction", () => {
    const g = paintRect(emptyGrid(), 2, 20, 0, 18, true);
    expect(gridToWeekday(g)).toEqual([1.5, 1.5, 1.5, 0, 0, 0, 0]);
    expect(gridToWeekday(paintRect(g, 1, 19, 1, 19, false))).toEqual([1.5, 1, 1.5, 0, 0, 0, 0]);
  });

  it("copies a day onto others", () => {
    const g = copyDay(gridFromWeekday([3, 0, 0, 0, 0, 0, 0]), 0, [1, 2, 3, 4]);
    expect(gridToWeekday(g)).toEqual([3, 3, 3, 3, 3, 0, 0]);
  });

  it("labels cells as clock times", () => {
    expect(cellLabel(0)).toBe("00:00");
    expect(cellLabel(19)).toBe("09:30");
    expect(cellLabel(48)).toBe("24:00");
  });

  it("is optional in the schema and validated when present", () => {
    const p = emptyPlan("2026-12-07");
    expect(PlanInputSchema.safeParse(p).success).toBe(true);
    p.capacity.weekGrid = emptyGrid();
    expect(PlanInputSchema.safeParse(p).success).toBe(true);
    p.capacity.weekGrid = ["01"];
    expect(PlanInputSchema.safeParse(p).success).toBe(false);
  });
});
