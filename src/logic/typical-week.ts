import { WEEKDAY_SHORT } from "@/core/dates";
import { fmtH } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { parseWeekText, weekToText, type ParseResult } from "@/core/text-format";
import { CELL_HOURS, CELLS_PER_DAY, cellLabel, copyDay, dayRanges, emptyGrid, gridFromWeekday, gridToWeekday, paintRect, type WeekGrid } from "@/core/week-grid";

/**
 * The typical week (core/week-grid.ts): how much time each weekday has, as plain hours or as a grid of half-hour
 * cells painted free. The hours always follow the grid when there is one.
 */
export type { WeekGrid };
type Capacity = PlanInput["capacity"];

/** Half-hour cells in a day. */
export const CELLS = CELLS_PER_DAY;

/** A range of cells, days `d0`–`d1` and cells `c0`–`c1`, both ends in it, in any order. */
export interface CellRange {
  d0: number;
  c0: number;
  d1: number;
  c1: number;
}

/** The free ranges of a day, in cells (the end isn't in it), with how long each is. */
export const freeRanges = (day: string) => dayRanges(day).map(([from, to]) => ({ from, to, length: fmtH((to - from) * CELL_HOURS) }));
/** Its free hours. */
export const freeHours = (day: string) => gridToWeekday([day])[0];
/** Each day's free hours and the week's, as text. */
export function weekTotals(grid: WeekGrid) {
  const hours = gridToWeekday(grid);
  return { days: hours.map(fmtH), week: fmtH(hours.reduce((a, b) => a + b, 0)) };
}
/** The grid to start from: the week's own, or its hours as one block a day. */
export const startingGrid = (c: Capacity): WeekGrid => c.weekGrid ?? gridFromWeekday(c.weekday);

// ───────────── painting ─────────────

export type Brush = "auto" | "available" | "busy";
/** What the brush paints from a cell on: Toggle takes the opposite of where the range started. */
export const brushValue = (grid: WeekGrid, brush: Brush, d: number, c: number) => (brush === "auto" ? grid[d][c] !== "1" : brush === "available");
export const paintCells = (grid: WeekGrid, r: CellRange, free: boolean): WeekGrid => paintRect(grid, r.d0, r.c0, r.d1, r.c1, free);
export const addWorkingHours = (grid: WeekGrid): WeekGrid => paintRect(grid, 0, 18, 4, 33, true);
export const mondayToFriday = (grid: WeekGrid): WeekGrid => copyDay(grid, 0, [1, 2, 3, 4]);
export const saturdayToSunday = (grid: WeekGrid): WeekGrid => copyDay(grid, 5, [6]);
export const noFreeTime = (): WeekGrid => emptyGrid();

/** "09:30" for cell 19. */
export const cellTime = (c: number) => cellLabel(c);
const freeText = (free: boolean) => (free ? "work time" : "not work time");
/** "Mon 09:00–09:30" */
export const cellText = (d: number, c: number) => `${WEEKDAY_SHORT[d]} ${cellLabel(c)}–${cellLabel(c + 1)}`;
/** "Mon 09:00–09:30 work time" */
export const cellState = (d: number, c: number, free: boolean) => `${cellText(d, c)} ${freeText(free)}`;

/** "Mon–Wed 09:00–12:30 · 3h30 each → work time" while painting a rectangle. */
export function paintText(g: CellRange, free: boolean): string {
  const [da, db] = g.d0 <= g.d1 ? [g.d0, g.d1] : [g.d1, g.d0];
  const [ca, cb] = g.c0 <= g.c1 ? [g.c0, g.c1] : [g.c1, g.c0];
  const days = da === db ? WEEKDAY_SHORT[da] : `${WEEKDAY_SHORT[da]}–${WEEKDAY_SHORT[db]}`;
  const dur = fmtH((cb - ca + 1) * CELL_HOURS);
  return `${days} ${cellLabel(ca)}–${cellLabel(cb + 1)} · ${dur}${da === db ? "" : " each"} → ${freeText(free)}`;
}

/** What the keyboard's cursor is on, read out: "Mon 09:00 not work time, range Mon–Tue 09:00–10:30". `range`: in order, null when it's one cell. */
export const cursorText = (grid: WeekGrid, d: number, c: number, range: CellRange | null) =>
  `${WEEKDAY_SHORT[d]} ${cellLabel(c)} ${freeText(grid[d][c] === "1")}${range ? `, range ${WEEKDAY_SHORT[range.d0]}${range.d1 !== range.d0 ? `–${WEEKDAY_SHORT[range.d1]}` : ""} ${cellLabel(range.c0)}–${cellLabel(range.c1 + 1)}` : ""}`;

// ───────────── edits ─────────────

/** The whole grid; the hours follow it. */
export function setGrid(d: PlanInput, grid: WeekGrid) {
  d.capacity.weekGrid = grid;
  d.capacity.weekday = gridToWeekday(grid);
}
/** Free time painted or erased on the week. */
export const paintWeek = (d: PlanInput, r: CellRange, free: boolean) => setGrid(d, paintCells(startingGrid(d.capacity), r, free));
/** Keep the hours per day but forget the exact times. */
export const forgetTimes = (d: PlanInput) => void delete d.capacity.weekGrid;
/** The hours of some weekdays, each from what it has. */
export function changeHours(d: PlanInput, days: number[], to: (hours: number) => number) {
  for (const i of days) d.capacity.weekday[i] = to(d.capacity.weekday[i]);
}
/** The most work on a weekday (null: no limit). */
export function setWorkCap(d: PlanInput, day: number, hours: number | null) {
  const next = [...(d.capacity.workCap ?? Array(7).fill(null))];
  next[day] = hours;
  if (next.every((x) => x === null)) delete d.capacity.workCap;
  else d.capacity.workCap = next;
}

// ───────────── as text ─────────────

type WeekText = Pick<Capacity, "weekday" | "weekGrid" | "workCap">;
export const weekText = (c: Capacity) => weekToText(c);
export const readWeekText = (text: string): ParseResult<WeekText> => parseWeekText(text);
/** The text the week has once what was typed is in. */
export const weekTextWith = (c: Capacity, v: WeekText) => weekToText({ ...c, weekday: v.weekday, weekGrid: v.weekGrid, workCap: v.workCap });
export function setWeek(d: PlanInput, v: WeekText) {
  d.capacity.weekday = v.weekday;
  if (v.weekGrid) d.capacity.weekGrid = v.weekGrid;
  else delete d.capacity.weekGrid;
  if (v.workCap) d.capacity.workCap = v.workCap;
  else delete d.capacity.workCap;
}
