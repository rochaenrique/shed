import { acceptEntry, changesSinceAccepted } from "@/core/accept";
import { daysBetweenInclusive, type ISODate } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { catchUpLists, dayOverview } from "@/core/today";
import { planIssues } from "./issues";
import type { RecordLog } from "./session";

/** What the bottom line says of the plan: whether it fits, what to catch up on, and the plan you accepted. */
export function planStatus(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], solveError: string | null, today: ISODate, now: number) {
  const accepted = viewLog(log).accepted;
  const { oc, sure, text, issues } = planIssues(sched, solveError);
  return {
    // (while it isn't known whether everything fits, the tasks short in the plan so far aren't issues)
    issues: oc && !sure ? issues.length + 1 : (solveError ? 1 : 0) + (sched?.issues.length ?? 0) + (oc ? 1 : 0),
    /** surely more than there is time for */
    over: sure,
    overText: text,
    // how days before today are planned, once the plan has started (it was in the top bar until 13 Dec 2026)
    past: inputs.planAhead ? ("ahead" as const) : today > inputs.horizon.start ? ("today" as const) : null,
    accepted: accepted
      ? {
          // the day it was accepted, on this device's clock ("sv" writes YYYY-MM-DD)
          daysAgo: Math.max(0, daysBetweenInclusive(new Date(accepted.at).toLocaleDateString("sv"), today) - 1),
        }
      : null,
    /** tasks moved since */
    moved: sched ? changesSinceAccepted(sched, accepted, today).length : 0,
    // what to catch up on (as Today's Catch up): past their deadline, planned on earlier days and not logged, today off the plan
    overdue: catchUpLists(inputs, sched, log, today, now).overdue.length,
    /** hours */
    behind: dayOverview(inputs, sched, log, today, now, today).behind?.hours ?? 0,
  };
}

/** Accept: later re-plans move as little of it as they can. */
export const acceptPlan = (record: RecordLog, sched: Schedule, today: ISODate) => record([acceptEntry(sched, today)]);
