import { demandHours } from "@/core/compile";
import { addDays, formatShort, type ISODate } from "@/core/dates";
import { generatedWork } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { focusedMinutes, runState, type PomodoroRun } from "@/core/pomodoro";
import { isProject, projectOf } from "@/core/projects";
import { templateIds } from "@/core/repeat";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { onNow } from "@/core/timer";
import { ancestors, inherited, subtreeIds } from "@/core/work";
import { dayColour } from "./car-look";
import { CAR_AWAY, CAR_STEPS, carStep } from "./car-steps";
import { createListeners, kept, onChangedOutside } from "./device";
import { isListDay, listView } from "./list-day";
import { onTimer, pending, timerRows, timerState } from "./timer";

/**
 * A project's progress as a picture that moves (DESIGN.md §8.11): how far the project is, which project's picture a view
 * shows, and what is written beside it. A List day has one too, of its own hours. The picture itself is drawn in lib/garage, which knows nothing of the plan.
 */

/** What can be picked for a project. The tree and the clock come later (TODO.md, "Progress animations"). */
export const ANIMATIONS = [{ id: "car", name: "Car", about: "A mechanic puts a car back together as the project's hours are done. It drives away when you mark the project done." }] as const;
export type AnimationId = (typeof ANIMATIONS)[number]["id"];

/** The project's picture; null: none. */
export function setAnimation(b: Work, to: AnimationId | null) {
  if (to) b.animation = to;
  else delete b.animation;
}
/** The one it has, when this app knows it: a plan from a newer app may name another. */
export const animationOf = (w: Work): AnimationId | null => ANIMATIONS.find((a) => a.id === w.animation)?.id ?? null;
/** Only a project has one, and one that repeats never gets anywhere. */
export const canAnimate = (work: Work[], w: Work) => isProject(work, w) && !w.repeat;

// ───────────────────────── how far a project is ─────────────────────────

export interface Progress {
  /** of its tasks' hours, those done: 0 to 100. null: none of its tasks has a length to count */
  percent: number | null;
  /** marked done itself. Its last task done isn't enough: more may be coming (user, 26 Dec 2026) */
  done: boolean;
  /** all there is in it is done, and it isn't marked done */
  ready: boolean;
}
/** Lengths that lead somewhere; a rate or a share of the time goes on for ever. */
const lengthOf = ({ demand }: Work) => (demand.kind === "fixed" || demand.kind === "derived" ? (demandHours(demand, 1) ?? 0) : 0);

/**
 * A task counts by its length: what is logged on it, at most all of it, and all of it once it's done. `timed` are the
 * hours the timer has that the log doesn't yet. What repeats, what events make, reminders and what isn't planned
 * (inbox, backlog, dropped) are left out: they would move the end, or never get there.
 */
export function progressOf(inputs: Pick<PlanInput, "work">, log: LogEntry[], project: string, timed: ReadonlyMap<string, number> = new Map()): Progress {
  const { work } = inputs;
  const v = viewLog(log);
  if (v.done.has(project)) return { percent: 100, done: true, ready: false };
  const ids = subtreeIds(work, project);
  const repeats = templateIds(work);
  const byId = new Map(work.map((w) => [w.id, w]));
  const hours = new Map(timed);
  for (const a of v.actuals) if (ids.has(a.workId)) hours.set(a.workId, (hours.get(a.workId) ?? 0) + a.hours);
  let all = 0;
  let got = 0;
  let open = 0;
  for (const w of work) {
    if (!ids.has(w.id) || w.reminder || repeats.has(w.id)) continue;
    const need = lengthOf(w);
    const done = v.done.has(w.id) || ancestors(work, w.id, byId).some((a) => v.done.has(a.id));
    const status = inherited(work, w.id, false, byId).status ?? "next";
    if (!(need > 0) || (!done && status !== "next") || status === "dropped") continue;
    const part = done ? need : Math.min(need, hours.get(w.id) ?? 0);
    all += need;
    got += part;
    // time of the project's own has no mark but the project's: it's over with its hours
    if (!done && !(w.id === project && part >= need - 1e-6)) open++;
  }
  // down to a whole number: 60% on screen is never a step that hasn't come yet
  return { percent: all > 0 ? Math.floor((100 * got) / all + 1e-6) : null, done: false, ready: all > 0 && !open };
}

// ───────────────────────── which project shows ─────────────────────────

export interface Shown extends Progress {
  /** the project's id; a List day's is its `dayKey` */
  project: string;
  name: string;
  /** the project's: its car is painted in it (car-look.ts) */
  color: string;
  /** it is a List day's picture, not a project's */
  day?: ISODate;
  /** its step (car-steps.ts) */
  step: number;
  /** the timer runs on it, and isn't at a rest */
  working: boolean;
}
export interface Now {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  run: PomodoroRun | null;
  today: ISODate;
  minute: number;
  now: number;
}

/** What the timer or the pomodoro is on, whether it's working time now, and the hours of each task not logged yet. */
function running({ run, log, now }: Pick<Now, "run" | "log" | "now">): { on: string[]; working: boolean; timed: Map<string, number> } {
  if (!run) return { on: [], working: false, timed: new Map() };
  const s = runState(run, now);
  const working = s.phase === "focus" && !s.paused;
  if (run.timer) {
    const going = timerState(run, log, now) === "going";
    return { on: going ? onNow(run) : [], working: going && working, timed: pending(run, log, run.date, now)?.of ?? new Map() };
  }
  const over = s.phase === "over";
  // one that ended a day ago and was never logged isn't work to count any more
  const left = !run.logged && !(over && now - run.startedAt > 24 * 3_600_000);
  return { on: over ? [] : [run.workId], working, timed: left ? new Map([[run.workId, focusedMinutes(s) / 60]]) : new Map() };
}

/** The projects of tasks, those that a repeat or an event makes included. Built once per look. */
function projectsOf(inputs: PlanInput): (id: string) => Work | undefined {
  let all: Work[] | null = null;
  return (id) => projectOf(inputs.work, id) ?? projectOf((all ??= [...inputs.work, ...generatedWork(inputs)]), id);
}

const DAY = "day:";
/** A List day's picture goes by this where a project's goes by its id. */
export const dayKey = (date: ISODate) => DAY + date;

/**
 * A List day's picture: the hours worked of the hours it has, the timer's included, whatever they went to (user, 27 Dec
 * 2026). It is over with its hours, or when nothing is left on its list. Null: not a List day, or one with no hours.
 */
export function shownDay(n: Now, date: ISODate): Shown | null {
  if (!isListDay(n.inputs, date)) return null;
  const v = listView(n.inputs, n.sched, n.log, date, date === n.today ? n.minute : null, "best", onTimer(n.run, n.log, date, n.now));
  if (!v || v.of <= 0) return null;
  // (as the day's own line has it: a hundredth of an hour is only rounding)
  const done = v.allDone || v.worked >= v.of - 0.01;
  const percent = done ? 100 : Math.floor((100 * v.worked) / v.of + 1e-6);
  return { project: dayKey(date), name: date === n.today ? "Today" : formatShort(date), color: dayColour(date), day: date, percent, done, ready: false, step: carStep(percent, done), working: !done && n.run?.date === date && running(n).working };
}

/** One project's picture, or a List day's, wherever it is asked for by name (its panel, the large view). */
export function shownOf(n: Now, project: string): Shown | null {
  if (project.startsWith(DAY)) return shownDay(n, project.slice(DAY.length));
  const w = n.inputs.work.find((x) => x.id === project);
  if (!w || !canAnimate(n.inputs.work, w) || !animationOf(w)) return null;
  const r = running(n);
  const p = progressOf(n.inputs, n.log, project, r.timed);
  const of = projectsOf(n.inputs);
  return { ...p, project, name: w.name, color: w.color, step: carStep(p.percent ?? 0, p.done), working: r.working && !p.done && r.on.some((id) => of(id)?.id === project) };
}

/** A project that was finished shows its end this many days, if it hasn't played yet. */
const LEAVES_FOR = 7;

/**
 * The project whose picture a view shows. First one just marked done that still has to drive away; then what the timer
 * is on; then the first of today's tasks from now on; then where time was logged last; then the first there is; with
 * none left, one finished today.
 * `only`: with the timer on another project there is none (Focus and Pomodoro: nothing there is about other work).
 */
export function animatedNow(n: Now, seen: (project: string) => number, only = false): string | null {
  const { inputs, log, today } = n;
  const has = new Set(inputs.work.filter((w) => canAnimate(inputs.work, w) && animationOf(w)).map((w) => w.id));
  if (!has.size) return null;
  const v = viewLog(log);
  const since = addDays(today, -LEAVES_FOR);
  const leaving = [...has].filter((id) => (v.done.get(id) ?? "") >= since && seen(id) < CAR_AWAY).sort((a, b) => (v.done.get(b)! < v.done.get(a)! ? -1 : 1));
  if (leaving.length) return leaving[0];
  // with no other left, one finished today stays till the day is over
  const over = [...has].find((id) => v.done.get(id) === today) ?? null;
  for (const id of v.done.keys()) has.delete(id);
  if (!has.size) return over;
  const of = projectsOf(inputs);
  const first = (ids: string[]) => ids.map((id) => of(id)?.id).find((p): p is string => !!p && has.has(p));
  const { on } = running(n);
  const timing = first(on);
  if (timing) return timing;
  if (only && on.length) return null;
  const ahead = first(timerRows(n, today, n.minute).map((t) => t.workId));
  if (ahead) return ahead;
  let last: { project: string; date: string } | null = null;
  for (const a of v.actuals) {
    if (last && a.date <= last.date) continue;
    const p = of(a.workId)?.id;
    if (p && has.has(p)) last = { project: p, date: a.date };
  }
  return last?.project ?? inputs.work.find((w) => has.has(w.id))!.id;
}

// ───────────────────────── what is written beside it ─────────────────────────

/** "42% · Panels and wheels", and what it waits for. */
export function animationText(s: Shown): { at: string; next: string } {
  if (s.done) return { at: "Done", next: s.day ? "The day's hours are done: the car drives away." : "Finished: the car drives away." };
  if (s.percent === null) return { at: CAR_STEPS[0].name, next: "None of its tasks has a length yet, so there is nothing to count." };
  const at = `${s.percent}% · ${CAR_STEPS[s.step].name}`;
  if (s.ready) return { at, next: "Everything in it is done. Mark the project done and the car drives away." };
  const after = CAR_STEPS[s.step + 1];
  return { at, next: after ? `Next at ${after.at}%: ${after.name.toLowerCase()}` : s.day ? "The car drives away when the day's hours are done" : "The car drives away when you mark the project done" };
}

// ───────────────────────── what has played ─────────────────────────

/**
 * The last step that played, per project, on this device: a step plays once, and one that came while the app was closed
 * plays the next time its picture shows. Nothing of it is in the plan.
 */
const KEY = "shed.animationSeen";
/** Projects long gone make room for others. */
const KEPT = 60;
const { subscribe, changed } = createListeners();
/** What is kept, as it is kept: another text once something of it changed. */
export function stepsSeen(): string {
  try {
    return kept.get(KEY) ?? "{}";
  } catch {
    return "{}";
  }
}
function readSeen(): Record<string, number> {
  try {
    const x = JSON.parse(stepsSeen());
    return x && typeof x === "object" && !Array.isArray(x) ? x : {};
  } catch {
    return {};
  }
}
/** -1: none yet. */
export const stepSeen = (project: string): number => {
  const n = readSeen()[project];
  return typeof n === "number" ? n : -1;
};
export function setStepSeen(project: string, step: number) {
  if (stepSeen(project) === step) return;
  // a day's is of no use a week later, and mustn't push out a project's
  const old = project.startsWith(DAY) ? dayKey(addDays(project.slice(DAY.length), -7)) : "";
  const others = Object.entries(readSeen()).filter(([id]) => id !== project && !(id.startsWith(DAY) && id < old));
  try {
    kept.set(KEY, JSON.stringify(Object.fromEntries([...others.slice(1 - KEPT), [project, step]])));
  } catch {
    // no storage: it plays again next time
  }
  changed();
}
/** The project went back (hours taken off, tasks added): the steps it lost play again when they come. */
export const stepBack = (project: string, step: number) => void (stepSeen(project) > step && setStepSeen(project, step));
export function onStepSeen(l: () => void): () => void {
  const stop = subscribe(l);
  const stopOutside = onChangedOutside((k) => (k === null || k === KEY) && l());
  return () => {
    stop();
    stopOutside();
  };
}
