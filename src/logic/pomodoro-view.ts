import { formatShort, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { blockToDo, fillFor, focusedMinutes, leastSplit, loggedHours, reshapeRun, rhythmOf, runState, runTarget, setOf, splitMinutes, type Fill, type PomodoroRun, type RunBlock, type RunPeriod, type RunState, type RunTarget, type Rhythm, type Way } from "@/core/pomodoro";
import { asksAt, setRhythm } from "@/core/timer";
import { fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { draftKey, pomodoroRun, setPomodoroRun, type PomodoroAsked } from "./pomodoro";
import { inPlan } from "./pomodoro-commands";
import { keepRhythm, pomodoroRhythm } from "./rhythm";

/** The Pomodoro view (DESIGN.md §8.6): what it offers to start, how that splits, what a run is for and what a finished one says. Its buttons are commands (pomodoro-commands.ts). */

const MIN = 60_000;
/** A length in ms as whole minutes. */
export const periodText = (ms: number) => fmtMin(Math.max(1, Math.round(ms / MIN)));
/** What's left on a clock that counts down: "19:59", "1:04:10". */
export function clockLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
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
export const periodsAhead = (minutes: number, way: Way, r: Rhythm = pomodoroRhythm()): RunPeriod[] => splitMinutes(minutes, way, r).map((p) => ({ kind: p.kind, ms: p.minutes * MIN, spent: 0, state: "ahead" }));
/** One set of a rhythm, none of it begun. */
export const setAhead = (r: Rhythm): RunPeriod[] => setOf(r).map((p) => ({ kind: p.kind, ms: p.minutes * MIN, spent: 0, state: "ahead" }));
/** Too short for a rest, even with rests: says from when there is one. */
export const noRestText = (minutes: number, r: Rhythm = pomodoroRhythm()): string | null => (splitMinutes(minutes, "split", r).length === 1 ? `Under ${fmtMin(leastSplit(r))} there's no rest.` : null);

/** Whether a pomodoro is going: one on a task, or the timer with rests. */
export const isPomodoro = (run: PomodoroRun | null, now: number): run is PomodoroRun => !!run && runState(run, now).phase !== "over" && (!run.timer || run.timer.style === "focus");
/** The lengths for the next one, and from now on for the one going. */
export function setRhythmNow(r: Rhythm) {
  keepRhythm(r);
  const run = pomodoroRun();
  const now = Date.now();
  if (!isPomodoro(run, now)) return;
  setPomodoroRun(run.timer ? setRhythm(run, now, pomodoroRhythm()) : reshapeRun(run, now, { rhythm: pomodoroRhythm() }));
}

/** A pomodoro as it's drawn: the period on now and its set, a tomato for each focus. */
export interface PomodoroNow {
  kind: "focus" | "rest";
  paused: boolean;
  /** of the period on now (ms) */
  left: number;
  length: number;
  /** the rest that ends a set */
  long: boolean;
  /** the set's focuses: how much of each is done, 0 to 1 */
  set: number[];
  /** the focus on now, or the one just done, in its set (from 1) */
  nth: number;
  /** focuses done before this set, in this stretch */
  before: number;
  next: { kind: "focus" | "rest"; ms: number } | null;
}
export function pomodoroNow(run: PomodoroRun, s: RunState): PomodoroNow | null {
  if (s.phase === "over" || (run.timer && run.timer.style !== "focus")) return null;
  const r = rhythmOf(run);
  const all = s.periods.slice(s.first);
  const at = s.index - s.first;
  const done = all.slice(0, at + 1).filter((p) => p.kind === "focus");
  const focuses = all.filter((p) => p.kind === "focus");
  // without a longer rest there is no set: a timer's shows those so far, a run's all of them
  const size = r.every || (run.timer ? Math.max(1, Math.min(8, done.length)) : focuses.length);
  const from = r.every ? Math.floor((done.length - 1) / size) * size : Math.max(0, done.length - size);
  const p = s.periods[s.index];
  return {
    kind: s.phase,
    paused: s.paused,
    left: s.left,
    length: p.ms,
    long: s.phase === "rest" && r.every > 0 && done.length % r.every === 0,
    set: focuses.slice(from, from + size).map((x) => (x.state === "done" || x.state === "skipped" ? 1 : x.state === "now" && x.ms ? x.spent / x.ms : 0)),
    nth: done.length - from,
    before: from,
    next: s.next && { kind: s.next.kind, ms: s.next.ms },
  };
}
/** "Focus 2 of 4", "Long rest" */
export const phaseText = (p: PomodoroNow) => (p.kind === "focus" ? (p.set.length > 1 ? `Focus ${p.nth} of ${p.set.length}` : "Focus") : p.long ? "Long rest" : "Rest");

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
