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
import { AWAY_AT } from "./car-steps";
import { dayDone } from "./day-goal";
import { createListeners, kept, onChangedOutside } from "./device";
import { animationNamed, dayAnimation, endOf, knownAnimation, stepAt, type AnimationId, type DayChoice } from "./drawings";
import { isListDay, listView } from "./list-day";
import { movesOnLog } from "./switches";
import { onTimer, pending, timerState } from "./timer";

/**
 * A project's progress as a picture that moves (DESIGN.md §8.11): how far the project is, which project's picture a view
 * shows, and what is written beside it. The day has one too, of its own hours. Which pictures there are is drawings.ts. They are drawn in lib/garage and lib/drawings, which know nothing of the plan.
 */

/** The project's picture; null: none. */
export function setAnimation(b: Work, to: AnimationId | null) {
  if (to) b.animation = to;
  else delete b.animation;
}
/** The one it has, when this app knows it: a plan from a newer app may name another. */
export const animationOf = (w: Work): AnimationId | null => knownAnimation(w.animation);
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
  /** the project's id; a day's is its `dayKey` */
  project: string;
  name: string;
  /** which picture it has */
  animation: AnimationId;
  /** the project's: its car is painted in it (car-look.ts) */
  color: string;
  /** it is a day's picture, not a project's */
  day?: ISODate;
  /** the step of its picture (drawings.ts) */
  step: number;
  /** the timer runs on it, and isn't at a rest */
  working: boolean;
  /** there is time on the timer that moves it on once it is logged */
  waits: boolean;
}
export interface Now {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  run: PomodoroRun | null;
  today: ISODate;
  minute: number;
  now: number;
  /** the pictures move on what is logged (switches.ts `movesOnLog`), not with the timer */
  onLog: boolean;
  /** what is kept of the day's goal (day-goal.ts) */
  goal: string;
  /** the day's picture (drawings.ts) */
  days: DayChoice;
}

/** The hours the timer has that aren't logged yet: with a picture that moves on logs they don't count. */
const NONE: ReadonlyMap<string, number> = new Map();
const total = (of: ReadonlyMap<string, number>) => [...of.values()].reduce((s, h) => s + h, 0);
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
/** A day's picture goes by this where a project's goes by its id. */
export const dayKey = (date: ISODate) => DAY + date;

/**
 * A day's picture: the hours worked of the hours it has, whatever they went to (user, 27 Dec 2026). A List day has one
 * number, and is over with it or when nothing is left on its list. A Timeline day has what it set out to do
 * (day-goal.ts), and only today has a picture. Null: a day with nothing to do.
 */
export function shownDay(n: Now, date: ISODate): Shown | null {
  const r = running(n);
  const mine = n.run?.date === date;
  const unlogged = mine ? total(r.timed) : 0;
  const { onLog } = n;
  const day = isListDay(n.inputs, date) ? listDone(n, date, !onLog) : date === n.today ? dayDone(n.inputs, n.sched, n.log, date, n.minute, n.goal, onLog ? 0 : unlogged) : null;
  if (!day) return null;
  const { done } = day;
  const percent = done ? 100 : Math.floor((100 * day.got) / day.of + 1e-6);
  const animation = dayAnimation(date, n.days);
  return { project: dayKey(date), animation, name: date === n.today ? "Today" : formatShort(date), color: dayColour(date), day: date, percent, done, ready: false, step: stepAt(animation, percent, done), working: !done && mine && r.working, waits: onLog && unlogged >= 1 / 60 };
}
function listDone(n: Now, date: ISODate, timer: boolean): { got: number; of: number; done: boolean } | null {
  const v = listView(n.inputs, n.sched, n.log, date, date === n.today ? n.minute : null, "best", timer ? onTimer(n.run, n.log, date, n.now) : null);
  // (as the day's own line has it: a hundredth of an hour is only rounding)
  return v && v.of > 0 ? { got: v.worked, of: v.of, done: v.allDone || v.worked >= v.of - 0.01 } : null;
}

/** One project's picture, or a day's, wherever it is asked for by name (its panel, the large view). */
export function shownOf(n: Now, project: string): Shown | null {
  if (project.startsWith(DAY)) return shownDay(n, project.slice(DAY.length));
  const w = n.inputs.work.find((x) => x.id === project);
  const animation = w && canAnimate(n.inputs.work, w) ? animationOf(w) : null;
  if (!w || !animation) return null;
  const r = running(n);
  const { onLog } = n;
  const p = progressOf(n.inputs, n.log, project, onLog ? NONE : r.timed);
  const of = projectsOf(n.inputs);
  const waits = onLog && !p.done && [...r.timed].some(([id, h]) => h >= 1 / 60 && of(id)?.id === project);
  return { ...p, waits, project, animation, name: w.name, color: w.color, step: stepAt(animation, p.percent ?? 0, p.done), working: r.working && !p.done && r.on.some((id) => of(id)?.id === project) };
}

/** A project that was finished shows its end this many days, if it hasn't played yet. */
const LEAVES_FOR = 7;
/** The project whose picture shows instead of the day's (user, 27 Dec 2026: "almost always the day's"). On this device; null: the day's. */
const PICKED_KEY = "shed.progressShows";
const picks = createListeners();
export function pickedProject(): string | null {
  try {
    return kept.get(PICKED_KEY);
  } catch {
    return null;
  }
}
export function pickProject(id: string | null) {
  try {
    if (id) kept.set(PICKED_KEY, id);
    else kept.remove(PICKED_KEY);
  } catch {
    // no storage: it stays the day's
  }
  picks.changed();
}
export function onPickedProject(l: () => void): () => void {
  const stop = picks.subscribe(l);
  const stopOutside = onChangedOutside((k) => (k === null || k === PICKED_KEY) && l());
  return () => {
    stop();
    stopOutside();
  };
}
/** The picked project, while it has a picture to show: one that is finished leaves its place to the day once its ending has played. */
export function pickedNow({ inputs, log, today, onLog }: Pick<Now, "inputs" | "log" | "today" | "onLog">): string | null {
  const id = pickedProject();
  const w = id ? inputs.work.find((x) => x.id === id) : undefined;
  const animation = w && canAnimate(inputs.work, w) ? animationOf(w) : null;
  if (!w || !animation) return null;
  const over = viewLog(log).done.get(w.id);
  const leaves = over !== undefined && over >= addDays(today, -LEAVES_FOR) && (onLog ? playsFrom(w.id) !== null : stepSeen(w.id) < endOf(animation));
  return over === undefined || leaves ? w.id : null;
}
/** Whose picture a view shows: the day's, unless a project was picked. Null: the day has nothing to do. */
export const pictureNow = (n: Now): string | null => pickedNow(n) ?? (shownDay(n, n.today) ? dayKey(n.today) : null);

// ───────────────────────── what is written beside it ─────────────────────────

/** "42% · Panels and wheels", and what it waits for. */
export function animationText(s: Shown): { at: string; next: string } {
  const { steps, ends } = animationNamed(s.animation);
  const end = ends[0].toLowerCase() + ends.slice(1);
  if (s.done) return { at: "Done", next: s.day ? `The day's hours are done: ${end}.` : `Finished: ${end}.` };
  if (s.percent === null) return { at: steps[0].name, next: "None of its tasks has a length yet, so there is nothing to count." };
  const at = `${s.percent}% · ${steps[s.step].name}`;
  if (s.waits && !s.ready) return { at, next: "Moves on when you log the timer's time" };
  if (s.ready) return { at, next: `Everything in it is done. Mark the project done and ${end}.` };
  const after = steps[s.step + 1];
  return { at, next: after ? `Next at ${after.at}%: ${after.name[0].toLowerCase()}${after.name.slice(1)}` : s.day ? `${ends} when the day's hours are done` : `${ends} when you mark the project done` };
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

// ───────────────────────── what a log plays ─────────────────────────

/**
 * With the picture moving on logs (switches.ts `movesOnLog`): from where each project's or day's story has yet to play,
 * in percent, on this device. It stands at its hours when there is nothing here, and what was logged with no picture in
 * sight plays when one shows.
 */
const PLAYS_KEY = "shed.progressPlays";
const plays = createListeners();
export function playsKept(): string {
  try {
    return kept.get(PLAYS_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}
function readPlays(): Record<string, number> {
  try {
    const x = JSON.parse(playsKept());
    return x && typeof x === "object" && !Array.isArray(x) ? x : {};
  } catch {
    return {};
  }
}
export function playsFrom(project: string): number | null {
  const n = readPlays()[project];
  return typeof n === "number" ? n : null;
}
/** All there is to play, and from where. */
export const toPlay = () => Object.keys(readPlays()).flatMap((id): [string, number][] => {
  const from = playsFrom(id);
  return from === null ? [] : [[id, from]];
});
/** `from` null: it has played. */
export function setPlaysFrom(project: string, from: number | null) {
  if (playsFrom(project) === from) return;
  const others = Object.entries(readPlays()).filter(([id]) => id !== project).slice(1 - KEPT);
  const now = from === null ? others : [...others, [project, from] as const];
  try {
    if (now.length) kept.set(PLAYS_KEY, JSON.stringify(Object.fromEntries(now)));
    else kept.remove(PLAYS_KEY);
  } catch {
    // no storage: it stands where the hours are
  }
  plays.changed();
}
export function onPlays(l: () => void): () => void {
  const stop = plays.subscribe(l);
  const stopOutside = onChangedOutside((k) => (k === null || k === PLAYS_KEY) && l());
  return () => {
    stop();
    stopOutside();
  };
}
/** How far its story is, driving away being past all the hours. */
export const reachOf = (s: Pick<Shown, "percent" | "done"> | null) => (!s ? 0 : s.done ? AWAY_AT : (s.percent ?? 0));
/** What moves the pictures; what was still to play the other way isn't played now. */
export function setMoves(onLog: boolean) {
  if (movesOnLog.on() === onLog) return;
  for (const id of Object.keys(readPlays())) setPlaysFrom(id, null);
  movesOnLog.set(onLog);
}
