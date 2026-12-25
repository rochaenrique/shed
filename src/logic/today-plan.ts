import { changeDates, changesSinceAccepted, type PlanChange } from "@/core/accept";
import { toClock } from "@/core/events";
import { fixBlock, unfixBlock } from "@/core/fixed";
import type { Accepted } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { DayOverview } from "@/core/today";
import type { Update } from "./session";

/** Today's plan as a whole: planned again from now, what moved since it was accepted, a better fit offered, and when it may change on its own. */

/** The rest of today planned again: what's checked in stays, accepted blocks stay where they are. */
export function replanFromNow(p: { inputs: PlanInput; update: Update; resolve: () => void }, today: string) {
  if (p.inputs.replanFrom !== today) p.update((d) => void (d.replanFrom = today));
  p.resolve();
}

/** What the day lost against the plan, by reason. */
export const behindText = (b: NonNullable<DayOverview["behind"]>) =>
  [
    b.unchecked > 0 && `${fmtH(b.unchecked)} not checked in`,
    b.skipped > 0 && `${fmtH(b.skipped)} skipped`,
    b.unplanned > 0 && `${fmtH(b.unplanned)} done outside the plan`,
  ]
    .filter(Boolean)
    .join(", ");

/** The tasks that moved since the plan was accepted, from a day on. */
export const movedSince = (sched: Schedule | null, accepted: Accepted | null, date: string): PlanChange[] => (sched ? changesSinceAccepted(sched, accepted, date) : []);
/** The hours one of them lost and got, with their days: "−2h 8 Dec, +2h 9 Dec". */
export const movedHours = (c: PlanChange) => [...c.less.map((x) => `−${fmtH(x.hours)} ${changeDates(x)}`), ...c.more.map((x) => `+${fmtH(x.hours)} ${changeDates(x)}`)].join(", ");

/** A task done now: a block of it fixed in today's free time; the plan takes that time off later days. */
export const doItNow = (d: PlanInput, sched: Schedule | null, today: string, workId: string, start: number, hours: number) => fixBlock(d, sched, { workId, date: today, start: toClock(start), hours }, today);
/** A task's fixed blocks of a day let go: it's planned by shed there again. */
export const unfixDay = (d: PlanInput, workId: string, date: string, today: string) => unfixBlock(d, workId, date, undefined, today);

/** A layout of the day that puts less outside free time, when the plan asks before changing it (modifiers.today: ask): what it saves and what would move. */
export function refitOffer(sched: Schedule, date: string) {
  const day = sched.days.find((d) => d.date === date);
  const refit = day?.refit;
  if (!day || !refit) return null;
  // what moves: each task's first start, before and after
  const firstStart = (ss: typeof day.sessions, i: number) => Math.min(...ss.filter((x) => x.bucketIndex === i && !x.done).map((x) => x.start * 60));
  const moves = [...new Set(refit.sessions.map((x) => x.bucketIndex))]
    .map((i) => ({ i, name: sched.buckets[i]?.name, from: firstStart(day.sessions, i), to: firstStart(refit.sessions, i), wasOutside: day.sessions.some((x) => x.bucketIndex === i && x.outside) }))
    .filter((m) => Number.isFinite(m.to) && Math.abs(m.from - m.to) > 1e-6);
  return { /** minutes */ saved: refit.saved, moves };
}
/** The plan with that layout, to accept. */
export const withRefit = (sched: Schedule, date: string): Schedule => ({ ...sched, days: sched.days.map((d) => (d.date === date && d.refit ? { ...d, sessions: d.refit.sessions } : d)) });

type TodayChanges = NonNullable<PlanInput["modifiers"]["today"]>;
/** The setting "When can today's plan change" (modifiers.today). */
export const todayChanges = (inputs: PlanInput): TodayChanges => inputs.modifiers.today ?? { changes: "better", beforeStart: true };
export const setTodayChanges = (d: PlanInput, to: TodayChanges) => void (d.modifiers.today = to);
