import { inRange, weekdayIndex, type ISODate } from "./dates";
import type { CalendarEvent, PlanInput } from "./schema";
import { CELL_HOURS, dayRanges } from "./week-grid";

/**
 * Events (TODO 4, 4b, 5): timed blocks that take time off a day. Compile asks
 * for each date's occurrences and free clock windows; the solver only ever
 * sees the hours that are left.
 *
 * Times are minutes since midnight on the date (no time zones yet).
 */

export type Interval = [start: number, end: number];

export interface Occurrence {
  eventId: string;
  date: ISODate;
  title: string;
  category: string;
  start: number;
  end: number;
  /** minutes blocked before / after */
  before: number;
  after: number;
  /** "moved": a one-off time change; "replaced": another title/category in the same slot */
  change?: "moved" | "replaced";
  /** a flexible event placed away from its preferred time, by this many minutes (+ later) */
  shift?: number;
  /** a flexible event with no free time within its range: it stays put, overlapping this (a title) */
  stuck?: string;
}

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toClock = (min: number) => {
  const m = Math.max(0, Math.min(24 * 60, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Does a repeating or one-off event happen on `date` (before changes and holidays)? */
export function happensOn(e: CalendarEvent, date: ISODate, horizon: PlanInput["horizon"]): boolean {
  if (e.date !== undefined) return e.date === date;
  if (!e.weekdays?.includes(weekdayIndex(date))) return false;
  return inRange(date, e.from ?? horizon.start, e.to ?? horizon.end);
}

/**
 * Occurrences on a date after one-off changes and holidays. Cancelled ones are
 * left out unless `withCancelled`, in which case they come back flagged.
 */
export function occurrencesOn(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon">, date: ISODate): Occurrence[];
export function occurrencesOn(
  input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon">,
  date: ISODate,
  withCancelled: true,
): (Occurrence & { cancelled?: "change" | "holiday" })[];
export function occurrencesOn(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon">, date: ISODate, withCancelled = false) {
  const out: (Occurrence & { cancelled?: "change" | "holiday" })[] = [];
  const holidays = input.holidays.filter((h) => inRange(date, h.from, h.to));
  for (const e of input.events) {
    if (!happensOn(e, date, input.horizon)) continue;
    const ch = input.eventChanges.find((c) => c.eventId === e.id && c.date === date);
    const o: Occurrence & { cancelled?: "change" | "holiday" } = {
      eventId: e.id,
      date,
      title: ch?.title ?? e.title,
      category: ch?.category ?? e.category,
      start: toMinutes(ch?.start ?? e.start),
      end: toMinutes(ch?.end ?? e.end),
      before: e.before ?? 0,
      after: e.after ?? 0,
    };
    if (ch && (ch.title !== undefined || ch.category !== undefined)) o.change = "replaced";
    else if (ch && (ch.start !== undefined || ch.end !== undefined)) o.change = "moved";
    // a replacement keeps its slot through a holiday (an exam during a no-class week still happens)
    if (ch?.cancel) o.cancelled = "change";
    else if (o.change !== "replaced" && holidays.some((h) => h.categories.some((c) => c.toLowerCase() === e.category.toLowerCase()))) o.cancelled = "holiday";
    if (o.cancelled && !withCancelled) continue;
    out.push(o);
  }
  placeFlexible(input.events, out);
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Flexible events (routines) go to the free time closest to their preferred
 * time, within how far they may move, around the day's fixed events and their
 * buffers (and each other, in order of preferred time). With no room they
 * stay at their preferred time.
 */
function placeFlexible(events: CalendarEvent[], day: (Occurrence & { cancelled?: unknown })[]): void {
  const byId = new Map(events.map((e) => [e.id, e]));
  const isFlex = (o: Occurrence) => !!byId.get(o.eventId)?.flex && !o.change;
  const live = day.filter((o) => !o.cancelled);
  const flex = live.filter(isFlex).sort((a, b) => a.start - b.start);
  if (!flex.length) return;
  const busy: { iv: Interval; title: string }[] = live.filter((o) => !isFlex(o)).map((o) => ({ iv: [o.start - o.before, o.end + o.after], title: o.title }));
  const clash = (a: number, b: number) => busy.find(({ iv: [s, e] }) => b > s && a < e);
  const free = (a: number, b: number) => !clash(a, b);
  for (const o of flex) {
    const f = byId.get(o.eventId)!.flex!;
    const dur = o.end - o.start;
    const at = o.start;
    const options: number[] = [];
    for (let t = Math.max(0, at - f.earlier); t <= Math.min(24 * 60 - dur, at + f.later); t += 15) options.push(t);
    options.sort((x, y) => Math.abs(x - at) - Math.abs(y - at) || x - y);
    const t = options.find((x) => free(x - o.before, x + dur + o.after));
    if (t !== undefined && t !== at) {
      o.start = t;
      o.end = t + dur;
      o.shift = t - at;
    }
    if (t === undefined) {
      const c = clash(at - o.before, at + dur + o.after);
      if (c) o.stuck = c.title;
    }
    busy.push({ iv: [o.start - o.before, o.end + o.after], title: o.title });
  }
}

/** Busy intervals of a day's occurrences, buffers included, merged. */
export function busyIntervals(occ: Occurrence[]): Interval[] {
  return merge(occ.map((o) => [Math.max(0, o.start - o.before), Math.min(24 * 60, o.end + o.after)] as Interval));
}

export function merge(xs: Interval[]): Interval[] {
  const sorted = xs.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function subtract(from: Interval[], busy: Interval[]): Interval[] {
  let out = from.map((x) => [...x] as Interval);
  for (const [a, b] of busy) {
    out = out.flatMap(([s, e]): Interval[] => {
      if (b <= s || a >= e) return [[s, e]];
      const parts: Interval[] = [];
      if (a > s) parts.push([s, a]);
      if (b < e) parts.push([b, e]);
      return parts;
    });
  }
  return out;
}

export const total = (xs: Interval[]) => xs.reduce((s, [a, b]) => s + (b - a), 0);

/** Start of the day's time when there is no week grid (matches `gridFromWeekday`). */
export const DEFAULT_DAY_START = 9 * 60;

/**
 * A date's free clock windows and hours after events, before dated changes.
 *
 * - With a week grid: the grid's available ranges minus the events, so a
 *   class in time that was already unavailable doesn't count twice.
 * - Without one, the weekday hours are the day's total and include events: an
 *   event takes its length off, and the rest is laid out from 09:00 around it.
 */
export function freeWindows(gridDay: string | undefined, weekdayHours: number, busy: Interval[]): { windows: Interval[]; hours: number } {
  if (gridDay) {
    const base = dayRanges(gridDay).map(([a, b]) => [a * CELL_HOURS * 60, b * CELL_HOURS * 60] as Interval);
    const windows = subtract(base, busy);
    return { windows, hours: total(windows) / 60 };
  }
  const left = Math.max(0, weekdayHours * 60 - total(busy));
  return { windows: pour(left, busy, DEFAULT_DAY_START), hours: left / 60 };
}

/** `minutes` of free time laid out from `start`, skipping busy intervals (wrapping to earlier hours if the day runs out). */
export function pour(minutes: number, busy: Interval[], start: number): Interval[] {
  const out: Interval[] = [];
  let left = minutes;
  const free = subtract([[start, 24 * 60]], busy).concat(subtract([[0, start]], busy));
  for (const [a, b] of free) {
    if (left <= 0) break;
    const take = Math.min(left, b - a);
    out.push([a, a + take]);
    left -= take;
  }
  return merge(out);
}

/**
 * Fit windows to a day's final hours after dated changes: trimmed from the end
 * when there is less time, extended after the last window when there is more.
 */
export function fitWindows(windows: Interval[], hours: number, busy: Interval[]): Interval[] {
  const want = Math.round(hours * 60);
  const have = total(windows);
  if (want === have) return windows;
  if (want < have) {
    const out: Interval[] = [];
    let left = want;
    for (const [a, b] of windows) {
      if (left <= 0) break;
      const take = Math.min(left, b - a);
      out.push([a, a + take]);
      left -= take;
    }
    return out;
  }
  const after = windows.length ? windows[windows.length - 1][1] : DEFAULT_DAY_START;
  return merge([...windows, ...pour(want - have, [...busy, ...windows], after)]);
}

/** Named times of day for `when:`; minutes. */
export const TIMES_OF_DAY: Record<string, Interval> = { morning: [6 * 60, 12 * 60], afternoon: [12 * 60, 18 * 60], evening: [18 * 60, 24 * 60] };

export function whenRange(when: string | undefined): Interval | null {
  if (!when) return null;
  if (TIMES_OF_DAY[when]) return TIMES_OF_DAY[when];
  const m = when.match(/^(\d\d:\d\d)-(\d\d:\d\d)$/);
  return m ? [toMinutes(m[1]), toMinutes(m[2])] : null;
}
