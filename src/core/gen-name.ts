import { formatShort, weekdayIndex, weekStart, WEEKDAY_SHORT, type ISODate } from "./dates";

/**
 * How generated tasks (from recurring events' rules and repeating tasks) are
 * named: always with the ↻ mark, then the date of the occurrence that made it
 * ("Prep ↻ Tue Dec 8"), its week ("Prep ↻ wk Dec 7"), or nothing ("Prep ↻").
 */
export type GeneratedNames = "none" | "date" | "week";

export const GENERATED_MARK = "↻";

export const GENERATED_NAMES: { value: GeneratedNames; label: string }[] = [
  { value: "date", label: "↻ with the date (Prep ↻ Tue Dec 8)" },
  { value: "week", label: "↻ with the week (Prep ↻ wk Dec 7)" },
  { value: "none", label: "↻ only (Prep ↻)" },
];

export function genName(base: string, date: ISODate, mode: GeneratedNames = "date"): string {
  if (mode === "none") return `${base} ${GENERATED_MARK}`;
  if (mode === "week") return `${base} ${GENERATED_MARK} wk ${formatShort(weekStart(date))}`;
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
