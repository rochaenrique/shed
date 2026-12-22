/**
 * Calendar-date helpers. All dates are ISO `YYYY-MM-DD` strings interpreted
 * as UTC calendar days, so no timezone or DST arithmetic can shift a day.
 */
export type ISODate = string;

const DAY_MS = 86_400_000;

export function toUTC(d: ISODate): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

export function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * DAY_MS);
}

/** Inclusive number of days from a to b (a == b → 1). */
export function daysBetweenInclusive(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS) + 1;
}

/** Inclusive list of dates from a to b. Empty if b < a. */
export function dateRange(a: ISODate, b: ISODate): ISODate[] {
  const n = daysBetweenInclusive(a, b);
  const out: ISODate[] = [];
  for (let i = 0; i < n; i++) out.push(addDays(a, i));
  return out;
}

/** Written YYYY-MM-DD and on the calendar: "2026-02-30" isn't (Date.parse reads it as Mar 2). */
export const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number(s.slice(5, 7)) >= 1 && fromUTC(toUTC(s)) === s;

/** Weekday index with Monday = 0 … Sunday = 6. */
export function weekdayIndex(d: ISODate): number {
  return (new Date(toUTC(d)).getUTCDay() + 6) % 7;
}

/** The Monday on or before `d`. */
export function weekStart(d: ISODate): ISODate {
  return addDays(d, -weekdayIndex(d));
}

export function inRange(d: ISODate, from: ISODate, to: ISODate): boolean {
  return d >= from && d <= to;
}

export function todayISO(now = new Date()): ISODate {
  return fromUTC(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 9". Built by hand: toLocaleDateString makes a formatter per call, which was most of the explanation's cost. */
export function formatShort(d: ISODate): string {
  const m = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  if (!/^\d{4}-\d{2}-\d{2}/.test(d) || m < 1 || m > 12) return new Date(toUTC(d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${MONTH_SHORT[m - 1]} ${day}`;
}

/** The same day `n` months on, or that month's last day when it has no such day. */
export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return fromUTC(Date.UTC(y, m - 1 + n, Math.min(day, last)));
}

/** The first of the date's month. */
export const monthStart = (d: ISODate): ISODate => `${d.slice(0, 7)}-01`;

/** "Mar 2027". */
export const formatMonth = (d: ISODate) => `${MONTH_SHORT[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** The first days of the months from one date to another, both ends' months included. */
export function monthsBetween(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
