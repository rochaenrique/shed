import { generatedWork } from "@/core/generate";
import { UNSURE, type LogEntry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import { focusedMinutes, runState } from "@/core/pomodoro";
import { fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { onNow, timeOf } from "@/core/timer";
import { toClock } from "@/core/events";
import type { TaskRow } from "@/core/task-rows";
import { setDevice } from "./device";
import { pomodoroRun, readPomodoroAgain } from "./pomodoro";
import { runPomodoro } from "./pomodoro-commands";
import { logTimer, pending, runTimer, startOn, timerRun, timerView, type TimerCtx } from "./timer";
import { timerFileText, type TimerKept } from "./timer-file";

/**
 * The timer for an assistant (the MCP server's `shed_timer` and `shed_timer_set`): the same commands as the app's buttons,
 * on the run its file has (timer-file.ts). Its time and now are the computer's, as in the app.
 */
export interface OnPlan {
  file: PlanFile;
  input: PlanInput;
  log: LogEntry[];
  sched: Schedule;
}
export const TIMER_ACTIONS = ["start", "add", "pause", "resume", "stop", "discard"] as const;
export type TimerAction = (typeof TIMER_ACTIONS)[number];

/** Runs with the timer's file as the device, and gives back what the file should say. */
function withKept<T>(was: TimerKept, run: () => T): { value: T; kept: string } {
  const now = new Map(Object.entries(was));
  setDevice({ get: (k) => now.get(k) ?? null, set: (k, v) => void now.set(k, v), remove: (k) => void now.delete(k), desktop: () => true, narrow: () => false, send() {} });
  readPomodoroAgain();
  try {
    const value = run();
    return { value, kept: timerFileText((k) => now.get(k) ?? null) };
  } finally {
    setDevice(null);
    readPomodoroAgain();
  }
}

const nameOf = (p: Pick<OnPlan, "input" | "sched">, id: string) =>
  id === UNSURE ? "not sure what" : (p.sched.buckets.find((b) => b.id === id)?.name ?? [...p.input.work, ...generatedWork(p.input)].find((w) => w.id === id)?.name ?? "a task");
const min = (ms: number) => fmtMin(Math.floor(ms / 60_000));

/** What is on, in lines. */
function says(p: Pick<OnPlan, "input" | "sched">, log: LogEntry[], now: number): string {
  const run = pomodoroRun();
  if (!run) return "The timer isn't on.";
  if (!run.timer) {
    const s = runState(run, now);
    const m = focusedMinutes(s);
    if (run.logged || (s.phase === "over" && m < 1)) return "The timer isn't on.";
    if (s.phase === "over") return `A pomodoro on “${run.name}” is over: ${fmtMin(m)} of focus not logged yet (stop logs it, discard lets it go). [id ${run.workId}]`;
    return `A pomodoro on “${run.name}”${s.paused ? ", paused" : s.phase === "rest" ? ", resting" : ""}: ${fmtMin(m)} of focus so far, ${min(s.left)} left of this ${s.phase}. [id ${run.workId}]`;
  }
  const v = timerView(run, log, now);
  if (!v) return "The timer isn't on.";
  const each = [...timeOf(run, now)].filter(([id, x]) => x.ms >= 60_000 && (v.state === "stopped" || !onNow(run).includes(id))).map(([id, x]) => `${nameOf(p, id)} ${min(x.ms)}${id === UNSURE ? "" : ` [id ${id}]`}`);
  if (v.state === "stopped") return `The timer is stopped with ${min(v.worked)} not logged yet (stop logs it, discard lets it go): ${each.join(", ")}.`;
  const on = v.on.length ? v.on.map((x) => `“${x.name}” ${min(x.ms)} [id ${x.id}]`).join(" and ") : "no task said yet";
  return [
    `The timer is on${v.paused ? ", paused" : v.resting ? ", resting" : ""}: ${on}.`,
    `Began at ${toClock(run.start)}, ${min(v.worked)} worked in all${v.style === "focus" ? `; a pomodoro, ${min(v.left)} left of this ${v.resting ? "rest" : "focus"}` : ""}.`,
    ...(each.length ? [`Before that: ${each.join(", ")}.`] : []),
    ...(v.asks !== null ? [`Nothing was pressed for ${fmtMin(v.asks)}: ask whether they still work before logging it all.`] : []),
  ].join(" ");
}

/** What is on now, and since when. */
export const timerNow = (p: OnPlan, was: TimerKept): string => withKept(was, () => says(p, p.log, Date.now())).value;
/** Hours it has that the log doesn't yet, that day. */
export const timerHours = (p: Pick<OnPlan, "log">, was: TimerKept, date: string): number => withKept(was, () => pending(pomodoroRun(), p.log, date, Date.now())?.hours ?? 0).value;

/** A press of the timer's buttons. `kept`: what its file should say then; `file`: the plan with the time logged. */
export function timerDo(p: OnPlan, was: TimerKept, action: TimerAction, row: TaskRow | null, pomodoro = false): { text: string; file?: PlanFile; timer?: string } {
  const now = Date.now();
  const said: string[] = [];
  const made: LogEntry[] = [];
  const record = (e: LogEntry[]) => void made.push(...e);
  const base = { inputs: p.input, sched: p.sched, log: p.log, record, update: () => {}, resolve: () => {}, name: (id: string) => nameOf(p, id), show: () => {}, say: (t: string) => void said.push(t) };
  const c: TimerCtx = { ...base, target: row?.w.id ?? null };
  const { value: text, kept } = withKept(was, () => {
    const run = pomodoroRun();
    const timer = timerRun();
    const nothing = "Nothing was changed: the timer isn't on.";
    if (action === "start" || action === "add") {
      if (row?.done) return `Nothing was started: ${row.w.name} is done.`;
      if (row?.w.reminder) return `Nothing was started: ${row.w.name} is a reminder, with no time to log.`;
      if (action === "add") {
        if (!row) return "Say which task to add.";
        if (!timer || timerView(timer, p.log, now)?.state !== "going") return nothing;
        if (onNow(timer).includes(row.w.id)) return `“${row.w.name}” is on already.`;
        runTimer("timer-add", c);
      } else if (!startOn(c, row ? [row.w.id] : [], pomodoro ? "focus" : undefined)) return `Nothing was started. ${said.join(" ")}`;
      return says(p, p.log, now);
    }
    if (!run) return nothing;
    if (run.timer) {
      const v = timerView(run, p.log, now);
      if (!v) return nothing;
      if (action === "pause" || action === "resume") {
        if (v.state !== "going") return "Nothing was changed: the timer is stopped already.";
        if (v.paused === (action === "pause")) return `The timer is ${v.paused ? "paused already" : "going already"}.`;
        runTimer("timer-pause", c);
        return says(p, p.log, now);
      }
      if (action === "discard") {
        runTimer("timer-discard", c);
        return `The timer is off, and its ${min(v.worked)} are not logged.`;
      }
      if (v.state === "going") runTimer("timer-stop", c);
      const over = timerRun();
      // under a minute it's gone by itself
      if (!over) return "The timer is off. Under a minute: nothing to log.";
      logTimer(c, over, now);
    } else {
      const s = runState(run, now);
      if (run.logged) return nothing;
      if (action === "pause" || action === "resume") {
        if (s.phase === "over") return "Nothing was changed: the pomodoro is over.";
        if (s.paused === (action === "pause")) return `The pomodoro is ${s.paused ? "paused already" : "going already"}.`;
        runPomodoro("pomodoro-pause", { ...base, target: null, notify: () => {}, editLength: () => {} });
        return says(p, p.log, now);
      }
      const press = (id: string) => runPomodoro(id, { ...base, target: null, notify: () => {}, editLength: () => {} });
      if (s.phase !== "over") press("pomodoro-stop");
      if (!pomodoroRun()) return "The pomodoro is off. Under a minute: nothing to log.";
      press(action === "discard" ? "pomodoro-discard" : "pomodoro-partly");
      if (action === "discard") return `The pomodoro is off, and its ${fmtMin(focusedMinutes(s))} are not logged.`;
    }
    const logged = made.flatMap((e) => (e.kind === "checkin" ? [`${nameOf(p, e.workId)} ${fmtMin(Math.round(e.hours * 60))}`] : []));
    return [logged.length ? `Stopped, and logged: ${logged.join(", ")}.` : "Stopped; nothing was logged.", ...said].join(" ");
  });
  return { text, ...(kept !== timerFileText((k) => was[k] ?? null) && { timer: kept }), ...(made.length && { file: { ...p.file, log: [...p.file.log, ...made] } }) };
}
