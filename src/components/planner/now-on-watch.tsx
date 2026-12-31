"use client";

import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { MENU_EVENT, sendMenu } from "@/lib/desktop-events";
import { notifyDesktop as notify } from "@/lib/notify";
import { usePomodoroRun } from "@/lib/pomodoro";
import { doneNow, justOver, nowOn, toSettle, toTell, type NowOn } from "@/logic/now-on";
import { pomodoroRun } from "@/logic/pomodoro";
import type { RecordLog, Update } from "@/logic/session";
import { NOW_SIZE, smallWindowSize } from "@/logic/small-window";
import { smallWindow, tellWhenOver } from "@/logic/switches";
import { useSwitch } from "./use-stores";
import { useTauriEvent } from "./use-tauri-event";

/** Where the small window was dragged to, in the screen's own pixels. */
const PLACE_KEY = "shed.smallWindowAt";
export const smallWindowPlace = {
  get(): [number, number] | null {
    try {
      const v = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "null");
      return Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x)) ? (v as [number, number]) : null;
    } catch {
      return null;
    }
  },
  set: (x: number, y: number) => localStorage.setItem(PLACE_KEY, JSON.stringify([x, y])),
};

/** A press in the small window (now-window.tsx): it has no plan, so the main window does it. */
export interface NowPress {
  do: "pause" | "stop" | "done" | "pomodoro" | "open" | "hide" | "fix";
  id?: string;
}

/**
 * The desktop app's side of what is on now (logic/now-on.ts), whatever the main window shows or whether it shows: keeps
 * the small window told, open and closed, does what is pressed in it, and notifies when something is over. In the main
 * window alone, so each is told once.
 */
export function NowOnWatch({ onOpen, ...p }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; record: RecordLog; update: Update; resolve: () => void; onOpen: (workId: string) => void }) {
  const { inputs, sched, log } = p;
  const run = usePomodoroRun();
  const wanted = useSwitch(smallWindow);
  const tells = useSwitch(tellWhenOver);
  // what it was put away for, until something else is on
  const [hidden, setHidden] = useState<string | null>(null);
  const look = useRef(() => {});
  const last = useRef<NowOn | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    look.current = () => {
      clearTimeout(timer);
      const now = Date.now();
      const c = { inputs, sched, log };
      const { tell, next } = justOver(c, run, now);
      if (tells) for (const t of toTell(tell)) void notify(t.title, t.body);
      const on = nowOn(c, run, now);
      last.current = on;
      const show = wanted && !!on && on.key !== hidden;
      void (async () => {
        const [{ emitTo }, { invoke }] = await Promise.all([import("@tauri-apps/api/event"), import("@tauri-apps/api/core")]);
        await invoke("show_small_window", { show, at: smallWindowPlace.get(), size: smallWindowSize.get() });
        if (show) await emitTo("now", "now-data", { on, next });
      })().catch(() => {});
      // each minute too: a block starts, hours change
      timer = setTimeout(() => look.current(), Math.max(50, Math.min(next ?? Infinity, now + 60_000 - (now % 60_000)) - now + 20));
    };
    look.current();
    const again = () => look.current();
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [inputs, sched, log, run, wanted, tells, hidden]);

  // it opened, or something ran out there: a hidden main window's own timers are slowed down, that one's aren't
  useTauriEvent<null>("now-request", () => look.current());

  const hide = () => setHidden(last.current?.key ?? null);
  useEffect(() => {
    const on = (e: Event) => {
      const what = (e as CustomEvent<string>).detail;
      if (what === "small-window-hide") hide();
      if (what !== "small-window-usual") return;
      smallWindowSize.usual();
      void import("@tauri-apps/api/core").then(({ invoke }) => invoke("resize_small_window", { size: NOW_SIZE.usual })).catch(() => {});
    };
    window.addEventListener(MENU_EVENT, on);
    return () => window.removeEventListener(MENU_EVENT, on);
  }, []);

  const front = () => void import("@tauri-apps/api/core").then(({ invoke }) => invoke("show_main")).catch(() => {});
  useTauriEvent<NowPress>("now-press", ({ do: what, id }) => {
    if (what === "hide") return hide();
    if (what === "open") {
      front();
      if (id) onOpen(id);
      return;
    }
    if (what === "fix") return front(), sendMenu("timer-fix");
    // (on a timer they are the timer's: run-command.ts)
    if (what === "pause") return sendMenu("pomodoro-pause");
    if (what === "pomodoro") return sendMenu("pomodoro-toggle");
    if (what === "done" && id && last.current?.how !== "pomodoro") return doneNow(p, pomodoroRun(), id, Date.now());
    sendMenu(what === "done" ? "pomodoro-done" : "pomodoro-stop");
    // where the time went is asked in the app
    if (what === "stop" && toSettle(pomodoroRun(), log, Date.now())) front();
  });
  return null;
}
