import { isListDay } from "@/core/day-kind";
import { setDay } from "@/core/date-ref";
import { addDays, formatShort } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { deadlineOf, deadlineTimeOf } from "@/core/markers";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { catchUpLists, dayOverview, dayResults, getAhead, type AgendaRow, type DayResult } from "@/core/today";
import { inherited } from "@/core/work";

/** Catching up: what's overdue, how earlier days went, and the free time there is now to get ahead in. */

export type { DayResult };

/** What Catch up lists: tasks past their deadline, time missed on earlier days, and the free time right now with what could use it. */
export function catchUp(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], rows: AgendaRow[], today: string, now: number) {
  // planning from today (the usual): what the accepted plan had on past days that isn't logged
  // past its deadline a task gets no more time: it's listed as overdue, not as "back in the plan"
  // what wasn't done on earlier days is each day's result (earlierResults), not here: it's back in the plan
  const { overdue, missed } = catchUpLists(inputs, sched, log, today, now);
  return { overdue, missed, /** free time at the clock: a List day has none, it has its list */ free: isListDay(inputs, today) ? null : getAhead(inputs, sched, log, rows, today, now) };
}
type CatchUp = ReturnType<typeof catchUp>;

/** Work to get ahead on in the free time: what's in Overdue isn't listed again (it has Do now there). */
export const aheadIn = (gap: CatchUp["free"], { overdue, missed }: Pick<CatchUp, "overdue" | "missed">) => (gap?.items ?? []).filter((it) => !missed.some((m) => m.workId === it.workId) && !overdue.some((w) => w.id === it.workId));

/** The hours of a task that fit in the free time, to the quarter; null when it needs less than one. */
export const hoursNow = (gap: { start: number; end: number }, need: number) => (need < 0.25 - 1e-9 ? null : Math.max(0.25, Math.floor(Math.min(need, (gap.end - gap.start) / 60) * 4) / 4));

/** The overdue tasks as listed: hours left, when each was due, and whether it's in the inbox or among the planned ones. */
export function overdueRows(inputs: PlanInput, log: LogEntry[], overdue: Work[]) {
  const logged = new Map<string, number>();
  for (const a of viewLog(log).actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  return overdue.map((w) => {
    const due = deadlineOf(inputs, w);
    const status = inherited(inputs.work, w.id).status;
    return {
      id: w.id,
      name: w.name,
      left: w.demand.kind === "fixed" ? Math.max(0, w.demand.hours - (logged.get(w.id) ?? 0)) : 0,
      due: due ? withTime(formatShort(due), deadlineTimeOf(inputs, w)) : "earlier",
      inbox: status === "inbox",
      planned: (status ?? "next") === "next",
    };
  });
}

/** An overdue task's new deadline: a week from today. */
export const dueInAWeek = (d: PlanInput, workId: string, today: string) => void setDay(d.work.find((y) => y.id === workId)!, "deadline", addDays(today, 7));
export const toBacklog = (d: PlanInput, workId: string) => void (d.work.find((y) => y.id === workId)!.status = "backlog");

/** How far the day is off the plan, its rows, and the overdue tasks: Catch up in Selection. */
export function behindToday(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: string, now: number) {
  const { behind, rows } = dayOverview(inputs, sched, log, today, now, today);
  return { behind, rows, nothing: !behind && !catchUpLists(inputs, sched, log, today, now).overdue.length };
}

/** Nothing for Review's "Behind and overdue" to show: not behind, nothing overdue, and no free time now with work for it. */
export function allCaughtUp(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: string, now: number): boolean {
  const { rows, nothing } = behindToday(inputs, sched, log, today, now);
  if (!nothing) return false;
  const c = catchUp(inputs, sched, log, rows, today, now);
  return !aheadIn(c.free, c).length;
}

/** How earlier days went, what wasn't done. Seen from today: every earlier day still to settle; from a past day: its own. */
export const earlierResults = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: string, date: string): DayResult[] =>
  date > today ? [] : dayResults(inputs, sched, log, today).filter((r) => (date === today ? true : r.date === date));

/** The entries that settle a day's work not done: did it (the time logged on that day), or didn't (it stays planned). */
export const settled = (date: string, items: DayResult["notDone"], did: boolean) =>
  items.map((m) => entry({ kind: "checkin", workId: m.workId, date, hours: did ? m.hours : 0, block: "day", outcome: did ? "done" : "skipped" }));
