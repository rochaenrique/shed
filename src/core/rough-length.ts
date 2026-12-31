import { addDays, type ISODate } from "./dates";
import { viewLog, type LogEntry } from "./log";
import type { PlanInput, SolveInput, Work } from "./schema";
import { openWaits, subtreeIds } from "./work";

/**
 * Lengths nobody is sure of (docs/list-days-plan.md §5). They are numbers of hours to the planner, worked out here
 * before it plans; what is stored beside them (`Work.noLength`, `Work.workDays`) says how, and an older build just reads
 * the hours. Not for repeating work, whose occurrences keep the hours given.
 */

const EPS = 1e-6;
const quarter = (h: number) => Math.round(h * 4) / 4;

/** What a task without a length is planned as: its guess (1h), and once that is used up an hour more than what went in. */
export const noLengthHours = (logged: number, guess: number) => (logged < guess - 0.25 + EPS ? guess : Math.ceil(logged * 4 - EPS) / 4 + 1);

/** The hours of `n` of your days: the average of those with time for work from its start to its deadline, today left out (part of it is gone). */
export function workDaysHours(n: number, w: Pick<Work, "start" | "deadline">, days: readonly { date: ISODate; capacity: number }[], today?: ISODate): number | null {
  const within = days.filter((d) => d.capacity > EPS && d.date >= (w.start ?? "") && (!w.deadline || d.date <= w.deadline));
  const whole = within.filter((d) => d.date !== today);
  const list = whole.length ? whole : within;
  return list.length ? Math.max(0.25, quarter((n * list.reduce((s, d) => s + d.capacity, 0)) / list.length)) : null;
}

/** The plan with those tasks' hours. `days`: the plan's days with the hours each has, asked for only when a task needs them. */
export function withRoughLengths(input: SolveInput, days: () => readonly { date: ISODate; capacity: number }[]): SolveInput {
  if (!input.work.some((w) => (w.noLength || w.workDays) && !w.repeat)) return input;
  const logged = new Map<string, number>();
  for (const a of input.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  let own: readonly { date: ISODate; capacity: number }[] | undefined;
  return {
    ...input,
    work: input.work.map((w) => {
      if (w.repeat || w.demand.kind !== "fixed" || (!w.noLength && !w.workDays)) return w;
      const hours = w.noLength ? noLengthHours(logged.get(w.id) ?? 0, w.demand.hours || 1) : (workDaysHours(w.workDays!, w, (own ??= days()), input.now?.date) ?? w.demand.hours);
      return { ...w, demand: { kind: "fixed", hours } };
    }),
  };
}

/** No length: a guess to plan with, until it's ticked. */
export function setNoLength(w: Work) {
  w.demand = { kind: "fixed", hours: 1 };
  w.noLength = true;
  delete w.workDays;
}
/** `n` full work days; `hours`: what they come to now, for what reads the plan without working it out. */
export function setWorkDays(w: Work, n: number, hours: number) {
  w.demand = { kind: "fixed", hours };
  w.workDays = n;
  delete w.noLength;
}
/** Its hours were given: no guess any more. */
export function sureLength(w: Work) {
  delete w.noLength;
  delete w.workDays;
}
export const daysWords = (n: number) => `${Math.round(n * 100) / 100} work day${n === 1 ? "" : "s"}`;

/** Tasks whose dates hang on a guess: those without a length that aren't done, and all that waits for them. */
export function guessed(input: Pick<PlanInput, "work">, log: LogEntry[]): Set<string> {
  const out = new Set<string>();
  const done = viewLog(log).done;
  const from = input.work.filter((w) => w.noLength && !done.has(w.id)).map((w) => w.id);
  if (!from.length) return out;
  const next = new Map<string, string[]>();
  for (const [succ, on] of openWaits(input.work, () => false, () => 0)) for (const p of on) next.set(p, [...(next.get(p) ?? []), succ]);
  const go = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    next.get(id)?.forEach(go);
  };
  from.forEach(go);
  for (const id of from) out.delete(id);
  return out;
}

/** "Keep it for 5 days": seen on each of them, never planned, and gone after the last, ticked or not. */
export function keepFor(w: Work, days: number, today: ISODate) {
  w.reminder = { ...w.reminder, ends: true };
  w.start = today;
  w.deadline = addDays(today, days - 1);
}

// ---- from what's done

/** How the rest goes, against the pace so far. */
export const PACES = [
  { key: "same", label: "Same pace", times: 1 },
  { key: "slower", label: "A bit slower", times: 1.25 },
  { key: "much", label: "Much slower", times: 1.5 },
] as const;
/** Hours still needed when `percent` of it took `logged`; null when that says nothing (none done, or all). */
export function leftAt(logged: number, percent: number, times = 1): number | null {
  if (!(percent > 0 && percent < 100) || logged <= 0) return null;
  return Math.max(0.25, Math.ceil(((logged * (100 - percent)) / percent) * times * 4 - EPS) / 4);
}
/** "40%", "40% done", "40% slower", "40 much slower" */
export function readPercent(text: string): { percent: number; pace: (typeof PACES)[number] } | null {
  const m = text.trim().match(/^(\d{1,2}(?:[.,]\d+)?)\s*%?\s*(?:done)?\s*,?\s*(same(?: pace)?|(?:a bit )?slower|much slower)?$/i);
  if (!m || !(Number(m[1].replace(",", ".")) > 0)) return null;
  const p = m[2]?.toLowerCase() ?? "";
  return { percent: Number(m[1].replace(",", ".")), pace: PACES[p.startsWith("much") ? 2 : p.endsWith("slower") ? 1 : 0] };
}
/** The times of everything in it, for a task's own time and that of its parts. */
export const loggedOn = (work: Work[], log: LogEntry[], id: string): number => {
  const ids = subtreeIds(work, id);
  return viewLog(log).actuals.reduce((s, a) => s + (ids.has(a.workId) ? a.hours : 0), 0);
};
