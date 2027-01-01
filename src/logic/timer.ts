import { todayISO, type ISODate } from "@/core/dates";
import { isListDay } from "@/core/day-kind";
import { toClock } from "@/core/events";
import { checkinKey, entry, UNSURE, viewLog, type LogEntry } from "@/core/log";
import { focusedMinutes, openBlocks, pauseRun, runState, skipPeriod, stopRun, type PomodoroRun, type TimerShare } from "@/core/pomodoro";
import { fmtLogged, fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { addShare, asksNow, bothOn, dropShare, isOver, newTimer, onNow, setBoth, setShare, setStyle, setTotal, sharesOf, sincePress, setCountsBefore, countsBefore, beforeIt, stillOn, stopAfter, switchTo, tickedOn, timeOf, toggleOn, totalOf, workedMs, type TimerStyle } from "@/core/timer";
import { checkinBlock } from "./blocks";
import { uid } from "./ids";
import { giveRow, listSort, listView, tickRow, workedHours, type DayTask, type OnTimer } from "./list-day";
import { toggleDone } from "./log-edits";
import { pomodoroRun, pomodoroWay, setPomodoroRun, setPomodoroWay } from "./pomodoro";
import { inPlan } from "./pomodoro-commands";
import { selectTask } from "./selection";
import type { RecordLog, Update } from "./session";
import type { CheckingIn } from "./today-checkins";
import { occurrenceOn } from "./today-rows";
import { pomodoroRhythm } from "./rhythm";
import { pomodoroCounts, timerOnTimeline } from "./switches";
import { FIXES, fixesNow, keepFix, moreOf, openFix, readFix, undoFix } from "./timer-fix";

/**
 * The timer's commands (docs/list-days-plan.md §4; core/timer.ts): start, switch, several at once, finish, stop, and what is
 * logged. One run for the whole app, the pomodoro's (logic/pomodoro.ts), so a reload finds it and other tabs show it.
 * Nothing is logged before you say so at Stop.
 */

const minuteOf = (t: number) => {
  const d = new Date(t);
  return d.getHours() * 60 + d.getMinutes();
};

/** The run when it is a timer's. */
export const timerRun = (): PomodoroRun | null => {
  const r = pomodoroRun();
  return r?.timer ? r : null;
};
/** What it logged is still in the log (Undo takes it out, and Stop's question is there again). */
export const isLogged = (run: PomodoroRun, log: LogEntry[]) => !!run.logged && [...viewLog(log).checkins.values()].some((c) => c.block === `s:${run.id}` || run.logged!.ids?.includes(c.id));
/** Going, stopped with its time still to log, or nothing. */
export function timerState(run: PomodoroRun | null, log: LogEntry[], now: number): "going" | "stopped" | null {
  if (!run?.timer) return null;
  if (!isOver(run, now)) return "going";
  return isLogged(run, log) || (run.logged && !run.logged.minutes) || workedMinutes(run, now) < 1 ? null : "stopped";
}
export const workedMinutes = (run: PomodoroRun, now: number) => focusedMinutes({ focused: workedMs(run, now) });
/** Hours the timer has that the log doesn't yet, that day: per task, and in all. */
export function pending(run: PomodoroRun | null, log: LogEntry[], date: ISODate, now: number): { hours: number; of: Map<string, number> } | null {
  if (!run || run.date !== date || !timerState(run, log, now)) return null;
  return { hours: workedMs(run, now) / 3_600_000, of: new Map([...timeOf(run, now)].map(([id, x]) => [id, x.ms / 3_600_000])) };
}

/** The same, as the day's list takes it (list-day.ts `listView`). */
export function onTimer(run: PomodoroRun | null, log: LogEntry[], date: ISODate, now: number): OnTimer | null {
  const p = pending(run, log, date, now);
  return p && { ...p, parts: (run!.timer!.parts ?? []).filter((id) => !onNow(run!).includes(id)) };
}

/** A day the timer is for: a List day, or any day with the switch on (an experiment). */
export const timerAllowed = (inputs: PlanInput, date: ISODate) => isListDay(inputs, date) || timerOnTimeline.on();

export interface TimerCtx {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  record: RecordLog;
  update: Update;
  resolve: () => void;
  name: (workId: string) => string;
  /** the task the command is on: the one named with it, else the selection */
  target: string | null;
  /** brings the timer into sight */
  show: () => void;
  /** opens the list to pick another task for Stop's question */
  another?: () => void;
  say?: (text: string) => void;
}

/** The day's tasks as they show, which the numbers 1 to 9 count: the list, or on a Timeline day the blocks from now on, a task once. */
export function timerRows(c: Pick<TimerCtx, "inputs" | "sched" | "log">, date: ISODate, minute: number): { workId: string; name: string }[] {
  if (isListDay(c.inputs, date)) return listRows(c, date, minute);
  const ids = openBlocks(c.sched, viewLog(c.log), date).filter((b) => b.block.end > minute).map((b) => b.workId);
  return [...new Set(ids)].map((workId) => ({ workId, name: c.sched!.buckets.find((b) => b.id === workId)?.name ?? "a task" }));
}
const listRows = (c: Pick<TimerCtx, "inputs" | "sched" | "log">, date: ISODate, minute: number): DayTask[] => listView(c.inputs, c.sched, c.log, date, minute, listSort(), onTimer(timerRun(), c.log, date, Date.now()))?.rows ?? [];

const set = (r: PomodoroRun | null) => setPomodoroRun(r);

/** A pomodoro that counted the time on the timer would still have some of its first focus to do. */
const leavesFocus = (run: PomodoroRun, now: number) => beforeIt(run, now) < pomodoroRhythm().focus * 60_000;
/** The timer gets focus and rests from now on. The time on it already counts for the first focus where that is so set, and leaves some of the focus to do. */
function withPomodoro(run: PomodoroRun, now: number): PomodoroRun {
  return setStyle(run, now, "focus", pomodoroRhythm(), pomodoroCounts.on() && leavesFocus(run, now));
}

/** Time starts going to these tasks, or goes there from now on when the timer is on already. False: it can't here. */
export function startOn(c: Omit<TimerCtx, "target">, ids: string[], style?: TimerStyle): boolean {
  const now = Date.now();
  const today = todayISO();
  const names = Object.fromEntries(ids.map((id) => [id, c.name(id)]));
  // what is on is the task the commands act on (D finishes it)
  if (ids[0]) selectTask(ids[0]);
  const was = pomodoroRun();
  if (was && !was.timer && (runState(was, now).phase !== "over" || (!was.logged && focusedMinutes(runState(was, now)) >= 1 && inPlan(c.inputs, c.sched, was.workId)))) {
    c.say?.(`The pomodoro on “${was.name}” has time to settle first.`);
    c.show();
    return false;
  }
  const state = timerState(was, c.log, now);
  if (state === "going") {
    let next = switchTo(was!, now, ids, names);
    if (style) next = style === "focus" ? withPomodoro(next, now) : setStyle(next, now, style);
    set(next);
    return true;
  }
  if (state === "stopped") {
    c.say?.("Say first where the time of the last stretch went.");
    c.show();
    return false;
  }
  // (a pomodoro can go anywhere: with no block to do it is the timer's)
  if (style !== "focus" && !timerAllowed(c.inputs, today)) {
    c.say?.("The timer is for List days. On a Timeline day there's Pomodoro, or switch on “Timer on Timeline days”.");
    return false;
  }
  set(newTimer({ id: uid(), ids, names, style: style ?? "open", rhythm: pomodoroRhythm(), date: today, minute: minuteOf(now), now }));
  return true;
}

/** A task was finished or its part ticked: the timer goes on with what's next. Called for every tick, from any view. */
export function timerSaw(c: Pick<TimerCtx, "inputs" | "sched" | "log" | "name">, done: string[]) {
  const now = Date.now();
  let run = timerRun();
  if (!run || !done.length || isOver(run, now)) return;
  const rows = timerRows(c, run.date, minuteOf(now)).filter((t) => !done.includes(t.workId) && !onNow(run!).includes(t.workId));
  for (const id of done) run = tickedOn(run, now, id, c.name(id), rows[0] ? { id: rows[0].workId, name: rows[0].name } : null);
  set(run);
}

/**
 * A tick on a List day's row. While the timer has its time, that is what's logged, at Stop: the tick only says its part
 * of the day is done (or, its last part or `whole`, the task), and the timer goes on with the next. Else its planned time is logged.
 */
export function tick(p: CheckingIn, t: DayTask, name: (id: string) => string, whole = false) {
  const id = occurrenceOn(p.sched, t.workId, p.date);
  const run = timerRun();
  const now = Date.now();
  if (!run || run.date !== p.date || timerState(run, p.log, now) !== "going") return tickRow(p, t, whole);
  // (finished: the session tells the timer, as of a tick anywhere)
  if (whole || t.last) return p.record(viewLog(p.log).done.has(id) ? [] : toggleDone(p.log, id, p.date));
  timerSaw({ ...p, name }, [id]);
  const next = timerRun()!;
  set({ ...next, timer: { ...next.timer!, parts: [...new Set([...(next.timer!.parts ?? []), id])] } });
  // the day has no more for it than what it got; other work takes the rest
  giveRow(p, id, timeOf(next, now).get(id)?.ms ? timeOf(next, now).get(id)!.ms / 3_600_000 : 0);
}

/**
 * On a Timeline day a task's time checks in its open block that it overlaps the most; with none there, it's time logged
 * when it was. One checked in meanwhile (a tick on its block) has its time already: null.
 */
function atTheClock(c: Pick<TimerCtx, "inputs" | "sched" | "log">, run: PomodoroRun, x: TimerShare, at: number): LogEntry[] | null {
  const v = viewLog(c.log);
  if ([...v.checkins.values()].some((e) => e.workId === x.id && e.date === run.date && e.at > run.startedAt && e.hours > 0)) return null;
  const from = minuteOf(at);
  const overlap = (b: { start: number; end: number }) => Math.min(b.end, from + x.minutes) - Math.max(b.start, from);
  const block = openBlocks(c.sched, v, run.date).filter((b) => b.workId === x.id && overlap(b.block) > 0).sort((a, b) => overlap(b.block) - overlap(a.block))[0]?.block;
  const made: LogEntry[] = [];
  if (block) checkinBlock({ inputs: c.inputs, record: (e) => made.push(...e), update: () => {}, resolve: () => {} }, x.id, block, x.minutes / 60, v.done.has(x.id) || x.minutes >= block.end - block.start ? "done" : "partial");
  else {
    // a minute of its own: another check-in of the task there would be replaced
    let start = from;
    while (start < 24 * 60 - 1 && v.checkins.has(checkinKey(x.id, run.date, toClock(start)))) start++;
    made.push(entry({ kind: "checkin", workId: x.id, date: run.date, hours: x.minutes / 60, block: toClock(start), outcome: v.done.has(x.id) ? "done" : "partial" }));
  }
  // what another task on at the same time counts already
  let also = x.also / 60;
  return made.map((e) => {
    if (e.kind !== "checkin" || also <= 1e-9) return e;
    const part = Math.min(also, e.hours);
    also -= part;
    return part > 0 ? { ...e, also: part } : e;
  });
}

/** Stop's time logged: the entries go together, so one Undo takes them back. */
export function logTimer(c: Pick<TimerCtx, "inputs" | "sched" | "log" | "record" | "update" | "resolve" | "say">, run: PomodoroRun, now = Date.now()): LogEntry[] {
  const shares = sharesOf(run, now).filter((x) => x.minutes > 0);
  if (!shares.length) return [];
  const v = viewLog(c.log);
  const times = timeOf(run, now);
  const clock = !isListDay(c.inputs, run.date);
  const already: string[] = [];
  const made = shares.flatMap((x) => {
    if (clock && x.id !== UNSURE) {
      const at = atTheClock(c, run, x, times.get(x.id)?.at ?? run.startedAt);
      if (!at) already.push(run.timer!.names[x.id] ?? "a task");
      return at ?? [];
    }
    return entry({
      kind: "checkin",
      workId: x.id,
      date: run.date,
      hours: x.minutes / 60,
      block: `s:${run.id}`,
      outcome: v.done.has(x.id) ? "done" : "partial",
      free: true,
      from: toClock(minuteOf(times.get(x.id)?.at ?? run.startedAt)),
      ...(x.also > 0 && { also: x.also / 60 }),
    });
  });
  if (already.length) c.say?.(`${already.join(" and ")}: checked in already, so the timer's time isn't logged again.`);
  // (with nothing to log it's settled, as when it isn't logged)
  set({ ...stopRun(run, now), logged: { date: run.date, block: `s:${run.id}`, minutes: made.length ? totalOf(shares) : 0, ...(clock && { ids: made.map((e) => e.id) }) } });
  if (!made.length) return [];
  c.record(made);
  if (run.date === todayISO()) {
    if (c.inputs.replanFrom !== run.date) c.update((d) => void (d.replanFrom = run.date));
    c.resolve();
  }
  return made;
}

/** The timer's commands (commands.ts, `timer-*`), the same from its buttons, the palette and keys. */
export function runTimer(id: string, c: TimerCtx) {
  const now = Date.now();
  const run = timerRun();
  const state = timerState(run, c.log, now);
  const minute = minuteOf(now);
  const rows = () => timerRows(c, run && state === "going" ? run.date : todayISO(), minute);
  const nth = /^timer-(add-)?([1-9])$/.exec(id);
  if (nth) {
    if (state !== "going") return c.say?.("The timer isn't on: Start (S) first.");
    const t = rows()[Number(nth[2]) - 1];
    if (!t) return c.say?.(`The list has no task ${nth[2]}.`);
    return set(nth[1] ? toggleOn(run!, now, t.workId, t.name) : switchTo(run!, now, [t.workId], { [t.workId]: t.name }));
  }
  if (id === "timer-toggle" && state === "going") return runTimer("timer-stop", c);
  if (id === "timer-toggle" && state === "stopped") return c.show();
  if (id === "timer-toggle" || id === "timer-start") {
    const open = (x: string | null) => !!x && inPlan(c.inputs, c.sched, x) && !viewLog(c.log).done.has(x) && !c.inputs.work.some((w) => w.parent === x);
    const first = rows()[0];
    const on = open(c.target) ? c.target! : (first?.workId ?? null);
    return void startOn(c, on ? [on] : []);
  }
  // it began so long ago: one that is on, else it is started first, as Start does
  const ago = /^timer-ago-(\d+)$/.exec(id);
  if (ago) {
    if (state !== "going") runTimer("timer-start", c);
    const on = timerRun();
    if (!on || timerState(on, c.log, now) !== "going") return;
    const f = readFix(on, c.log, "began", [`${ago[1]}m`], now);
    if (typeof f === "string") return c.say?.(f);
    keepFix(f, { inputs: c.inputs, log: c.log, now });
    return c.say?.(f.says);
  }
  if (id === "timer-unsure") return void startOn(c, []);
  if (id === "timer-timeline-on" || id === "timer-timeline-off") return timerOnTimeline.set(id === "timer-timeline-on");
  if (id === "timer-open" || id === "timer-focus") {
    const style = id === "timer-focus" ? "focus" : "open";
    setPomodoroWay(style === "focus" ? "split" : pomodoroWay());
    if (state === "going") set(style === "focus" ? withPomodoro(run!, now) : setStyle(run!, now, style));
    else startOn(c, c.target && inPlan(c.inputs, c.sched, c.target) ? [c.target] : (rows()[0] ? [rows()[0].workId] : []), style);
    return;
  }
  // (one that left nothing on the timer can be taken back too)
  if (id === "timer-fix-undo" && undoFix(c)) return c.say?.("The timer is as it was before it was set right.");
  if (!run || !state) return c.say?.("The timer isn't on. Start (S) turns it on.");
  if (state === "stopped") {
    if (id === "timer-log") return void logTimer(c, run, now);
    if (id === "timer-discard") return set({ ...run, logged: { date: run.date, block: `s:${run.id}`, minutes: 0 } });
    c.show();
    if (id === "timer-another") c.another?.();
    return;
  }
  if (id === "timer-another") return c.say?.("Stop the timer first (S): then you say which tasks the time went to.");
  if (id === "timer-counts-on" || id === "timer-counts-off") return set(setCountsBefore(run, now, id === "timer-counts-on"));
  if (id === "timer-pause") return set(pauseRun(run, now));
  // set right while it runs (timer-fix.ts)
  const by = /^timer-(more|less)-(\d+)$/.exec(id);
  if (by) {
    const f = moreOf(run, c.log, (by[1] === "more" ? 1 : -1) * Number(by[2]), now);
    if (typeof f === "string") return c.say?.(f);
    keepFix(f, { inputs: c.inputs, log: c.log, now });
    return c.say?.(`${f.says}${f.pomodoro ? ` ${f.pomodoro}` : ""}`);
  }
  if (id === "timer-fix-undo") return c.say?.("Nothing to take back: something else was done since.");
  if (id === "timer-fix" || id.startsWith("timer-fix-")) {
    const kind = FIXES.find((f) => id === `timer-fix-${f.id}`)?.id ?? "began";
    if (!fixesNow(run, now).some((f) => f.id === kind)) return c.say?.("The timer isn't paused.");
    openFix(kind);
    return c.show();
  }
  if (id === "timer-skip") return set(skipPeriod(run, now));
  if (id === "timer-add") {
    if (!c.target) return c.say?.("Select the task to add first.");
    return set(toggleOn(run, now, c.target, c.name(c.target)));
  }
  if (id === "timer-share" || id === "timer-both") return onNow(run).length > 1 ? set(setBoth(run, id === "timer-both")) : c.say?.("Only one task is on.");
  if (id === "timer-still") return set(stillOn(run, now));
  if (id === "timer-stop" || id === "timer-log" || id === "timer-discard") {
    const over = stopRun(run, now);
    openFix(null);
    if (id === "timer-discard") return set({ ...over, logged: { date: run.date, block: `s:${run.id}`, minutes: 0 } });
    // under a minute is nothing to ask about
    set(workedMinutes(over, now) < 1 ? null : over);
    if (workedMinutes(over, now) >= 1) c.show();
  }
}
/** "Still working?": no, stopped this long after the last press. */
export function stoppedAfter(run: PomodoroRun, minutes: number) {
  const over = stopAfter(run, minutes, Date.now());
  set(workedMinutes(over, Date.now()) < 1 ? null : over);
}

// ---- what the panel shows

export interface TimerView {
  state: "going" | "stopped";
  /** the tasks on now, each with its time so far (ms), in the order they were put on; none: not sure */
  on: { id: string; name: string; ms: number }[];
  /** time so far with no task */
  unsure: number;
  both: boolean;
  paused: boolean;
  resting: boolean;
  style: TimerStyle;
  /** worked in the stretch (ms) */
  worked: number;
  /** left in this focus or rest (ms), in the focus style */
  left: number;
  /** time on it before the pomodoro (ms): whether its first focus counts it, or would if it began now; null: none */
  before: { counts: boolean; ms: number } | null;
  /** minutes without a press, when it asks whether you still work */
  asks: number | null;
}
export function timerView(run: PomodoroRun | null, log: LogEntry[], now: number): TimerView | null {
  const state = timerState(run, log, now);
  if (!run || !state) return null;
  const s = runState(run, now);
  const t = timeOf(run, now);
  return {
    state,
    on: onNow(run).map((id) => ({ id, name: run.timer!.names[id] ?? "a task", ms: t.get(id)?.ms ?? 0 })),
    unsure: t.get(UNSURE)?.ms ?? 0,
    both: bothOn(run),
    paused: s.paused,
    resting: s.phase === "rest",
    style: run.timer!.style,
    worked: s.focused,
    left: s.left,
    before: state !== "going" ? null : s.phase !== "over" && run.timer!.style === "focus" ? countsBefore(run, now) : beforeIt(run, now) >= 60_000 && leavesFocus(run, now) ? { counts: pomodoroCounts.on(), ms: beforeIt(run, now) } : null,
    asks: asksNow(run, now) ? sincePress(run, now) : null,
  };
}
/** "Fix login bugs 25m, 1h10 in all" for the strip and the tray. */
export function timerText(v: TimerView): string {
  const min = (ms: number) => fmtMin(Math.floor(ms / 60_000));
  if (v.state === "stopped") return `${min(v.worked)} to log`;
  const what = v.on.length ? v.on.map((x) => x.name).join(" and ") : "Not sure yet";
  return `${v.paused ? "Paused: " : v.resting ? "Rest: " : ""}${what} · ${min(v.worked)}`;
}

/** Stop's lines, to change before they are logged. */
export function stopSheet(run: PomodoroRun, inputs: PlanInput, sched: Schedule | null, log: LogEntry[], now = Date.now()) {
  const shares = sharesOf(run, now);
  const total = totalOf(shares);
  const gone = (id: string) => id !== UNSURE && !inPlan(inputs, sched, id);
  return {
    total,
    lines: shares.map((x) => ({ ...x, name: x.id === UNSURE ? "Not sure" : (run.timer!.names[x.id] ?? "a task"), gone: gone(x.id), most: total + x.also })),
    unsure: shares.some((x) => x.id === UNSURE),
    /** tasks two of which got the same time: the day counts it once */
    twice: shares.reduce((s, x) => s + x.also, 0),
    /** after it, the day has this much */
    day: `${fmtLogged(workedHours(log, run.date) + total / 60)} worked that day`,
  };
}
const change = (run: PomodoroRun, f: (s: TimerShare[]) => TimerShare[]) => set({ ...run, timer: { ...run.timer!, shares: f(sharesOf(run, Date.now())) } });
export const giveShare = (run: PomodoroRun, id: string, minutes: number) => change(run, (s) => setShare(s, id, minutes));
export const giveTotal = (run: PomodoroRun, minutes: number) => change(run, (s) => setTotal(s, minutes));
export const takeShareOff = (run: PomodoroRun, id: string) => change(run, (s) => dropShare(s, id));
export function addToSheet(run: PomodoroRun, id: string, name: string) {
  const shares = addShare(sharesOf(run, Date.now()), id);
  set({ ...run, timer: { ...run.timer!, shares, names: { ...run.timer!.names, ...(id !== UNSURE && { [id]: name }) } } });
}
export { UNSURE };
