/**
 * Typical-week time grid: 7 days (Mon first) × 48 half-hour cells, each "1"
 * (available) or "0" (not available), stored as one string per day.
 *
 * It is an optional, finer way to describe `capacity.weekday`: when a grid is
 * present, weekday hours are derived from it (and kept in sync on every edit),
 * so the scheduler keeps reading plain hours. Later the grid can also give the
 * intra-day layout real clock times.
 */
export const CELL_HOURS = 0.5;
export const CELLS_PER_DAY = 24 / CELL_HOURS; // 48

export type WeekGrid = string[]; // length 7, each /^[01]{48}$/

export const DAY_PATTERN = /^[01]{48}$/;

export function emptyGrid(): WeekGrid {
  return Array.from({ length: 7 }, () => "0".repeat(CELLS_PER_DAY));
}

export function cellsToHours(day: string): number {
  let n = 0;
  for (const c of day) if (c === "1") n++;
  return n * CELL_HOURS;
}

export function gridToWeekday(grid: WeekGrid): number[] {
  return grid.map(cellsToHours);
}

/**
 * Seed a grid from plain weekday hours: one contiguous block per day starting
 * at `startHour` (pushed earlier when it would run past midnight).
 */
export function gridFromWeekday(weekday: number[], startHour = 9): WeekGrid {
  return weekday.map((h) => {
    const n = Math.min(CELLS_PER_DAY, Math.round(h / CELL_HOURS));
    const start = Math.max(0, Math.min(startHour / CELL_HOURS, CELLS_PER_DAY - n));
    return "0".repeat(start) + "1".repeat(n) + "0".repeat(CELLS_PER_DAY - start - n);
  });
}

/** Set every cell in the rectangle (inclusive) to `value`. */
export function paintRect(grid: WeekGrid, d0: number, c0: number, d1: number, c1: number, value: boolean): WeekGrid {
  const [da, db] = d0 <= d1 ? [d0, d1] : [d1, d0];
  const [ca, cb] = c0 <= c1 ? [c0, c1] : [c1, c0];
  const ch = value ? "1" : "0";
  return grid.map((row, d) => (d < da || d > db ? row : row.slice(0, ca) + ch.repeat(cb - ca + 1) + row.slice(cb + 1)));
}

export function copyDay(grid: WeekGrid, from: number, to: number[]): WeekGrid {
  return grid.map((row, d) => (to.includes(d) ? grid[from] : row));
}

/** "09:30" for cell 19. */
export function cellLabel(cell: number): string {
  const mins = cell * CELL_HOURS * 60;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

/** Contiguous available ranges of a day, as [startCell, endCellExclusive]. */
export function dayRanges(day: string): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= day.length; i++) {
    const on = day[i] === "1";
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      out.push([start, i]);
      start = -1;
    }
  }
  return out;
}
