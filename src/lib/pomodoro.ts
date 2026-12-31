import { useSyncExternalStore } from "react";
import { focusedMinutes, runState, type PomodoroRun, type RunState } from "@/core/pomodoro";
import { onPomodoro as subscribe, pomodoroAsked, pomodoroChanged, pomodoroDraft, pomodoroNotifyWanted, pomodoroRun, pomodoroWay, wantPomodoroNotify } from "@/logic/pomodoro";
import type { ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { CLASSIC, pomodoroRhythm } from "@/logic/rhythm";
import { pending, timerView, type TimerView } from "@/logic/timer";
import "./device";
import { askToNotify, notifyAccess } from "./notify";

/** The pomodoro (logic/pomodoro.ts) for React, its clock on screen, and its notifications. */
const SENT_KEY = "shed.pomodoro.sent";
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const usePomodoroRun = () => useSyncExternalStore(subscribe, pomodoroRun, () => null);
/** The lengths of focus and rest for the next one (logic/rhythm.ts). */
export const useRhythm = () => useSyncExternalStore(subscribe, pomodoroRhythm, () => CLASSIC);
export const usePomodoroAsked = () => useSyncExternalStore(subscribe, pomodoroAsked, () => null);
export const usePomodoroDraft = (key: string) =>
  useSyncExternalStore(
    subscribe,
    () => pomodoroDraft(key),
    () => undefined,
  );
export const usePomodoroWay = () => useSyncExternalStore(subscribe, pomodoroWay, () => "split" as const);

// ---- the clock: only what shows it renders with it

/** The state last read for a run, kept while it reads the same: every second for the clock, else when something changes. */
const byRun = { clock: new WeakMap<PomodoroRun, { key: string; state: RunState }>(), phase: new WeakMap<PomodoroRun, { key: string; state: RunState }>() };
function stateNow(r: PomodoroRun, how: keyof typeof byRun): RunState {
  const s = runState(r, Date.now());
  const key = `${s.phase}|${s.index}|${s.paused}|${how === "clock" ? Math.ceil(s.left / 1000) : focusedMinutes(s)}`;
  const was = byRun[how].get(r);
  if (was?.key === key) return was.state;
  byRun[how].set(r, { key, state: s });
  return s;
}
const eachSecond = (tick: () => void) => {
  let h: ReturnType<typeof setTimeout>;
  const go = () => {
    // on the second, so a slow timer doesn't drift past one
    h = setTimeout(() => (tick(), go()), 1000 - (Date.now() % 1000));
  };
  go();
  // back from a sleep or another tab: at once
  document.addEventListener("visibilitychange", tick);
  return () => {
    clearTimeout(h);
    document.removeEventListener("visibilitychange", tick);
  };
};
/** Where the run is: `clock` renders every second, `phase` only when a period, a pause or a minute of focus changes. */
export const useRunState = (r: PomodoroRun, how: keyof typeof byRun) => {
  const get = () => stateNow(r, how);
  return useSyncExternalStore(eachSecond, get, get);
};

/** The run and the time it was read at, for what depends on it without showing its clock: new when something is pressed, a period ends or a minute of focus is done. */
let pulse: { key: string; run: PomodoroRun | null; now: number } = { key: "", run: null, now: 0 };
function pulseNow() {
  const run = pomodoroRun();
  const now = Date.now();
  const s = run && runState(run, now);
  const key = s ? `${s.phase}|${s.paused}|${focusedMinutes(s)}` : "";
  if (pulse.run !== run || pulse.key !== key) pulse = { key, run, now };
  return pulse;
}
const NO_PULSE = pulse;
export const useRunPulse = () =>
  useSyncExternalStore(
    (l) => {
      const [a, b] = [subscribe(l), eachSecond(l)];
      return () => {
        a();
        b();
      };
    },
    pulseNow,
    () => NO_PULSE,
  );

/** The timer (logic/timer.ts) as it shows, and its hours not logged yet: `clock` renders every second, `minute` only when a minute goes by. */
const timers = { clock: new WeakMap<PomodoroRun, TimerNow>(), minute: new WeakMap<PomodoroRun, TimerNow>() };
interface TimerNow {
  key: string;
  log: LogEntry[];
  now: { view: TimerView; pending: NonNullable<ReturnType<typeof pending>>; /** its day, and when it was read */ date: ISODate; at: number } | null;
}
export function useTimer(log: LogEntry[], how: keyof typeof timers) {
  const get = () => {
    const r = pomodoroRun();
    if (!r?.timer) return null;
    const now = Date.now();
    const key = String(Math.floor((now - r.startedAt) / (how === "clock" ? 1000 : 60_000)));
    const was = timers[how].get(r);
    if (was?.key === key && was.log === log) return was.now;
    const view = timerView(r, log, now);
    const next: TimerNow = { key, log, now: view && { view, pending: pending(r, log, r.date, now)!, date: r.date, at: now } };
    timers[how].set(r, next);
    return next.now;
  };
  return useSyncExternalStore(
    (l) => {
      const [a, b] = [subscribe(l), eachSecond(l)];
      return () => {
        a();
        b();
      };
    },
    get,
    () => null,
  );
}

// ---- notifications

/** On unless switched off; in a browser, only once it lets the page notify. */
export const pomodoroNotifyOn = () => pomodoroNotifyWanted() && notifyAccess() === "yes";
export function setPomodoroNotify(on: boolean) {
  wantPomodoroNotify(on);
  if (on) void askToNotify().then(pomodoroChanged);
}
export const usePomodoroNotify = () => useSyncExternalStore(subscribe, pomodoroNotifyOn, () => false);
export const useNotifyBlocked = () => useSyncExternalStore(subscribe, () => notifyAccess() === "blocked", () => false);

/** Whether this page is the one to tell of this switch: the first to ask, of all the tabs. */
export async function claimSwitch(key: string): Promise<boolean> {
  const take = () => {
    if (read(SENT_KEY) === key) return false;
    try {
      localStorage.setItem(SENT_KEY, key);
    } catch {
      // no storage: every tab tells
    }
    return true;
  };
  return navigator.locks ? navigator.locks.request("shed-pomodoro", take) : take();
}
