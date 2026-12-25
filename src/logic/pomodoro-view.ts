import { formatShort, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { blockToDo, fillFor, focusedMinutes, loggedHours, reshapeRun, runState, runTarget, splitMinutes, type Fill, type PomodoroRun, type RunBlock, type RunPeriod, type RunState, type RunTarget, type Way } from "@/core/pomodoro";
import { asksAt } from "@/core/timer";
import { fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { draftKey, setPomodoroRun, type PomodoroAsked } from "./pomodoro";
import { inPlan } from "./pomodoro-commands";

/** The Pomodoro view (DESIGN.md §8.6): what it offers to start, how that splits, what a run is for and what a finished one says. Its buttons are commands (pomodoro-commands.ts). */

const MIN = 60_000;
/** A length in ms as whole minutes. */
export const periodText = (ms: number) => fmtMin(Math.max(1, Math.round(ms / MIN)));
export const focusedText = (s: RunState) => fmtMin(focusedMinutes(s));

/** The block to do now, with its time filled in; null when none is left today. */
export function blockToStart(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, minute: number): { workId: string; block: RunBlock; fill: Fill; /** the draft length's (pomodoro.ts) */ key: string; when: "Now" | "Next" | "Still open" } | null {
  const v = viewLog(log);
  const to = blockToDo(sched, v, today, minute);
  if (!to) return null;
  const { workId, block } = to;
  const on = block.start <= minute && minute < block.end;
  return { workId, block, fill: fillFor(inputs, sched, v, workId, today, minute, block), key: draftKey(workId, block), when: on ? "Now" : block.start > minute ? "Next" : "Still open" };
}
/** Where its length comes from, or what it was before it was changed. */
export const fillNote = (fill: Fill, minutes: number) => (minutes === fill.minutes ? `Filled in: ${fill.text}.` : `Changed from ${fmtMin(fill.minutes)}: ${fill.text}.`);

/** The periods a length splits into, none of them begun. */
export const periodsAhead = (minutes: number, way: Way): RunPeriod[] => splitMinutes(minutes, way).map((p) => ({ kind: p.kind, ms: p.minutes * MIN, spent: 0, state: "ahead" }));
/** Too short for a rest, even with rests. */
export const isOneFocus = (minutes: number) => splitMinutes(minutes).length === 1;

/** What a run's focused time is for: its block, time on its task, or nothing any more. */
export const targetOfRun = (run: PomodoroRun, inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate): RunTarget => runTarget(run, sched, viewLog(log), today, inPlan(inputs, sched, run.workId));

/** A run's length and the least it can be changed to (what went by already), in minutes. */
export function runLength(s: RunState): { total: number; least: number } {
  const spent = s.periods.reduce((a, p) => a + p.spent, 0) / MIN;
  return { total: Math.round(s.total / MIN), least: Math.min(720, Math.floor(spent) + 1) };
}
/** Makes the run going longer or shorter, from now on. */
export const setRunLength = (run: PomodoroRun, minutes: number) => setPomodoroRun(reshapeRun(run, Date.now(), { minutes }));
/** Where the run's length came from, while nobody changed it. */
export const runNote = (run: PomodoroRun) => (run.filled && !run.events.some((e) => e.kind === "periods" || e.kind === "skip") ? `Filled in: ${run.filled}.` : undefined);

/** Its block is over while the run goes on (paused, or made longer), with something to log: it can be checked in now. The block's end, or null. */
export const endedBlock = (s: RunState, to: RunTarget, today: ISODate, minute: number): number | null =>
  s.phase !== "over" && to.kind === "block" && (to.block.date < today || to.block.end <= minute) && focusedMinutes(s) >= 1 ? to.block.end : null;

/** Another pomodoro was asked for while this one has time to settle. */
export const askedText = (asked: PomodoroAsked, s: RunState) =>
  s.phase === "over" ? `“${asked.name}” starts once this one is logged or let go.` : `Start “${asked.name}” instead? This one has ${focusedText(s)} focused: stop it to log that first.`;

/** The focused time as it would be logged: `minutes` as typed (or focused), whether that counts, and where it goes. */
export function logOffer(run: PomodoroRun, s: RunState, to: Extract<RunTarget, { kind: "block" | "time" }>, today: ISODate): { focused: string; where: string; minutes: number; counts: boolean; rounded: string | null } {
  const focused = focusedMinutes(s);
  const minutes = run.logMinutes ?? focused;
  const counts = Math.round(loggedHours(minutes) * 60);
  const day = to.kind === "block" ? to.block.date : to.date;
  const on = day === today ? "" : ` of ${formatShort(day)}`;
  return {
    focused: fmtMin(focused),
    where: to.kind === "block" ? `Nothing is logged on its block${on}, ${toClock(to.block.start)}–${toClock(to.block.end)}, until you say so.` : `It has no open block${on || " today"} to tick, so it would count as time logged at ${toClock(to.start)}.`,
    minutes,
    counts: counts > 0,
    rounded: counts > 0 ? null : "Nothing to log: under a minute.",
  };
}
/** The time to log, changed before logging it. */
export const setLogMinutes = (run: PomodoroRun, minutes: number) => setPomodoroRun({ ...run, logMinutes: minutes });

/** What became of the last one. */
export const settledText = (run: PomodoroRun, s: RunState, to: RunTarget): string =>
  to.kind === "logged"
    ? `Logged ${fmtMin(to.minutes)} on “${run.name}”. Undo takes it back.`
    : to.kind === "already"
      ? `“${run.name}” was checked in (${to.outcome === "partial" ? "partly done" : "done"}) while this went on, so its ${focusedText(s)} aren't logged again.`
      : `“${run.name}” isn't in the plan any more, so its ${focusedText(s)} can't be logged. Undo brings it back if you deleted it.`;

/** What the notification of a period's end says. */
export function switchNote(run: PomodoroRun, s: RunState, index: number): { title: string; body: string } {
  const next = s.periods[index + 1];
  if (!next) return { title: `Pomodoro over: ${run.name}`, body: `${focusedText(s)} focused. Nothing is logged until you confirm it.` };
  return next.kind === "rest" ? { title: `Rest for ${periodText(next.ms)}`, body: `Focus on “${run.name}” is over.` } : { title: `Back to “${run.name}”`, body: `The rest is over: focus for ${periodText(next.ms)}.` };
}

/** A switch older than this went by with nobody there (asleep): it isn't told any more. */
const STALE = 90_000;
/** What to tell now: the last switch, when it is fresh (`key`: which one, so it is told once). And when the period on now ends, to look again. */
export function switchToTell(run: PomodoroRun, now: number): { tell: { key: string; title: string; body: string } | null; endsAt: number | null } {
  const s = runState(run, now);
  const last = s.switches.at(-1);
  // a timer (timer.ts) also asks, after two hours without a press, whether you still work
  const asks = run.timer ? asksAt(run, now) : null;
  if (asks !== null && asks <= now && now - asks < STALE) return { tell: { key: `${run.id}|still|${asks}`, title: "Still working?", body: `The timer is on: ${run.name}.` }, endsAt: s.endsAt };
  const ends = [s.endsAt, asks !== null && asks > now ? asks : null].filter((x) => x !== null);
  if (run.timer) return { tell: last && now - last.at < STALE ? { key: `${run.id}|${last.index}`, ...switchNote(run, s, last.index) } : null, endsAt: ends.length ? Math.min(...ends) : null };
  return { tell: last && now - last.at < STALE ? { key: `${run.id}|${last.index}`, ...switchNote(run, s, last.index) } : null, endsAt: s.endsAt };
}
