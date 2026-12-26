import type { SpanPlan } from "@/core/date-span";
import { formatMonth, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { splitGenName } from "@/core/gen-name";
import { parseQuery, type SearchMode } from "@/core/task-query";
import { groupSeries, occurrenceDate, seriesKey, type ListItem, type TaskRow } from "@/core/task-rows";

/** The one list of tasks (task-list.tsx): its items, how a search was read, and what a row says of its dates. */

/**
 * What the list shows: a task, or with `series` a repeat's or an event's tasks folded into one item with its dates inside.
 * As a function it says which may be folded; the others come first, each a row of its own.
 */
export function listItems(rows: TaskRow[], series: boolean | ((r: TaskRow) => boolean)): ListItem[] {
  const folds = typeof series === "function" ? series : () => series;
  return [...rows.filter((r) => !folds(r)).map((row) => ({ kind: "task" as const, row })), ...groupSeries(rows.filter(folds), (n) => splitGenName(n)?.base ?? n)];
}

/** How the search was read: filters as chips, so "#RC overdue" shows what it does; null when it is only words. `plan`: what "after Exam" is read from. */
export function searchChips(query: string, today: ISODate, mode: SearchMode, plan?: SpanPlan) {
  const { chips } = parseQuery(query, today, mode, plan);
  return chips.some((c) => !c.text) ? chips : null;
}

/** An occurrence's date, in its series: a repeat's own day ("Tue Dec 8"), or the class an event's task is for ("for Tue Dec 8"); null for a task that is no occurrence. */
export function occurrenceDay(id: string): string | null {
  const date = occurrenceDate(id);
  return date && `${id.includes("#") ? "for " : ""}${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)}`;
}

/** The dates of a series removed one by one, of all the plan's. */
export const removedDates = (removed: string[], series: string) => removed.filter((id) => seriesKey(id) === series);

/** When the next block is: "today 14:00", "Tue Dec 8 14:00", "in Mar 2027" when planned by week. */
export const nextText = (b: NonNullable<TaskRow["next"]>, today: ISODate) =>
  b.rough ? `in ${formatMonth(b.date)}` : `${b.date === today ? "today" : `${WEEKDAY_SHORT[weekdayIndex(b.date)]} ${formatShort(b.date)}`}${b.start === null ? "" : ` ${toClock(b.start)}`}`;
