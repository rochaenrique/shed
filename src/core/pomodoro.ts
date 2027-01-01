import { z } from "zod";
import { formatShort, type ISODate } from "./dates";
import { toClock } from "./events";
import { checkinKey, type LogView } from "./log";
import { roughDay, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { daySessions, type SessionRow } from "./today";

/**
 * Pomodoro (DESIGN.md §8.6): a stretch of time split into focus and rest, and a run through it. A run is what was
 * pressed and when (start, pause, skip, stop…), never a count of ticks: where it is comes from those times and the
 * clock, so a reload, a computer asleep or a slow tab loses nothing. Pure functions; the run is kept on the device
 * (logic/pomodoro.ts), never in the plan.
 */

export type PeriodKind = "focus" | "rest";
export interface Period {
  kind: PeriodKind;
  minutes: number;
}
/** With rests, or all in one go. */
export type Way = "split" | "whole";

/** How long to focus and to rest, in minutes. */
export interface Rhythm {
  focus: number;
  rest: number;
  /** the longer rest that ends a set */
  long: number;
  /** focuses in a set; 0: no longer rest */
  every: number;
}
/** 25 and 5, and 15 after every fourth. */
export const CLASSIC: Rhythm = { focus: 25, rest: 5, long: 15, every: 4 };
/** The least and the most each can be. */
export const RHYTHM_LIMITS = { focus: [5, 180], rest: [1, 60], long: [1, 90], every: [0, 8] } as const;
export const inLimits = (r: Rhythm): Rhythm => {
  const fit = (k: keyof Rhythm) => Math.min(RHYTHM_LIMITS[k][1], Math.max(RHYTHM_LIMITS[k][0], Math.round(r[k])));
  // (a longer rest is never the shorter one)
  return { focus: fit("focus"), rest: fit("rest"), long: Math.max(fit("rest"), fit("long")), every: fit("every") };
};
export const sameRhythm = (a: Rhythm, b: Rhythm) => a.focus === b.focus && a.rest === b.rest && a.every === b.every && (!a.every || a.long === b.long);

const isLong = (nth: number, r: Rhythm) => r.every > 0 && nth % r.every === 0;
const restAfter = (nth: number, r: Rhythm) => (isLong(nth, r) ? r.long : r.rest);
/** The shortest focus worth splitting for: four fifths of the one aimed at. */
const leastFocus = (r: Rhythm) => Math.max(1, Math.round(r.focus * 0.8));
/** The shortest stretch that gets a rest. */
export const leastSplit = (r: Rhythm) => 2 * leastFocus(r) + restAfter(1, r);

/** Focus and rest, over and over, for as long as anyone sits: after `done` focuses of it. */
export function cycleOf(r: Rhythm, done = 0): Period[] {
  const pairs = Math.min(120, Math.ceil((16 * 60) / (r.focus + r.rest)));
  return Array.from({ length: pairs }, (_, i): Period[] => [{ kind: "focus", minutes: r.focus }, { kind: "rest", minutes: restAfter(done + i + 1, r) }]).flat();
}
/** One set: its focuses and rests, the longer one last. */
export const setOf = (r: Rhythm): Period[] => cycleOf(r).slice(0, 2 * (r.every || 1));
/** How much of the time a rhythm rests, 0 to 1. */
export function restShare(r: Rhythm): number {
  const sum = (kind: PeriodKind) => setOf(r).reduce((s, p) => s + (p.kind === kind ? p.minutes : 0), 0);
  return sum("rest") / (sum("rest") + sum("focus"));
}

/**
 * A stretch as focus and rest, in whole minutes that add up to it, focus first and last. As many focus periods as
 * bring them nearest the rhythm's (25m), none under four fifths of it (20m): so under 45m (20 · 5 · 20) there's no
 * rest. Lengths go by fives when the stretch does, the longer ones first.
 */
export function splitMinutes(total: number, way: Way = "split", r: Rhythm = CLASSIC): Period[] {
  const all = Math.max(1, Math.floor(total));
  let best = { n: 1, focus: all, off: Infinity };
  for (let n = 2, rests = 0; way === "split"; n++) {
    rests += restAfter(n - 1, r);
    const focus = all - rests;
    if (focus / n < leastFocus(r)) break;
    const off = Math.abs(focus / n - r.focus);
    if (off < best.off - 1e-9) best = { n, focus, off };
  }
  const unit = best.focus % 5 === 0 ? 5 : 1;
  const units = best.focus / unit;
  const out: Period[] = [];
  for (let i = 0; i < best.n; i++) {
    if (i) out.push({ kind: "rest", minutes: restAfter(i, r) });
    out.push({ kind: "focus", minutes: (Math.floor(units / best.n) + (i < units % best.n ? 1 : 0)) * unit });
  }
  return out;
}

// ---- a run

const PeriodSchema = z.object({ kind: z.enum(["focus", "rest"]), minutes: z.number().nonnegative() });
const at = z.number();
const EventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pause"), at }),
  z.object({ kind: z.literal("resume"), at }),
  /** `index`: the period skipped, so a press just as it ended doesn't skip the next one too */
  z.object({ kind: z.literal("skip"), at, index: z.number() }),
  z.object({ kind: z.literal("stop"), at }),
  /**
   * the period then on and those after it, instead of what was left. `from`: a pomodoro begins on a timer that was on:
   * with what went by of the stretch as part of its first focus, or here, with a focus of its own
   */
  z.object({ kind: z.literal("periods"), at, periods: z.array(PeriodSchema).min(1), from: z.enum(["stretch", "here"]).optional() }),
  // a timer's (timer.ts): what the time goes to from then on (none: not sure yet), whether several each get all of it,
  // and whose the time not sure of until then was
  z.object({ kind: z.literal("on"), at, ids: z.array(z.string()), both: z.literal(true).optional(), credit: z.string().optional() }),
  /** "still working?": yes */
  z.object({ kind: z.literal("still"), at }),
]);
const ShareSchema = z.object({
  id: z.string(),
  minutes: z.number().nonnegative(),
  /** the part of them that another task on at the same time counts already */
  also: z.number().nonnegative(),
});
export type TimerShare = z.infer<typeof ShareSchema>;
const SpanSchema = z.object({ start: z.number(), end: z.number() });
const BlockSchema = SpanSchema.extend({ date: z.string(), parts: z.array(SpanSchema).optional() });
export const RunSchema = z.object({
  id: z.string(),
  workId: z.string(),
  /** the task's name then, for when it's gone */
  name: z.string(),
  /** today's block it's for, as it was then; none: the task alone */
  block: BlockSchema.nullable(),
  /** what the time was filled in from, in words (fillText) */
  filled: z.string(),
  /** the day and minute it started, for time logged at no block */
  date: z.string(),
  start: z.number(),
  startedAt: z.number(),
  way: z.enum(["split", "whole"]),
  /** its focus and rest; none: 25 and 5 */
  rhythm: z.object({ focus: z.number().positive(), rest: z.number().positive(), long: z.number().positive(), every: z.number().nonnegative() }).optional(),
  periods: z.array(PeriodSchema).min(1),
  events: z.array(EventSchema),
  /** the minutes to log, when changed from the focused ones */
  logMinutes: z.number().optional(),
  /** the check-in it made; taken back with Undo, the offer is there again */
  logged: z.object({ date: z.string(), block: z.string(), minutes: z.number(), /** a timer's on a Timeline day: the entries, each at its own block or time */ ids: z.array(z.string()).optional() }).optional(),
  /** a timer (timer.ts): it goes from task to task, until you stop. Without it, a pomodoro on one task */
  timer: z
    .object({
      style: z.enum(["open", "focus"]),
      /** the tasks' names when they were put on, for one that's gone since */
      names: z.record(z.string(), z.string()),
      /** ticked while another task had the time: offered at Stop */
      seen: z.array(z.string()).optional(),
      /** their part of the day was ticked, the task isn't finished: off the list until Stop logs their time */
      parts: z.array(z.string()).optional(),
      /** where the time went, changed by hand at Stop */
      shares: z.array(ShareSchema).optional(),
    })
    .optional(),
});
export type PomodoroRun = z.infer<typeof RunSchema>;
/** A run's focus and rest. */
export const rhythmOf = (run: PomodoroRun): Rhythm => run.rhythm ?? CLASSIC;
export type RunBlock = z.infer<typeof BlockSchema>;
type RunEvent = z.infer<typeof EventSchema>;

/** A stored run read back; anything unreadable is no run. */
export function readRun(raw: string | null): PomodoroRun | null {
  try {
    return RunSchema.safeParse(JSON.parse(raw ?? "null")).data ?? null;
  } catch {
    return null;
  }
}

const MIN = 60_000;

export interface RunPeriod {
  kind: PeriodKind;
  /** its length; for one cut short, what it lasted (ms) */
  ms: number;
  spent: number;
  state: "done" | "skipped" | "now" | "ahead";
}
export interface RunState {
  phase: PeriodKind | "over";
  paused: boolean;
  /** stopped by hand, before the end */
  stopped: boolean;
  /** the period on now, in `periods` */
  index: number;
  /** the first period of the pomodoro: later than the first where it began on a timer that was on */
  first: number;
  periods: RunPeriod[];
  /** left in this period, and in the whole run (ms) */
  left: number;
  runLeft: number;
  /** when this period and the run end, on the clock; null while paused or over */
  endsAt: number | null;
  runEndsAt: number | null;
  /** the whole run: what went by and what's ahead (ms) */
  total: number;
  focused: number;
  next: RunPeriod | null;
  /** periods that ended by themselves, with when: what a notification is for */
  switches: { index: number; at: number }[];
}

/** How long until so much more focus is done (ms), with the rests in between; null when the periods there are don't reach. */
export function untilFocused(s: RunState, focus: number): number | null {
  if (s.phase === "over") return null;
  let wait = 0;
  for (const p of s.periods.slice(s.index)) {
    const left = p.ms - p.spent;
    if (p.kind === "focus") {
      if (focus <= left) return wait + focus;
      focus -= left;
    }
    wait += left;
  }
  return null;
}

/** Where a run is at a time: everything pressed so far, carried on to `now`. */
export function runState(run: PomodoroRun, now: number): RunState {
  const periods: RunPeriod[] = run.periods.map((p) => ({ kind: p.kind, ms: p.minutes * MIN, spent: 0, state: "ahead" }));
  const switches: RunState["switches"] = [];
  let i = 0;
  let t = run.startedAt;
  let paused = false;
  let stopped = false;
  let begun = 0;
  const over = () => stopped || i >= periods.length;
  const carryOn = (to: number) => {
    while (!paused && !over() && to > t) {
      const p = periods[i];
      const need = p.ms - p.spent;
      if (to - t < need) {
        p.spent += to - t;
        break;
      }
      p.spent = p.ms;
      p.state = "done";
      t += need;
      switches.push({ index: i++, at: t });
    }
    // a clock set back holds the run where it was
    t = Math.max(t, to);
  };
  const cut = (state: "done" | "skipped") => {
    periods[i].ms = periods[i].spent;
    periods[i].state = state;
    i++;
  };
  for (const e of run.events) {
    carryOn(e.at);
    if (over()) break;
    if (e.kind === "pause") paused = true;
    else if (e.kind === "resume") paused = false;
    else if (e.kind === "skip") {
      if (e.index === i) cut("skipped");
    } else if (e.kind === "stop") {
      cut("skipped");
      stopped = true;
      // what a stop left out isn't part of the run
      periods.length = i;
    } else if (e.kind === "periods") {
      const [first, ...rest] = e.periods.map((p): RunPeriod => ({ kind: p.kind, ms: p.minutes * MIN, spent: 0, state: "ahead" }));
      periods.length = i + 1;
      if (e.from === "here" && periods[i].spent > 0) {
        // what went by was no focus of the pomodoro's
        cut("done");
        periods.push(first, ...rest);
        begun = i;
        continue;
      }
      if (e.from) begun = i;
      // the same kind goes on, longer or shorter; another kind starts here
      if (first.kind === periods[i].kind && first.ms > periods[i].spent) periods[i].ms = first.ms;
      // as long as it gets: over now, by this press and not by itself
      else if (first.kind === periods[i].kind) cut("done");
      else {
        cut("skipped");
        periods.push(first);
      }
      periods.push(...rest);
    }
  }
  carryOn(now);
  const ended = over();
  if (!ended) periods[i].state = "now";
  const left = ended ? 0 : periods[i].ms - periods[i].spent;
  const runLeft = ended ? 0 : left + periods.slice(i + 1).reduce((s, p) => s + p.ms, 0);
  const ticking = !ended && !paused;
  return {
    phase: ended ? "over" : periods[i].kind,
    paused: paused && !ended,
    stopped,
    index: Math.min(i, periods.length - 1),
    first: begun,
    periods,
    left,
    runLeft,
    endsAt: ticking ? t + left : null,
    runEndsAt: ticking ? t + runLeft : null,
    total: periods.reduce((s, p) => s + p.ms, 0),
    focused: periods.reduce((s, p) => s + (p.kind === "focus" ? p.spent : 0), 0),
    next: ended ? null : (periods[i + 1] ?? null),
    switches,
  };
}

/** Whole minutes focused so far. */
export const focusedMinutes = (s: Pick<RunState, "focused">) => Math.floor(s.focused / MIN + 1e-6);

const withEvent = (run: PomodoroRun, e: RunEvent): PomodoroRun => ({ ...run, events: [...run.events, e] });

export function pauseRun(run: PomodoroRun, now: number): PomodoroRun {
  const s = runState(run, now);
  return s.phase === "over" ? run : withEvent(run, { kind: s.paused ? "resume" : "pause", at: now });
}
/** On to the next period; past the last one, the run is over. */
export function skipPeriod(run: PomodoroRun, now: number): PomodoroRun {
  const s = runState(run, now);
  return s.phase === "over" ? run : withEvent(run, { kind: "skip", at: now, index: s.index });
}
export const stopRun = (run: PomodoroRun, now: number): PomodoroRun => (runState(run, now).phase === "over" ? run : withEvent(run, { kind: "stop", at: now }));

/**
 * Another length for the whole run, or the other way through it, once it's going. What went by stays; the period on
 * now goes on (one already as long as a focus should be is followed by a rest), and the rest is split again.
 */
export function reshapeRun(run: PomodoroRun, now: number, change: { minutes?: number; way?: Way; rhythm?: Rhythm }): PomodoroRun {
  const s = runState(run, now);
  if (s.phase === "over") return run;
  const way = change.way ?? run.way;
  const r = change.rhythm ?? rhythmOf(run);
  const p = s.periods[s.index];
  const spent = p.spent / MIN;
  const gone = s.periods.slice(0, s.index).reduce((a, x) => a + x.ms, 0) / MIN + spent;
  // never less than a minute from now
  const left = Math.max(1, change.minutes === undefined ? s.runLeft / MIN : change.minutes - gone);
  /** split, the part of a minute kept in the first period */
  const split = (m: number) => splitMinutes(m, way, r).map((x, i) => (i || m < 1 ? x : { ...x, minutes: x.minutes + (m - Math.floor(m)) }));
  let periods: Period[];
  if (p.kind === "rest") {
    const rest = s.left / MIN;
    periods = left >= rest + 5 ? [{ kind: "rest", minutes: spent + rest }, ...split(left - rest)] : [{ kind: "focus", minutes: left }];
  } else {
    periods = split(spent + left);
    if (periods[0].minutes <= spent) periods = way === "split" && left - r.rest >= leastFocus(r) ? [{ kind: "focus", minutes: spent }, { kind: "rest", minutes: r.rest }, ...split(left - r.rest)] : [{ kind: "focus", minutes: spent + left }];
  }
  return { ...withEvent(run, { kind: "periods", at: now, periods }), way, ...(change.rhythm && { rhythm: change.rhythm }) };
}

// ---- the plan: what time to fill in, and where the focused time is logged

/** A day's blocks of a task as Today shows them: back-to-back ones as one. */
function blocksOn(sched: Schedule | null, v: LogView, workId: string, date: ISODate): SessionRow[] {
  const day = sched?.days.find((d) => d.date === date);
  return day ? daySessions(sched!, v, day, false).filter((r) => r.workId === workId) : [];
}
/** Not checked in; one ticked early shows no tick (its time went back to the day), but it's done. */
const isOpen = (r: SessionRow, v: LogView, date: ISODate) => !r.status && !v.checkins.has(checkinKey(r.workId, date, toClock(r.start)));
const asBlock = (r: SessionRow, date: ISODate): RunBlock => ({ date, start: r.start, end: r.end, ...(r.parts && { parts: r.parts }) });

/** The blocks of a day not checked in, in time order. */
export function openBlocks(sched: Schedule | null, v: LogView, date: ISODate): { workId: string; block: RunBlock }[] {
  const day = sched?.days.find((d) => d.date === date);
  return day ? daySessions(sched!, v, day, false).filter((r) => isOpen(r, v, date)).map((r) => ({ workId: r.workId, block: asBlock(r, date) })) : [];
}
/** The block to do now: the one on now, else today's next, else one still open from earlier today (as Focus). */
export function blockToDo(sched: Schedule | null, v: LogView, today: ISODate, minute: number): { workId: string; block: RunBlock } | null {
  const day = sched?.days.find((d) => d.date === today);
  if (!day) return null;
  const open = daySessions(sched!, v, day, false).filter((r) => isOpen(r, v, today));
  const r = open.find((x) => x.start <= minute && minute < x.end) ?? open.find((x) => x.end > minute) ?? open[0];
  return r ? { workId: r.workId, block: asBlock(r, today) } : null;
}

/** Hours a task still needs; null when it has no set amount. */
function hoursLeft(input: PlanInput, sched: Schedule | null, v: LogView, workId: string): number | null {
  const b = sched?.buckets.find((x) => x.id === workId);
  const d = input.work.find((w) => w.id === workId)?.demand;
  const need = b ? (b.mode === "fixed" ? b.demand : null) : d?.kind === "fixed" ? d.hours : null;
  return need === null ? null : Math.max(0, need - v.actuals.reduce((s, a) => s + (a.workId === workId ? a.hours : 0), 0));
}

export interface Fill {
  minutes: number;
  /** what it was taken from, in words */
  text: string;
  /** today's block it's for; none on another day, or for the task alone */
  block: RunBlock | null;
}
/** the most filled in for a task with no block to go by */
const MOST = 120;

/**
 * The time to fill in: what's left of the block on now; else its next block's length (or what's left on the task, if
 * less); with no block, what's left on the task. `picked`: the block it was asked on, when there was one.
 */
export function fillFor(input: PlanInput, sched: Schedule | null, v: LogView, workId: string, today: ISODate, minute: number, picked?: RunBlock): Fill {
  const hours = hoursLeft(input, sched, v, workId);
  const need = hours ? Math.round(hours * 60) : null;
  let b = picked;
  if (!b)
    for (const d of sched?.days ?? []) {
      if (d.date < today) continue;
      // planned by week: its times there are only a spread of the week's hours
      if (roughDay(sched, d.date)) break;
      const r = blocksOn(sched, v, workId, d.date).find((x) => isOpen(x, v, d.date) && (d.date > today || x.end > minute));
      if (r) {
        b = asBlock(r, d.date);
        break;
      }
    }
  if (b) {
    const clock = `${toClock(b.start)}–${toClock(b.end)}`;
    if (b.date === today && b.start <= minute && minute < b.end) return { minutes: b.end - minute, text: `the time left in its block, until ${toClock(b.end)}`, block: b };
    const length = b.end - b.start;
    const block = b.date === today ? b : null;
    if (need !== null && need < length) return { minutes: Math.max(1, need), text: `the time left on the task, less than its block ${clock}`, block };
    return { minutes: length, text: `the length of its ${picked ? "" : "next "}block, ${b.date === today ? "" : `${formatShort(b.date)} `}${clock}`, block };
  }
  if (need) return { minutes: Math.min(need, MOST), text: need > MOST ? "2h of the time left on the task; it has no block" : "the time left on the task; it has no block", block: null };
  return { minutes: CLASSIC.focus, text: "one focus; the task has no block or time left to go by", block: null };
}

export function newRun(o: { id: string; workId: string; name: string; fill: Fill; minutes?: number; way: Way; rhythm?: Rhythm; today: ISODate; minute: number; now: number }): PomodoroRun {
  return {
    id: o.id,
    workId: o.workId,
    name: o.name,
    block: o.fill.block,
    filled: o.minutes === undefined || o.minutes === o.fill.minutes ? o.fill.text : "",
    date: o.today,
    start: o.minute,
    startedAt: o.now,
    way: o.way,
    ...(o.rhythm && { rhythm: o.rhythm }),
    periods: splitMinutes(o.minutes ?? o.fill.minutes, o.way, o.rhythm),
    events: [],
  };
}

/** Where a run's focused time goes when it's confirmed. */
export type RunTarget =
  /** this run logged it */
  | { kind: "logged"; minutes: number }
  /** the block was checked in some other way since: nothing to log twice */
  | { kind: "already"; outcome: "done" | "partial" }
  /** the task isn't in the plan */
  | { kind: "gone" }
  | { kind: "block"; block: RunBlock }
  /** no block to check in (none then, or it's elsewhere now): time at the run's start, as Today's Log time */
  | { kind: "time"; date: ISODate; start: number };

export function runTarget(run: PomodoroRun, sched: Schedule | null, v: LogView, today: ISODate, exists: boolean): RunTarget {
  if (run.logged && v.checkins.has(checkinKey(run.workId, run.logged.date, run.logged.block))) return { kind: "logged", minutes: run.logged.minutes };
  if (!exists) return { kind: "gone" };
  const b = run.block;
  /** a check-in at a block's start, made since the run began (one skipped has no time in it) */
  const since = (x: RunBlock) =>
    (x.parts ?? [x])
      .map((p) => v.checkins.get(checkinKey(run.workId, x.date, toClock(p.start))))
      .find((c) => c && c.at > run.startedAt && c.outcome !== "skipped");
  if (b) {
    const c = since(b);
    if (c) return { kind: "already", outcome: c.outcome === "partial" ? "partial" : "done" };
    // a day gone by is no longer in the schedule: its block is as it was
    if (!sched || b.date < today) {
      if (!v.checkins.has(checkinKey(run.workId, b.date, toClock(b.start)))) return { kind: "block", block: b };
    } else {
      const now = blocksOn(sched, v, run.workId, b.date).filter((r) => isOpen(r, v, b.date));
      const overlap = (r: SessionRow) => Math.min(r.end, b.end) - Math.max(r.start, b.start);
      const same = now.find((r) => (r.parts ?? [r]).some((p) => p.start === b.start)) ?? now.filter((r) => overlap(r) > 0).sort((x, y) => overlap(y) - overlap(x))[0];
      if (same) return { kind: "block", block: asBlock(same, b.date) };
    }
  }
  // a minute of its own: another check-in of the task there would be replaced
  let start = run.start;
  while (start < 24 * 60 - 1 && v.checkins.has(checkinKey(run.workId, run.date, toClock(start)))) start++;
  return { kind: "time", date: run.date, start };
}

/** What a number of minutes counts as in the log: whole minutes. */
export const loggedHours = (minutes: number) => Math.max(0, Math.round(minutes)) / 60;
