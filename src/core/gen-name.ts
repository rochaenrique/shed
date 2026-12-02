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
