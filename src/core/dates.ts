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

export function todayISO(): ISODate {
  const now = new Date();
  return fromUTC(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatShort(d: ISODate): string {
  const dt = new Date(toUTC(d));
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
