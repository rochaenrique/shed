import { compileCapacity } from "@/core/compile";
import { viewLog, type LogEntry } from "@/core/log";
import { projectOf } from "@/core/projects";
import { daysWords, guessed, leftAt, loggedOn, PACES, readPercent, setNoLength, setWorkDays, sureLength, workDaysHours } from "@/core/rough-length";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";

/** How long a task takes, as its panel shows and sets it (core/rough-length.ts; docs/list-days-plan.md §5). */

export type LengthWay = "hours" | "days" | "none";
export const wayOf = (w: Work): LengthWay => (w.noLength ? "none" : w.workDays ? "days" : "hours");

/** What the plan takes for it now (its guess follows the log and the days), else what's stored. */
const planned = (w: Work, sched: Schedule | null) => sched?.buckets.find((b) => b.id === w.id && b.mode === "fixed")?.demand ?? (w.demand.kind === "fixed" ? w.demand.hours : 0);

export function lengthSays(w: Work, inputs: PlanInput, sched: Schedule | null, log: LogEntry[]) {
  const way = wayOf(w);
  const logged = loggedOn(inputs.work, log, w.id);
  const hours = way === "hours" && w.demand.kind === "fixed" ? w.demand.hours : planned(w, sched);
  return {
    way,
    hours,
    logged,
    says: way === "days" ? `now ${fmtH(hours)}` : way === "none" ? `planned as ${fmtH(hours)}; it gets another hour when that is used up, until you tick it` : null,
  };
}
export const giveLength = (w: Work, hours: number) => {
  sureLength(w);
  w.demand = { ...(w.demand.kind === "fixed" ? w.demand : {}), kind: "fixed", hours };
};
export const giveNoLength = setNoLength;
export { sureLength };
export const giveWorkDays = (w: Work, n: number, inputs: PlanInput) => setWorkDays(w, n, workDaysHours(n, w, compileCapacity(inputs)) ?? n * 8);

/** "40% done" with this much logged: what each pace leaves, and the task's length then. */
export const fromDone = (logged: number, percent: number) =>
  PACES.flatMap((p) => {
    const left = leftAt(logged, percent, p.times);
    return left === null ? [] : [{ key: p.key, label: p.label, left, total: Math.ceil((logged + left) * 4 - 1e-6) / 4 }];
  });
/** "40%", "40% slower" typed: the length it comes to, or why not. */
export function typedPercent(text: string, logged: number): { total: number; left: number } | string {
  if (logged <= 0) return "Nothing is logged on it yet, so what's done says nothing about the rest.";
  const r = readPercent(text);
  if (!r) return "How much of it is done, like 40%, “40% slower” (the rest takes a quarter more) or “40% much slower” (half more).";
  const left = leftAt(logged, r.percent, r.pace.times)!;
  return { left, total: Math.ceil((logged + left) * 4 - 1e-6) / 4 };
}

/**
 * What tasks like it took: the finished ones of its project, at least three. Only ever offered. For one with hours, how
 * those compared with theirs; for one without, what they took in the middle.
 */
export function usualLength(inputs: PlanInput, log: LogEntry[], w: Work): { hours: number; why: string } | null {
  const p = projectOf(inputs.work, w.id);
  if (!p || p.id === w.id) return null;
  const v = viewLog(log);
  const spent = new Map<string, number>();
  for (const a of v.actuals) spent.set(a.workId, (spent.get(a.workId) ?? 0) + a.hours);
  const like = inputs.work.filter((x) => x.id !== w.id && v.done.has(x.id) && (spent.get(x.id) ?? 0) > 0 && x.demand.kind === "fixed" && x.demand.hours > 0 && projectOf(inputs.work, x.id)?.id === p.id);
  const middle = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  if (wayOf(w) === "days" || w.demand.kind !== "fixed") return null;
  if (w.noLength) return like.length < 3 ? null : { hours: near(middle(like.map((x) => spent.get(x.id)!))), why: `What ${like.length} finished tasks of ${p.name} took` };
  const sure = like.filter((x) => wayOf(x) === "hours");
  if (sure.length < 3) return null;
  const times = middle(sure.map((x) => spent.get(x.id)! / (x.demand as { hours: number }).hours));
  const hours = near(w.demand.hours * times);
  return Math.abs(times - 1) < 0.15 || hours === w.demand.hours ? null : { hours, why: `${sure.length} finished tasks of ${p.name} took ${Math.round(times * 100)}% of their length` };
}
const near = (h: number) => Math.max(0.25, Math.round(h * 4) / 4);

/** "~1h, no length", "2 work days, 12h", "2h" */
export const lengthText = (w: Work, hours: number) => (w.noLength ? `~${fmtH(hours)}, no length` : w.workDays ? `${daysWords(w.workDays)}, ${fmtH(hours)}` : fmtH(hours));

let seen: { work: Work[]; log: LogEntry[]; ids: Set<string> } | undefined;
/** Tasks whose dates hang on a guess, marked "≈" (asked by every row, so kept). */
export function onGuess(inputs: Pick<PlanInput, "work">, log: LogEntry[]): Set<string> {
  if (seen?.work !== inputs.work || seen.log !== log) seen = { work: inputs.work, log, ids: guessed(inputs, log) };
  return seen.ids;
}
