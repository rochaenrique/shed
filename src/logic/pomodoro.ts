import { readRun, type PomodoroRun, type RunBlock, type Way } from "@/core/pomodoro";
import { createListeners, kept, onChangedOutside } from "./device";

/**
 * The pomodoro on this device (core/pomodoro.ts): one run for the whole app, kept as the other settings of this device
 * are, so a reload finds it where the clock says it is and other tabs show the same one. Never in the plan, never
 * synced. Its ticking clock and its notifications are the page's (lib/pomodoro.ts).
 */
const KEY = "shed.pomodoro";
const WAY_KEY = "shed.pomodoro.way";
const NOTIFY_KEY = "shed.pomodoro.notify";

const { subscribe, changed } = createListeners();
/** Something here changed, or what it shows did elsewhere (the browser allowed notifications). */
export const pomodoroChanged = changed;
const read = (key: string) => {
  try {
    return kept.get(key);
  } catch {
    return null;
  }
};
const write = (key: string, v: string | null) => {
  try {
    if (v === null) kept.remove(key);
    else kept.set(key, v);
  } catch {
    // no storage: kept until the page closes
  }
};
/** Changed here or in another tab. */
export const onPomodoro = (l: () => void) => {
  const stop = subscribe(l);
  const stopOutside = onChangedOutside((key) => {
    if (key !== null && !key.startsWith(KEY)) return;
    run = undefined;
    l();
  });
  return () => {
    stop();
    stopOutside();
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

/** Another pomodoro asked for while one still has time to settle: it starts once that one is (this page only). */
export interface PomodoroAsked {
  workId: string;
  name: string;
  block?: RunBlock;
}
let asked: PomodoroAsked | null = null;
/** The length typed for the block offered, before starting (`key`: which block). */
let draft: { key: string; minutes: number } | null = null;
export const pomodoroAsked = () => asked;
export const setPomodoroAsked = (a: PomodoroAsked | null) => void (asked !== a && ((asked = a), changed()));
export const draftKey = (workId: string, b: RunBlock | null) => `${workId}|${b ? `${b.date}|${b.start}` : ""}`;
export const pomodoroDraft = (key: string) => (draft?.key === key ? draft.minutes : undefined);
export const setPomodoroDraft = (key: string, minutes: number) => ((draft = { key, minutes }), changed());

/** With rests or all in one go: as chosen last. */
export const pomodoroWay = (): Way => (read(WAY_KEY) === "whole" ? "whole" : "split");
export const setPomodoroWay = (w: Way) => (write(WAY_KEY, w === "whole" ? w : null), changed());

/** Notifications switched on (the usual): whether they show is also the browser's word (lib/pomodoro.ts). */
export const pomodoroNotifyWanted = () => read(NOTIFY_KEY) !== "off";
export const wantPomodoroNotify = (on: boolean) => (write(NOTIFY_KEY, on ? null : "off"), changed());

/** What is kept was changed under it, or is another device's: read again. */
export const readPomodoroAgain = () => void (run = undefined);
/** For tests: forget what this page holds (storage is read again). */
export const resetPomodoroForTest = () => void ((run = undefined), (asked = null), (draft = null));
