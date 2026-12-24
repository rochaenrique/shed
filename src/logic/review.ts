import type { ISODate } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import { backlogText, rangeReview, type ReviewRange } from "@/core/review";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";

/** Review's lists over its dates (review-range.ts); what its numbers say is insights.ts. */
export function reviewLists(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], range: ReviewRange, today: ISODate, together: boolean) {
  const r = rangeReview(inputs, sched, log, range, today, together);
  return {
    ...r,
    /** every area's hours, and those no area has */
    total: r.areas.reduce((t, a) => ({ planned: t.planned + a.planned, actual: t.actual + a.actual }), r.generated),
    /** the longest bar of the areas */
    maxH: Math.max(1, ...r.areas.map((a) => Math.max(a.planned, a.actual))),
    /** a week with routines other than the typical one: its pace per routine (TODO "Before more days" D3) */
    ownRoutines: r.routines.some((x) => x.name !== "Default"),
  };
}

/** "12 in the backlog, last looked at 5 weeks ago" */
export const backlogLine = (n: number, looked: ISODate | undefined, today: ISODate) => backlogText(n, looked, today);

/** Triage: a task of the inbox or the backlog planned ("next"), put away or dropped. */
export function triage(d: PlanInput, id: string, status: Work["status"]) {
  const w = d.work.find((x) => x.id === id)!;
  if (status === "next") delete w.status;
  else w.status = status;
}

export const isDone = (log: LogEntry[], id: string) => viewLog(log).done.has(id);
