import type { ISODate } from "@/core/dates";
import { readClock } from "@/core/due-time";
import { toClock } from "@/core/events";
import { UNSURE, viewLog, type LogEntry } from "@/core/log";
import { runState, type PomodoroRun } from "@/core/pomodoro";
import { fmtMin } from "@/core/schedule";
import { parseHours } from "@/core/text-format";
import { beganAt, hadBreak, movePause, pausesOf, stoppedAt } from "@/core/timer-fix";
import { timeOf, workedMs } from "@/core/timer";
import { createListeners } from "./device";
import { pomodoroRun, setPomodoroRun } from "./pomodoro";

/**
 * The timer set right while it runs (core/timer-fix.ts): what can be said of it, read from what is typed, with what it
 * would change said before it is kept. The card's form (timer-fix.tsx) and the commands `timer-fix…`, `timer-more…` and
 * `timer-less…`. Undo takes the last one back.
 */

const MIN = 60_000;

/** What can be said: it began then, stopped then, had a break from then to then, or went on then (paused). */
export type FixKind = "began" | "break" | "stopped" | "on";
export const FIXES: { id: FixKind; name: string; fields: [label: string, placeholder: string][] }[] = [
  { id: "began", name: "I began at", fields: [["Began", "20m or 9:50"]] },
  { id: "break", name: "I had a break", fields: [["From", "20m or 10:10"], ["To", "now"]] },
  { id: "stopped", name: "I stopped at", fields: [["Stopped", "20m or 10:40"]] },
  { id: "on", name: "I went on at", fields: [["Went on", "20m or 11:05"]] },
];
/** How long ago, in one press: a start, a stop, or a break from then until now (user, 1 Jan 2027). */
export const AGO = [5, 10, 15, 30];
/** Just started: the card offers to say it began earlier, for this long. */
const FRESH = 2 * MIN;
export const justBegan = (run: PomodoroRun, now: number) => run.events.every((e) => e.kind === "on") && now - run.startedAt < FRESH;
/** Going on again is only said while it's paused. */
export const fixesNow = (run: PomodoroRun, now: number) => FIXES.filter((f) => f.id !== "on" || runState(run, now).paused);

export interface Fixed {
  run: PomodoroRun;
  /** "Began at 09:50. 1h05 → 1h15: 10m more for Essay." */
  says: string;
  /** what it does to a pomodoro on it, when it does something */
  pomodoro: string | null;
}
const clock = (t: number) => {
  const d = new Date(t);
  return toClock(d.getHours() * 60 + d.getMinutes());
};
const dayStart = (date: ISODate) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};

/** "10:40" (the last time it was that), "20m" or "20" (that long ago), "now"; or what's wrong with it. */
export function readMoment(raw: string, now: number): number | string {
  const s = raw.trim().toLowerCase().replace(/\s*ago$/, "");
  if (!s) return "";
  if (s === "now") return now;
  const at = readClock(s);
  if (at) {
    const d = new Date(now);
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(at.slice(0, 2)), Number(at.slice(3))).getTime();
    return t <= now ? t : t - 24 * 60 * MIN;
  }
  const h = /^\d+$/.test(s) ? Number(s) / 60 : parseHours(s);
  return h === null ? `Can’t read “${raw.trim()}”. A time like 10:40, or how long ago: 20m.` : now - h * 60 * MIN;
}

/** Until when time is logged already that a start at `from`, before `to` where it began until now, would count again. */
function loggedThen(log: LogEntry[], run: PomodoroRun, from: number, to: number): number | null {
  const day = dayStart(run.date);
  // a stretch's lines together: they were one after the other, from when the first began
  const spans = new Map<string, { start: number; ms: number }>();
  for (const e of viewLog(log).checkins.values()) {
    const at = e.from ?? (/^\d{2}:\d{2}$/.test(e.block) ? e.block : null);
    if (e.date !== run.date || !e.hours || !at || e.block === `s:${run.id}`) continue;
    const start = day + (Number(at.slice(0, 2)) * 60 + Number(at.slice(3))) * MIN;
    const key = e.block.startsWith("s:") ? e.block : `${e.workId}|${at}`;
    const x = spans.get(key);
    spans.set(key, { start: Math.min(x?.start ?? start, start), ms: (x?.ms ?? 0) + (e.hours - (e.also ?? 0)) * 60 * MIN });
  }
  const ends = [...spans.values()].filter((s) => s.start < to - MIN / 2 && s.start + s.ms > from + MIN / 2).map((s) => Math.min(to, s.start + s.ms));
  return ends.length ? Math.max(...ends) : null;
}

const minutes = (ms: number) => fmtMin(Math.round(ms / MIN));
/** What a correction changes, in words. */
function said(was: PomodoroRun, run: PomodoroRun, now: number, what: string): Fixed {
  const [a, b] = [timeOf(was, now), timeOf(run, now)];
  const names = run.timer?.names ?? {};
  const moved = [...new Set([...a.keys(), ...b.keys()])]
    .map((id) => ({ name: id === UNSURE ? "no task yet" : (names[id] ?? was.name), by: (b.get(id)?.ms ?? 0) - (a.get(id)?.ms ?? 0) }))
    .filter((x) => Math.abs(x.by) >= MIN / 2);
  const whose = moved.length ? `: ${moved.map((x) => `${minutes(Math.abs(x.by))} ${x.by > 0 ? "more" : "less"} for ${x.name}`).join(", ")}` : "";
  const says = `${what}. ${minutes(workedMs(was, now))} → ${minutes(workedMs(run, now))}${whose}.`;
  if (run.timer?.style !== "focus") return { run, says, pomodoro: null };
  const [p, q] = [runState(was, now), runState(run, now)];
  const word = (s: typeof q) => (s.phase === "over" ? "over" : `${s.phase === "rest" ? "a rest" : "a focus"}, ${minutes(s.left)} left`);
  return { run, says, pomodoro: word(p) === word(q) ? null : q.phase === "over" ? "Its pomodoro ends there too." : `Its pomodoro was on ${word(p)}; now it is on ${word(q)}.` };
}

function began(run: PomodoroRun, log: LogEntry[], t: number, now: number): Fixed | string {
  if (t < dayStart(run.date)) return "That is before the day it began.";
  const twice = t < run.startedAt ? loggedThen(log, run, t, run.startedAt) : null;
  if (twice) return `Time until ${clock(twice)} is logged already: that is the earliest.`;
  return said(run, beganAt(run, t), now, `Began at ${clock(t)}`);
}

/** One of them, as typed: what it would be, or what's wrong with it ("" while something is still to type). */
export function readFix(run: PomodoroRun, log: LogEntry[], kind: FixKind, typed: string[], now: number): Fixed | string {
  const pauses = pausesOf(run);
  const last = pauses.at(-1);
  const t = readMoment(typed[0] ?? "", now);
  if (typeof t === "string") return t;
  const before = `The timer began at ${clock(run.startedAt)}.`;
  if (kind === "began") {
    return began(run, log, t, now);
  }
  if (t < run.startedAt - MIN) return before;
  if (kind === "stopped") return said(run, stoppedAt(run, Math.max(t, run.startedAt)), now, `Stopped at ${clock(t)}`);
  if (kind === "on") {
    if (last?.to !== null || !last) return "It isn't paused.";
    if (t < last.from - MIN) return `The pause began at ${clock(last.from)}.`;
    return said(run, movePause(run, pauses.length - 1, { to: Math.max(t, last.from) }), now, `Went on at ${clock(t)}`);
  }
  const to = readMoment(typed[1]?.trim() ? typed[1] : "now", now);
  if (typeof to === "string") return to;
  if (to <= t) return "The break ends before it begins.";
  return said(run, hadBreak(run, Math.max(t, run.startedAt), to), now, `A break from ${clock(t)} to ${to === now ? "now" : clock(to)}`);
}

/**
 * So many minutes more (or, below zero, less) worked: the last pause ended that much earlier (while paused: began later), or
 * with no pause it began earlier.
 */
export function moreOf(run: PomodoroRun, log: LogEntry[], by: number, now: number): Fixed | string {
  const pauses = pausesOf(run);
  const last = pauses.at(-1);
  const i = pauses.length - 1;
  if (!last) return run.startedAt - by * MIN > now ? `It has only ${minutes(now - run.startedAt)}.` : began(run, log, run.startedAt - by * MIN, now);
  if (last.to === null) {
    const from = last.from + by * MIN;
    const least = pauses[i - 1]?.to ?? run.startedAt;
    if (from > now) return `It has been paused for only ${minutes(now - last.from)}.`;
    if (from < least) return `Only ${minutes(last.from - least)} were worked before this pause.`;
    return said(run, movePause(run, i, { from }), now, `Paused since ${clock(from)}`);
  }
  const to = last.to - by * MIN;
  if (to < last.from) return `The last pause was only ${minutes(last.to - last.from)}.`;
  if (to > now) return `Only ${minutes(now - last.to)} were worked since the last pause.`;
  return said(run, movePause(run, i, { to }), now, to === last.from ? "No pause then" : `Went on at ${clock(to)}`);
}

// ---- kept, and taken back

let kept: { before: PomodoroRun; after: PomodoroRun | null; inputs: unknown; log: LogEntry[] } | null = null;
/** Keeps one; Undo takes it back as long as nothing was changed or pressed after it (`c`: the plan and the log as they are now). */
export function keepFix(f: Fixed, c: { inputs: unknown; log: LogEntry[]; now: number }) {
  const before = pomodoroRun();
  if (!before) return;
  kept = { before, after: f.run, inputs: c.inputs, log: c.log };
  // under a minute left is nothing to ask about, as with Stop
  const nothing = runState(f.run, c.now).phase === "over" && workedMs(f.run, c.now) < MIN;
  if (nothing) kept.after = null;
  setPomodoroRun(nothing ? null : f.run);
}
/** Whether Undo would take back a correction now. */
export const canUndoFix = (c: { inputs: unknown; log: LogEntry[] }) => !!kept && kept.inputs === c.inputs && kept.log === c.log && JSON.stringify(pomodoroRun()) === JSON.stringify(kept.after);
/** Takes it back; false when it isn't the last thing done. */
export function undoFix(c: { inputs: unknown; log: LogEntry[] }): boolean {
  if (!canUndoFix(c)) return false;
  setPomodoroRun(kept!.before);
  kept = null;
  return true;
}

// ---- the form on the card: open, and on what

let form: FixKind | null = null;
const { subscribe, changed } = createListeners();
export const onFixForm = subscribe;
export const fixForm = () => form;
export function openFix(kind: FixKind | null) {
  form = kind;
  changed();
}
