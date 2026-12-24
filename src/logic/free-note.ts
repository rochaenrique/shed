import { formatShort, type ISODate } from "@/core/dates";
import { doneOn, freeTime } from "@/core/free-time";
import { deadlineRooms, percent, roomWhen, todayFree } from "@/core/insights";
import { viewLog, type LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { FreeAnswer } from "./free-check";

/**
 * The status bar's free time (core/free-time.ts): what can be taken off today with every deadline still met, then the
 * same up to the critical deadline, the one the time before it is fullest for. "≈" until the solver has checked it.
 * Null when there is nothing to say.
 */
export function freeNote(inputs: PlanInput, sched: Schedule, log: LogEntry[], today: ISODate, minute: number, answer?: FreeAnswer) {
  const done = doneOn(viewLog(log).actuals, today);
  const time = freeTime(inputs, sched, done, { date: today, minute }, answer?.check, answer?.fresh);
  const c = deadlineRooms(inputs, sched, { from: today, to: today }, today, time, done).find((r) => r.critical);
  if (!time.today && !c) return null;
  const about = time.checked ? "" : "≈";
  const text = [time.today && todayFree(time.today, about), c && `${about}${fmtH(c.room)} free ${roomWhen(c, today)} (critical)`].filter(Boolean).join(" · ");
  const title = [
    "What you can take off with every deadline and weekly goal still met.",
    c && `${c.exam ? `${c.exam.title}, ${formatShort(c.exam.date)},` : formatShort(c.date)} is your critical deadline: the time before it is the fullest, ${percent(c.full, 1)} of ${fmtH(c.have)} is needed. The ${fmtH(c.room)} until then${time.today ? " include today's" : ""}, spread where they fit best; all at once may not fit.`,
    !time.checked && "An estimate: the solver is checking it.",
    "Opens Review, with every deadline.",
  ]
    .filter(Boolean)
    .join(" ");
  return { text, title, checked: time.checked, tight: !!c?.tight };
}
