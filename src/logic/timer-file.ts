import { kept } from "./device";

/**
 * The timer in a file (user, 31 Dec 2026): `timer.json`, beside the desktop app's plans. The run is this device's
 * (logic/pomodoro.ts), and an assistant's tools (assistant-timer.ts) run in another program, maybe with the app closed: so
 * the app writes what the timer is each time it changes, and takes what the file says when something else wrote it. Not in
 * the plan, so it isn't synced. With it go the settings that decide what starting one does.
 */
export const TIMER_FILE = "timer.json";
export const RUN_KEY = "shed.pomodoro";
const KEYS = [RUN_KEY, "shed.pomodoro.rhythm", "shed.pomodoroCounts", "shed.timerOnTimeline"];

export type TimerKept = Record<string, string>;

/** The file's text, from what this device keeps. */
export function timerFileText(get: (key: string) => string | null = kept.get): string {
  const all = KEYS.flatMap((k): [string, string][] => {
    const v = get(k);
    return v === null ? [] : [[k, v]];
  });
  return JSON.stringify(Object.fromEntries(all), null, 2);
}

/** The file as read; null when there is none or it can't be read. */
export function parseTimerFile(text: string | null): TimerKept | null {
  try {
    const v = JSON.parse(text ?? "null") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => KEYS.includes(e[0]) && typeof e[1] === "string"));
  } catch {
    return null;
  }
}
