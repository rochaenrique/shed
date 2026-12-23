import type { ISODate } from "./dates";
import type { LogEntry } from "./log";
import { overdueWork } from "./review";
import type { PlanInput } from "./schema";

/**
 * What a task's state means, the same in every view, filter and search (agreed with the user, 22 Dec 2026). There are
 * three the user notices:
 *
 * - **Future**: not done, still ahead. Planned (`next`), or not planned: *inbox* (not decided yet; the app reminds you
 *   of it) or *backlog* (you don't want to plan it now, and might do it sometime).
 * - **Overdue**: its deadline passed (its day, or its time on that day: `minute` is now) and it isn't done. It gets no more time, and Catch up asks about it. An inbox task
 *   counts; one in the backlog doesn't: putting it there is an answer to Catch up. Reminders and events have their own way.
 * - **Done**: you finished it, or all its estimated time is logged. *Dropped* is over too, without doing it: never planned
 *   or overdue, and nothing waits for it.
 *
 * Words: a *block* is Done, Partly or Skip (not now, do it later: skip.ts); a *task* is finished, and is then done.
 */
export function overdueIds(input: PlanInput, log: LogEntry[], today: ISODate, minute?: number): Set<string> {
  return new Set(overdueWork(input, log, today, minute).map((w) => w.id));
}
