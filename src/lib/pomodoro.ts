import { useSyncExternalStore } from "react";
import { focusedMinutes, readRun, runState, type PomodoroRun, type RunBlock, type RunState, type Way } from "@/core/pomodoro";
import { askToNotify, notifyAccess } from "./notify";

/**
 * The pomodoro on this device (core/pomodoro.ts): one run for the whole app, kept in localStorage as the other settings
 * of this device are, so a reload finds it where the clock says it is and other tabs show the same one. Never in the
 * plan, never synced.
 */
const KEY = "shed.pomodoro";
const WAY_KEY = "shed.pomodoro.way";
const NOTIFY_KEY = "shed.pomodoro.notify";
const SENT_KEY = "shed.pomodoro.sent";

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
    // no storage: kept until the page closes
  }
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && !e.key.startsWith(KEY)) return;
    run = undefined;
    l();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
};

// ---- the run

let run: PomodoroRun | null | undefined;
export const pomodoroRun = (): PomodoroRun | null => (run === undefined ? (run = readRun(read(KEY))) : run);
export function setPomodoroRun(next: PomodoroRun | null) {
  if (next === pomodoroRun()) return;
  run = next;
  write(KEY, next && JSON.stringify(next));
  changed();
}
export const usePomodoroRun = () => useSyncExternalStore(subscribe, pomodoroRun, () => null);

/** Another pomodoro asked for while one still has time to settle: it starts once that one is (this page only). */
export interface Asked {
  workId: string;
  name: string;
  block?: RunBlock;
}
let asked: Asked | null = null;
/** The length typed for the block offered, before starting (`key`: which block). */
let draft: { key: string; minutes: number } | null = null;
export const pomodoroAsked = () => asked;
export const setPomodoroAsked = (a: Asked | null) => void (asked !== a && ((asked = a), changed()));
export const usePomodoroAsked = () => useSyncExternalStore(subscribe, pomodoroAsked, () => null);
export const draftKey = (workId: string, b: RunBlock | null) => `${workId}|${b ? `${b.date}|${b.start}` : ""}`;
export const pomodoroDraft = (key: string) => (draft?.key === key ? draft.minutes : undefined);
export const setPomodoroDraft = (key: string, minutes: number) => ((draft = { key, minutes }), changed());
export const usePomodoroDraft = (key: string) =>
  useSyncExternalStore(
    subscribe,
    () => pomodoroDraft(key),
    () => undefined,
  );

/** With rests or all in one go: as chosen last. */
export const pomodoroWay = (): Way => (read(WAY_KEY) === "whole" ? "whole" : "split");
export const setPomodoroWay = (w: Way) => (write(WAY_KEY, w === "whole" ? w : null), changed());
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

// ---- notifications

/** On unless switched off; in a browser, only once it lets the page notify. */
export const pomodoroNotifyOn = () => read(NOTIFY_KEY) !== "off" && notifyAccess() === "yes";
export function setPomodoroNotify(on: boolean) {
  write(NOTIFY_KEY, on ? null : "off");
  changed();
  if (on) void askToNotify().then(changed);
}
export const usePomodoroNotify = () => useSyncExternalStore(subscribe, pomodoroNotifyOn, () => false);
export const useNotifyBlocked = () => useSyncExternalStore(subscribe, () => notifyAccess() === "blocked", () => false);

/** Whether this page is the one to tell of this switch: the first to ask, of all the tabs. */
export async function claimSwitch(key: string): Promise<boolean> {
  const take = () => {
    if (read(SENT_KEY) === key) return false;
    write(SENT_KEY, key);
    return true;
  };
  return navigator.locks ? navigator.locks.request("shed-pomodoro", take) : take();
}

/** For tests: forget what this page holds (storage is read again). */
export const resetPomodoroForTest = () => void ((run = undefined), (asked = null), (draft = null));
