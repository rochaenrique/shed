import { addDays, formatShort, weekdayIndex, weekStart, WEEKDAY_SHORT, type ISODate } from "./dates";

/**
 * How generated tasks (from recurring events' rules and repeating tasks) are
 * named: always with the ↻ mark, then the date of the occurrence that made it
 * ("Prep ↻ Tue Dec 8"), its week's number ("Prep ↻ W50"), its week's dates
 * ("Prep ↻ 7–13/12"), or nothing ("Prep ↻").
 */
export type GeneratedNames = "none" | "date" | "week" | "weekdates";

export const GENERATED_MARK = "↻";

/** ISO week number: weeks start on Monday, week 1 holds the year's first Thursday. */
export function isoWeek(date: ISODate): number {
  const t = Date.parse(`${date}T00:00:00Z`);
  const day = (new Date(t).getUTCDay() + 6) % 7;
  const thursday = t + (3 - day) * 86400000;
  const yearStart = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return 1 + Math.floor((thursday - yearStart) / 86400000 / 7);
}

/** "7–13/12", or "30/11–6/12" across months: the Monday-to-Sunday week of a date. */
export function weekDates(date: ISODate): string {
  const mon = weekStart(date);
  const sun = addDays(mon, 6);
  const dm = (d: ISODate) => [Number(d.slice(8)), Number(d.slice(5, 7))];
  const [d1, m1] = dm(mon);
  const [d2, m2] = dm(sun);
  return m1 === m2 ? `${d1}–${d2}/${m2}` : `${d1}/${m1}–${d2}/${m2}`;
}

export function genName(base: string, date: ISODate, mode: GeneratedNames = "date"): string {
  if (mode === "none") return `${base} ${GENERATED_MARK}`;
  if (mode === "week") return `${base} ${GENERATED_MARK} W${isoWeek(date)}`;
  if (mode === "weekdates") return `${base} ${GENERATED_MARK} ${weekDates(date)}`;
  return `${base} ${GENERATED_MARK} ${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)}`;
}

/** Is this a generated task (its id carries the occurrence: "prep@2026-12-08")? */
export const isGenerated = (id: string) => id.includes("@");

export type GeneratedSource = { kind: "event"; eventId: string; date: ISODate } | { kind: "work"; workId: string; date: ISODate };

/**
 * What made a generated task: an event's rule ("cls@2026-12-08#s0:SO") or a
 * repeating task or one of its parts ("prep@2026-12-07"). null otherwise.
 */
export function generatedSource(input: { events: { id: string }[]; work: { id: string }[] }, id: string): GeneratedSource | null {
  const at = id.indexOf("@");
  if (at < 0) return null;
  const head = id.slice(0, at);
  const date = id.slice(at + 1, at + 11);
  if (input.events.some((e) => e.id === head)) return { kind: "event", eventId: head, date };
  if (input.work.some((w) => w.id === head)) return { kind: "work", workId: head, date };
  return null;
}

/** "Prep ↻ Tue Dec 8" → { base: "Prep", tag: "Tue Dec 8" }; tag "" with no date; null when not generated. */
export function splitGenName(name: string): { base: string; tag: string } | null {
  const i = name.lastIndexOf(` ${GENERATED_MARK}`);
  if (i < 0) return null;
  return { base: name.slice(0, i), tag: name.slice(i + 2).trim() };
}
