import { afterEndNote } from "./compile";
import { formatMonth, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "./dates";
import { withTime } from "./due-time";
import { toClock } from "./events";
import { NOW_GRACE } from "./quick-time";
import { fmtH, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { plannedBlocks } from "./task-rows";

/**
 * Where a task just added ended up in the plan, for the note beside its Undo (DESIGN §8.2). Read from the schedule by
 * the task's id, so it says nothing until a plan that has the task is in.
 */
export interface Landing {
  /** "today 14:15–15:15", "Fri Dec 11 09:00–10:00, and 2 more blocks" */
  where?: string;
  /** what of it doesn't fit, or that it isn't planned at all */
  warning?: string;
}

/** Less than this is rounding, not work left out. */
const QUARTER = 0.25 - 1e-9;

export function landing(input: PlanInput, sched: Schedule | null, id: string, today: ISODate, minute = 0): Landing | null {
  const w = input.work.find((x) => x.id === id);
  if (!w || !sched || w.reminder) return null;
  if (w.status === "inbox") return { where: "in the inbox, planned once you sort it" };
  const end = sched.days.at(-1)?.date ?? today;
  const late = sched.afterEnd?.find((a) => a.workId === id);
  if (late) return { warning: afterEndNote(late, end) };
  const mine = sched.buckets.filter((b) => b.id === id || b.id.startsWith(`${id}@`));
  if (!mine.length) return null;

  const blocks = plannedBlocks(sched, input.work, id, today);
  const first = blocks[0];
  const day = (d: ISODate) => (d === today ? "today" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);
  const at = first && (first.rough ? `in ${formatMonth(first.date)}` : first.start === null || first.end === null ? `${day(first.date)}, ${fmtH(first.hours ?? 0)}` : `${day(first.date)} ${toClock(first.start)}–${toClock(first.end)}${first.outside ? ", outside your free time" : ""}`);
  const more = blocks.length - 1;
  const where = first && (w.repeat ? `first ${at}` : more > 0 ? `${at}, and ${more} more ${first?.start === null ? (more === 1 ? "day" : "days") : more === 1 ? "block" : "blocks"}` : at);

  const short = mine.filter((b) => b.shortfall >= QUARTER);
  let warning: string | undefined;
  if (short.length && w.repeat) warning = `${short.length} of its ${mine.length} times ${short.length === 1 ? "doesn't" : "don't"} fit.`;
  else if (short.length) {
    const [b] = short;
    const all = b.shortfall >= b.minDemand - QUARTER;
    warning = `${all ? "It" : `${fmtH(b.shortfall)} of it`} doesn't fit before ${b.deadline >= end && !w.deadline ? "the plan ends" : b.deadline === today && !b.deadlineTime ? "the end of today" : withTime(day(b.deadline), b.deadlineTime)}.`;
  }
  // today counts as a whole until it is re-planned from now: it can land on a time already gone
  if (!warning && first && !first.pinned && !first.rough && first.date === today && first.start !== null && first.start < minute - NOW_GRACE) warning = "That time has begun: “Re-plan from now” finds it a later one.";
  return where || warning ? { ...(where && { where }), ...(warning && { warning }) } : null;
}
