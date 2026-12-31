import { readRun } from "@/core/pomodoro";
import { onPomodoro, setPomodoroRun } from "@/logic/pomodoro";
import { pomodoroCounts, timerOnTimeline } from "@/logic/switches";
import { parseTimerFile, RUN_KEY, TIMER_FILE, timerFileText } from "@/logic/timer-file";
import { inDesktopApp } from "./plan-store";
import "./device";

/**
 * Keeps the timer's file (logic/timer-file.ts) and this app the same, while the main window is open. At the start the file
 * wins: the app wrote it at each change, so it differs only when an assistant pressed something meanwhile.
 * Returns how to stop.
 */
export function shareTimer(): () => void {
  if (!inDesktopApp()) return () => {};
  let alive = true;
  let there: string | null = null;
  const stops: (() => void)[] = [];
  void (async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    const { listen } = await import("@tauri-apps/api/event");
    const write = () => {
      const text = timerFileText();
      if (text === there) return;
      there = text;
      void invoke("store_write", { name: TIMER_FILE, text }).catch((e) => console.warn("the timer's file was not saved", e));
    };
    const read = async () => {
      const text = await invoke<string | null>("store_read", { name: TIMER_FILE });
      const v = parseTimerFile(text);
      if (!alive) return;
      if (v) {
        there = text;
        // (only the run: the settings are this app's to say)
        if ((v[RUN_KEY] ?? null) !== (parseTimerFile(timerFileText())?.[RUN_KEY] ?? null)) setPomodoroRun(readRun(v[RUN_KEY] ?? null));
      }
      write();
    };
    const stop = await listen<string>("store-changed", (e) => void (e.payload === TIMER_FILE && read().catch(() => {})));
    if (!alive) return stop();
    stops.push(stop);
    await read().catch((e) => console.warn("the timer's file was not read", e));
    if (alive) stops.push(onPomodoro(write), timerOnTimeline.subscribe(write), pomodoroCounts.subscribe(write));
  })().catch((e) => console.warn("the timer is not shared with assistants", e));
  return () => {
    alive = false;
    for (const s of stops) s();
  };
}
