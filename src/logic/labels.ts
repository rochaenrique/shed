import { addDays, formatMonth, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import type { CapacityException } from "@/core/schema";
import type { PlannedBlock } from "@/core/task-rows";

/**
 * What things are called: the short texts a view shows of one thing (a repeat, an event's times, a date that follows
 * another), the same everywhere. Pure: a view can call them while it draws. What a view shows of the plan, and what it
 * changes, are functions of their own, not here.
 */
export { cellLabel, cellDates } from "@/core/far-view";
export { changeNote, occurrenceLabel, rangeLabel, startLabel, workingLabel } from "@/core/events";
export { shownTag, splitGenName } from "@/core/gen-name";
export { countdownText, examText } from "@/core/project-link";
export { dueWords, refText } from "@/core/date-ref";
export { repeatText } from "@/core/repeat";
export { routineName } from "@/core/routines";
export { ROUGH_NOTE } from "@/core/schedule";
export { PATH_SEP, pathText } from "@/core/task-path";

/** "Today", "Tomorrow", else "Tue Dec 8". */
export const dayLabel = (d: ISODate, today: ISODate) => (d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);

/** "Tue 14:00" for the next block, or null. */
export function nextBlockLabel(blocks: PlannedBlock[], today: ISODate): string | null {
  const b = blocks[0];
  return b ? (b.rough ? `in ${formatMonth(b.date)}` : `${dayLabel(b.date, today)}${b.start === null ? "" : ` ${toClock(b.start)}`}`) : null;
}

/** Compact, for a row: "today 14:00", "Tue 14:00" within the week, else "Dec 31"; "~Mar 2027" when planned by week. */
export function shortBlockLabel(b: Pick<PlannedBlock, "date" | "start" | "rough">, today: ISODate): string {
  if (b.rough) return `~${formatMonth(b.date)}`;
  const near = b.date >= today && b.date <= addDays(today, 6);
  return near ? `${shortDay(b.date, today)}${b.start === null ? "" : ` ${toClock(b.start)}`}` : shortDay(b.date, today);
}

/** "today", "Tue" within the week, else "Dec 31". */
export function shortDay(d: ISODate, today: ISODate): string {
  if (d === today) return "today";
  return d > today && d <= addDays(today, 6) ? WEEKDAY_SHORT[weekdayIndex(d)] : formatShort(d);
}

/** What a known change makes of a day: "off", "= 2h", "+1h", "×0.5", or its hours by the clock. */
export function exceptionValue(ex: CapacityException): string {
  if (ex.op === "windows") return (ex.windows ?? []).join(", ") || "no time";
  if (ex.op === "set") return ex.value === 0 ? "off" : `= ${ex.value}h`;
  if (ex.op === "add") return `${ex.value >= 0 ? "+" : ""}${ex.value}h`;
  return `×${ex.value}`;
}
