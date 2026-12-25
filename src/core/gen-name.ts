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

/** The Monday of the week a week tag names ("W51", "14–20/12", "30/11–6/12"), in the year nearest `today`; null for other tags. */
export function tagWeek(tag: string, today: ISODate): ISODate | null {
  const y = Number(today.slice(0, 4));
  const near = (cands: ISODate[]) => cands.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0];
  const w = /^W(\d{1,2})$/.exec(tag);
  if (w) return near([y - 1, y, y + 1].map((yy) => addDays(weekStart(`${yy}-01-04`), 7 * (Number(w[1]) - 1))));
  const r = /^(\d{1,2})(?:\/(\d{1,2}))?[–-](\d{1,2})\/(\d{1,2})$/.exec(tag);
  if (!r) return null;
  const pad = (n: string | number) => String(n).padStart(2, "0");
  const m1 = r[2] ?? r[4];
  return near([y - 1, y, y + 1].map((yy) => weekStart(`${yy}-${pad(m1)}-${pad(r[1])}`)));
}

/** A week against today's: "this week", "next week", "in 3 weeks", "last week", "2 weeks ago". */
export function relativeWeek(monday: ISODate, today: ISODate): string {
  const n = Math.round((Date.parse(weekStart(monday)) - Date.parse(weekStart(today))) / (7 * 86400000));
  return n === 0 ? "this week" : n === 1 ? "next week" : n === -1 ? "last week" : n > 0 ? `in ${n} weeks` : `${-n} weeks ago`;
}

/**
 * A ↻ tag as shown (the user's ask, 14 Dec 2026): a week, by number or by dates, says how far it is from
 * this week ("next week"); a date or nothing shows as it is. The name keeps the tag it was made with.
 */
export function shownTag(tag: string, today: ISODate): string {
  const mon = tag ? tagWeek(tag, today) : null;
  return mon ? relativeWeek(mon, today) : tag;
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
