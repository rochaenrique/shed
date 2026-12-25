import { addDays, daysBetweenInclusive, weekStart, type ISODate } from "./dates";
import { fixedKey, type CompiledBucket, type CompiledPlan } from "./compile";
import { QUANTUM } from "./layout";
import { resolveHorizon } from "./horizon";
import type { PlanInput } from "./schema";

/**
 * A two-level horizon (prototype, TODO "Longer plans" item 2; planning/two-level.md). Off unless
 * schedule() is given `coarse`.
 *
 * - Near: days up to `nearEnd` are planned day by day, as without this option.
 * - Far: the days after it are grouped into cells, calendar weeks (Mon–Sun) and, past
 *   `monthAfterWeeks`, runs of four weeks. A cell has one amount of time per task (continuous,
 *   no session or "day used" switches), bounded by what the task could get on those days, and one
 *   capacity row: the sum of its days' hours. Demand, pace and deadlines still reach the far
 *   cells (DESIGN §4: whole days and amounts of time, linear, no binary per occurrence).
 * - Afterwards each far cell's hours are spread back onto its days (spreadCell) for display.
 */
export interface CoarseOptions {
  /**
   * How far the day-by-day window reaches:
   * - "deadline": the latest deadline among the plan's own work (not generated: repeats and work
   *   events make, ids with "@"), at least `minNearDays` and at most `maxNearDays` from today;
   * - a number: that many days from today.
   * Either way it's rounded up to a Sunday, so far cells are whole weeks.
   */
  near: "deadline" | number;
  /** far weeks this many weeks from today on are grouped by four; Infinity keeps weeks. Default 13 (~3 months) */
  monthAfterWeeks?: number;
  /** with "deadline", never less than this many days. Default 14 */
  minNearDays?: number;
  /**
   * with "deadline", never more than this many days (then up to that week's Sunday): a deadline months
   * out leaves the far cells to carry the rest instead of making the whole plan near. Default 56
   * (8 weeks; planning/two-level.md "Which near window"); Infinity: no cap
   */
  maxNearDays?: number;
  /**
   * A stable boundary (planning/two-level.md "A stable boundary"): the near window keeps the accepted
   * plan's end (Accepted.near) unless the deadlines (or the floor) need it later, or it is `hold` days or
   * more past what they need. So a small edit doesn't move weeks between cells and days, and the
   * boundary comes from the plan's inputs and log alone. Default 14; 0: always what the deadlines need.
   */
  hold?: number;
  /**
   * Deadlines, starts and review days inside a far cell (model.ts insideCell): a task due on a cell's
   * Wednesday gets at most what Monday to Wednesday hold, with what else must fit there; its review time,
   * at most what its review days hold. Default true; false: one capacity row per cell, as the prototype had.
   */
  inCell?: boolean;
  /**
   * The solver's stop gap (model.ts coarseAbsGap): from the near window's free cells, plus FAR_CELL_GAP per
   * far cell, under the cheapest quarter hour of unpaid work as before. Default false (as without coarse): on
   * the January draft the plan is now found late and the gap then closes at once, so it saved at most 0.3 s,
   * and it lets a little more of an accepted plan move for nothing (planning/two-level.md "The stop rule").
   */
  farGap?: boolean;
  /** false: solve the near window whole, without relax-and-fix (schedule.ts solveModel). Default true */
  relaxFix?: boolean;
  /**
   * Lazy repeats and generated work (compile.ts `lazy`, lazy.ts): occurrences that start more than
   * `lookahead` days after the near window, and have no state of their own (logged, pinned, done,
   * skipped), aren't made one by one: each series gets one task per far cell with their hours.
   * Default true; false makes every occurrence, as without this option.
   */
  lazy?: boolean;
  /** with `lazy`: days after the near window whose occurrences are still made one by one. Default 7 */
  lookahead?: number;
  /**
   * Compile from today (compile.ts `fromToday`, cutPast): settled days before today are left out of
   * the model; their hours come from the log as constants. Default true; false keeps them in the model.
   */
  fromToday?: boolean;
  /**
   * The day-by-day warnings (a routine that can't move clear of an event, a commute that doesn't fit its
   * gap, a travel time not set) only for the near window: far days are laid out from a cell's hours,
   * not planned at clock times, and the warnings come once their days are near. Far cells keep the
   * deadline checks (edfCheck) and their capacity row. Default true.
   */
  nearWarnings?: boolean;
}

/** CoarseOptions.maxNearDays's default: 8 weeks */
export const DEFAULT_MAX_NEAR_DAYS = 56;

/** PlanInput.coarse "auto" turns it on when the plan reaches more than this many days from today (six weeks). */
export const COARSE_AUTO_DAYS = 42;

/** The app's options: the near window to the latest deadline (capped at eight weeks), everything else as defaulted. */
export const APP_COARSE: CoarseOptions = { near: "deadline" };

export type CoarseMode = NonNullable<PlanInput["coarse"]>;

/**
 * Whether a plan is planned with far days by week (PlanInput.coarse), and how: the options schedule() takes,
 * or undefined for every day one by one. "auto" goes by the days from today (or the plan's start, if later)
 * to its end; planning past days too (`planAhead`) counts from the start.
 */
export function coarseFor(plan: Pick<PlanInput, "coarse" | "horizon" | "planAhead">, today: ISODate): CoarseOptions | undefined {
  const input = resolveHorizon(plan, today);
  const mode = input.coarse ?? "auto";
  if (mode === "off") return undefined;
  if (mode === "always") return APP_COARSE;
  const from = !input.planAhead && today > input.horizon.start ? today : input.horizon.start;
  return from <= input.horizon.end && daysBetweenInclusive(from, input.horizon.end) > COARSE_AUTO_DAYS ? APP_COARSE : undefined;
}

/** What "auto" comes to for this plan today (PlanInput.coarse), for the setting's note. */
export const coarseOn = (input: Pick<PlanInput, "coarse" | "horizon" | "planAhead">, today: ISODate) => coarseFor(input, today) !== undefined;

export interface FarCell {
  index: number;
  /** day indices, consecutive */
  days: number[];
}

export interface CoarseLayout {
  /** last day index planned day by day */
  nearEnd: number;
  cells: FarCell[];
  /** day index → cell index (-1 for near days) */
  cellOf: number[];
  /** capacity rows inside each cell, for deadlines, starts and review days mid-cell (CoarseOptions.inCell) */
  inCell: boolean;
  /** the stop gap from the near window, plus an allowance per far cell (CoarseOptions.farGap; model.ts coarseAbsGap) */
  farGap: boolean;
}

/** The last day of the near window, or null when it covers the whole plan (nothing to coarsen). */
export function nearEndDate(plan: CompiledPlan, o: CoarseOptions, today: ISODate): ISODate | null {
  const last = plan.days[plan.days.length - 1]?.date;
  return last ? nearEndFor(plan.buckets, plan.input.done, o, today, last, plan.input.accepted?.near) : null;
}

/** CoarseOptions.hold's default: two weeks */
export const DEFAULT_HOLD_DAYS = 14;

/**
 * nearEndDate from the buckets alone: compile's lazy pass (lazy.ts) asks it with the plan's own work
 * before the generated work is made. Generated work (ids with "@") never moves it. `anchor`: the near
 * window's end when the plan was accepted (Accepted.near), kept while it's within `hold` of what's needed.
 */
export function nearEndFor(buckets: CompiledBucket[], done: Map<string, string> | undefined, o: CoarseOptions, today: ISODate, last: ISODate, anchor?: ISODate): ISODate | null {
  let end: ISODate;
  let most = Infinity;
  if (o.near === "deadline") {
    const own = buckets.filter((b) => b.mode === "fixed" && b.demand > 0 && b.bucket.deadline !== undefined && !b.bucket.id.includes("@") && !done?.has(b.bucket.id));
    const latest = own.map((b) => b.to).sort().pop();
    const floor = addDays(today, (o.minNearDays ?? 14) - 1);
    end = latest && latest > floor ? latest : floor;
    // the floor wins over a cap below it
    most = Math.max(o.maxNearDays ?? DEFAULT_MAX_NEAR_DAYS, o.minNearDays ?? 14);
    if (Number.isFinite(most) && end > addDays(today, most - 1)) end = addDays(today, most - 1);
  } else end = addDays(today, o.near - 1);
  // to the Sunday of its week
  end = sunday(end);
  // hysteresis: keep the accepted plan's boundary while it's later than needed by less than `hold` days
  // (and within the cap); later than it is needed, it grows
  const hold = o.hold ?? DEFAULT_HOLD_DAYS;
  if (anchor && hold > 0) {
    const a = sunday(anchor);
    const cap = Number.isFinite(most) ? sunday(addDays(today, most - 1)) : "9999-12-31";
    if (a > end && a <= cap && daysBetweenInclusive(end, a) - 1 < hold) end = a;
  }
  return end >= last ? null : end;
}

const sunday = (d: ISODate) => addDays(weekStart(d), 6);

/** Four-week far cells start on Mondays a multiple of four weeks from this one, so they don't move as today does. */
export const CELL_EPOCH = "2025-01-06";
const onFourWeekGrid = (monday: ISODate) => ((daysBetweenInclusive(CELL_EPOCH, monday) - 1) / 7) % 4 === 0;

/**
 * The far cells' first days, from `first` (the day after the near window, a Monday) to `last`: a
 * cell per calendar week before `monthAfterWeeks` weeks from today, then four weeks to a cell. The
 * four-week cells sit on a fixed grid (CELL_EPOCH), so a day's cell doesn't change as today moves:
 * the weeks between `monthAfterWeeks` and the grid's next line stay week cells.
 */
export function farCellStarts(first: ISODate, last: ISODate, o: CoarseOptions, today: ISODate): ISODate[] {
  const after = o.monthAfterWeeks ?? 13;
  let monthFrom = Number.isFinite(after) ? addDays(weekStart(today), 7 * after) : "9999-12-31";
  while (monthFrom < "9999" && !onFourWeekGrid(monthFrom)) monthFrom = addDays(monthFrom, 7);
  const out: ISODate[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const monday = weekStart(date) === date;
    // a week cell before monthFrom; from there, a cell at each line of the four-week grid
    if (!out.length || (monday && (date < monthFrom || onFourWeekGrid(date)))) out.push(date);
  }
  return out;
}

/** The layout; `nearEnd` given (compile's lazy pass already chose it, CompiledPlan.nearEnd) is used as is. */
export function coarseLayout(plan: CompiledPlan, o: CoarseOptions, today: ISODate, nearEnd?: ISODate | null): CoarseLayout | null {
  const end = nearEnd === undefined ? nearEndDate(plan, o, today) : nearEnd;
  if (!end) return null;
  const ne = plan.days.findIndex((d) => d.date > end) - 1;
  if (ne < 0) return null;
  const starts = new Set(farCellStarts(plan.days[ne + 1].date, plan.days[plan.days.length - 1].date, o, today));
  const cellOf = plan.days.map(() => -1);
  const cells: FarCell[] = [];
  for (let d = ne + 1; d < plan.days.length; d++) {
    if (starts.has(plan.days[d].date)) cells.push({ index: cells.length, days: [] });
    const c = cells[cells.length - 1];
    c.days.push(d);
    cellOf[d] = c.index;
  }
  return { nearEnd: ne, cells, cellOf, inCell: o.inCell !== false, farGap: o.farGap === true };
}

/**
 * One far cell's hours per task, spread back onto its days: fixed days keep their hours; the rest
 * goes in whole sittings (the task's minimum session, at least a quarter hour) to the days with the
 * most room left, tightest tasks first, within each day's capacity and the task's own upper bound.
 * `parts`: hours of a task's that go on some of its days there (its review part, a summed task's
 * occurrences), placed before the rest, tightest first. What doesn't fit (rare: a task whose days are all full) goes to its roomiest day anyway.
 * Returns hours[bucket][k] for the cell's k-th day, quarter hours.
 */
export function spreadCell(
  plan: CompiledPlan,
  cell: FarCell,
  /** hours per bucket index for this cell, quarter hours (roundCells), fixed hours included */
  hours: Map<number, number>,
  upper: number[][],
  /** hours of a task's that belong on some of its days (the model's cellParts), placed first */
  parts: { b: number; days: number[]; hours: number }[] = [],
): { alloc: Map<number, number[]>; overflow: number } {
  const { days, buckets, fixed } = plan;
  const room = cell.days.map((d) => {
    let r = days[d].capacity;
    for (const b of buckets) r -= fixed.get(fixedKey(b.index, d)) ?? 0;
    return Math.max(0, r);
  });
  const alloc = new Map<number, number[]>();
  // what's free to place, per bucket, rounded to quarter hours (largest remainder, within the cell's room)
  const free = new Map<number, number>();
  for (const [b, h] of hours) {
    const fx = cell.days.reduce((s, d) => s + (fixed.get(fixedKey(b, d)) ?? 0), 0);
    alloc.set(b, cell.days.map((d) => fixed.get(fixedKey(b, d)) ?? 0));
    free.set(b, Math.max(0, floorQ(h - fx + 1e-9)));
  }
  const eligible = (b: number) => cell.days.map((d, k) => (fixed.has(fixedKey(b, d)) ? -1 : k)).filter((k) => k >= 0 && upper[b][cell.days[k]] > 0);
  // the parts first (review days, occurrences' windows; less what's fixed there), then everything else on any of its days
  const todo: { b: number; ks: number[]; hours: number }[] = [];
  for (const q of parts) {
    const on = new Set(q.days);
    const qfx = cell.days.reduce((s, d) => s + (on.has(d) ? (fixed.get(fixedKey(q.b, d)) ?? 0) : 0), 0);
    const want = Math.min(free.get(q.b) ?? 0, floorQ(q.hours - qfx + 1e-9));
    if (want <= 1e-9) continue;
    todo.push({ b: q.b, ks: eligible(q.b).filter((k) => on.has(cell.days[k])), hours: want });
    free.set(q.b, free.get(q.b)! - want);
  }
  const byTight = (x: { b: number; ks: number[] }, y: { b: number; ks: number[] }) => x.ks.length - y.ks.length || (buckets[x.b].to < buckets[y.b].to ? -1 : 1);
  todo.sort(byTight);
  todo.push(...[...free.keys()].filter((b) => free.get(b)! > 0).map((b) => ({ b, ks: eligible(b), hours: free.get(b)! })).sort(byTight));
  let overflow = 0;
  // deadlines with a time here: the tasks due by it share the day's hours before it
  const dues = (plan.dueRooms ?? []).filter((r) => r.day >= cell.days[0] && r.day <= cell.days.at(-1)!);
  for (const { b, ks, hours: h } of todo) {
    const row = alloc.get(b)!;
    let left = h;
    if (!ks.length) {
      overflow += left;
      continue;
    }
    const bk = buckets[b];
    const chunk = Math.max(QUANTUM, bk.minSession, bk.bucket.sitting?.min ?? 0);
    // an even share per eligible day, in whole sittings
    const share = Math.max(chunk, Math.ceil(left / ks.length / QUANTUM - 1e-9) * QUANTUM);
    const cap = (k: number) => Math.min(room[k], upper[b][cell.days[k]] - row[k], ...dues.filter((r) => r.day === cell.days[k] && r.buckets.includes(b)).map((r) => r.room - r.buckets.reduce((s, x) => s + (alloc.get(x)?.[k] ?? 0), 0)));
    for (let pass = 0; pass < 2 && left > 1e-9; pass++) {
      // whole sittings to the roomiest days; then what's left (under a sitting) tops up a day it already has
      const order = [...ks].sort((x, y) => (pass === 1 ? Number(row[y] > 0) - Number(row[x] > 0) : 0) || cap(y) - cap(x) || x - y);
      for (const k of order) {
        if (left <= 1e-9) break;
        const give = floorQ(Math.min(left, pass === 0 ? share : left, cap(k)));
        if (give <= 1e-9 || (pass === 0 && give < chunk - 1e-9)) continue;
        row[k] += give;
        room[k] -= give;
        left -= give;
      }
    }
    if (left > 1e-9) {
      const k = [...ks].sort((x, y) => upper[b][cell.days[y]] - row[y] - (upper[b][cell.days[x]] - row[x]))[0];
      row[k] += left;
      overflow += left;
    }
  }
  return { alloc, overflow };
}

const floorQ = (h: number) => Math.floor(h / QUANTUM + 1e-9) * QUANTUM;

/**
 * A task's far hours per cell to quarter hours, keeping its total: cumulative rounding along the
 * cells, so the task's sum is what the model gave it (rounded once), and each cell moves by under
 * a quarter hour.
 */
export function roundCells(hours: number[]): number[] {
  let cum = 0;
  let given = 0;
  return hours.map((h) => {
    cum += h;
    const to = Math.round(cum / QUANTUM + 1e-9) * QUANTUM;
    const q = Math.max(0, to - given);
    given += q;
    return q;
  });
}
