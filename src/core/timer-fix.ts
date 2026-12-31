import { runState, stopRun, type PomodoroRun } from "./pomodoro";

/**
 * A timer set right while it runs (user, 31 Dec 2026): you forgot to pause it, to go on, or to start it. A run is what was
 * pressed and when, so a correction moves a press or puts one in, never a count; everything that reads the run (the card,
 * the small window, the day's hours, Stop's question) is right with it. The time goes to or comes from the task that was
 * on at that moment. Pure functions; what is asked and said is in logic/timer-fix.ts.
 */

type Event = PomodoroRun["events"][number];
/** From pause to resume; `to` null: paused still. */
export interface Pause {
  from: number;
  to: number | null;
}

export function pausesOf(run: PomodoroRun): Pause[] {
  const out: Pause[] = [];
  for (const e of run.events) {
    const last = out.at(-1);
    if (e.kind === "pause" && last?.to !== null) out.push({ from: e.at, to: null });
    else if (e.kind === "resume" && last?.to === null) last.to = e.at;
  }
  return out;
}

/** Pauses in order, those that meet as one. */
function joined(all: Pause[]): Pause[] {
  const out: Pause[] = [];
  for (const p of [...all].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && (last.to === null || p.from <= last.to)) last.to = last.to === null || p.to === null ? null : Math.max(last.to, p.to);
    else out.push({ ...p });
  }
  return out.filter((p) => p.to === null || p.to > p.from);
}

/** The run with these pauses and its other presses where they are. A skip still ends the focus or rest that is on by then. */
function withPauses(run: PomodoroRun, pauses: Pause[], start = run.startedAt, events = run.events): PomodoroRun {
  const was = (e: Event, i: number) => (e.kind === "skip" ? runState({ ...run, events: run.events.slice(0, i) }, e.at) : null);
  const skipped = new Map(run.events.map((e, i) => [e, was(e, i)]));
  const all: Event[] = [...events.filter((e) => e.kind !== "pause" && e.kind !== "resume"), ...joined(pauses).flatMap((p): Event[] => [{ kind: "pause", at: p.from }, ...(p.to === null ? [] : [{ kind: "resume" as const, at: p.to }])])];
  // at the same moment, as they were pressed
  const order = all.map((e, i) => ({ e, i })).sort((a, b) => a.e.at - b.e.at || a.i - b.i);
  const out: PomodoroRun = { ...run, startedAt: start, events: [] };
  for (const { e } of order) {
    if (e.kind === "skip") {
      const now = runState(out, e.at);
      const then = skipped.get(e);
      // the focus it ended has its own end now, or hasn't begun: nothing to skip
      if (now.phase === "over" || now.phase !== then?.phase) continue;
      out.events.push({ ...e, index: now.index });
    } else out.events.push(e);
  }
  return out;
}

/** It began then, earlier or later. Presses before a later start are gone; what was on by then is what it began with. */
export function beganAt(run: PomodoroRun, at: number): PomodoroRun {
  const ons = run.events.filter((e) => e.kind === "on");
  // (one that was on for no time at all, as when two are started one after the other, isn't what it began with)
  const first = ons.findLast((e) => e.at <= Math.max(at, run.startedAt)) ?? ons[0];
  const before = new Set<Event>(ons.slice(0, ons.indexOf(first)));
  const events = run.events.flatMap((e): Event[] => {
    if (e === first) return [{ ...e, at }];
    if (e.at >= at) return before.has(e) ? [] : [e];
    // a pomodoro turned on before then goes on being one
    return e.kind === "periods" ? [{ ...e, at }] : [];
  });
  // what it goes to comes first of what was pressed at that moment
  events.sort((a, b) => a.at - b.at || Number(b.kind === "on") - Number(a.kind === "on"));
  const pauses = pausesOf(run).flatMap((p) => (p.to !== null && p.to <= at ? [] : [{ ...p, from: Math.max(p.from, at) }]));
  return withPauses(run, pauses, at, events);
}

/** There was a break from then to then. */
export const hadBreak = (run: PomodoroRun, from: number, to: number): PomodoroRun => withPauses(run, [...pausesOf(run), { from, to }]);

/** Paused since then, not since the pause was pressed; or going on again since then. */
export function movePause(run: PomodoroRun, i: number, to: Partial<Pause>): PomodoroRun {
  return withPauses(run, pausesOf(run).map((p, k) => (k === i ? { ...p, ...to } : p)));
}

/** It stopped then: what was pressed after it is gone. */
export const stoppedAt = (run: PomodoroRun, at: number): PomodoroRun => stopRun({ ...run, events: run.events.filter((e) => e.at <= at) }, at);
