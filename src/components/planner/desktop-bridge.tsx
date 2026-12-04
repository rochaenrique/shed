"use client";

import { useEffect, useRef } from "react";
import { todayISO } from "@/core/dates";
import { toClock } from "@/core/events";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { nextBlock, remindersDue, trayText } from "@/lib/desktop-status";
import { inDesktopApp } from "@/lib/plan-store";

/** the reminders' notification comes once a day, from this time on (minutes) */
const REMINDERS_AT = 9 * 60;
const SENT_KEY = "shed-reminders-notified";

const minuteNow = () => {
  const t = new Date();
  return t.getHours() * 60 + t.getMinutes();
};

async function notify(title: string, body: string) {
  const n = await import("@tauri-apps/plugin-notification");
  if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== "granted") return;
  n.sendNotification({ title, body });
}

/**
 * The desktop app's side of the native features (TODO: desktop app, phase 5):
 * the tray says today's next block, the global hotkey opens Add a task, and
 * notifications come when a block starts and once a day for reminders.
 * Renders nothing; does nothing in a browser.
 */
export function DesktopBridge({ inputs, sched, log, onQuickCapture }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; onQuickCapture: () => void }) {
  const capture = useRef(onQuickCapture);
  useEffect(() => {
    capture.current = onQuickCapture;
  }, [onQuickCapture]);

  // the hotkey (Ctrl+Alt+Space) and the tray's "Add a task…"
  useEffect(() => {
    if (!inDesktopApp()) return;
    let stop: (() => void) | null = null;
    let alive = true;
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen("quick-capture", () => capture.current()))
      .then((u) => (alive ? (stop = u) : u()));
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  // the tray's tooltip (every minute), and a notification when the next block starts
  useEffect(() => {
    if (!inDesktopApp() || !sched) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let notified = "";
    const tick = async () => {
      const today = todayISO();
      const m = minuteNow();
      const b = nextBlock(inputs, sched, log, today, m);
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_tray_status", { text: trayText(b) }).catch(() => {});
      // a block starting this minute (once each)
      const key = b ? `${today}|${b.start}|${b.name}` : "";
      if (b && b.start === m && notified !== key) {
        notified = key;
        void notify(`Now: ${b.name}`, `${toClock(b.start)}–${toClock(b.end)}`);
      }
      // reminders, once a day
      if (m >= REMINDERS_AT && localStorage.getItem(SENT_KEY) !== today) {
        const due = remindersDue(inputs, log, today);
        localStorage.setItem(SENT_KEY, today);
        if (due.length) void notify(`Reminders today (${due.length})`, due.join(" · "));
      }
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    void tick();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [inputs, sched, log]);

  return null;
}
