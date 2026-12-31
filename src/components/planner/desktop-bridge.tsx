"use client";

import { useEffect, useState } from "react";
import { todayISO } from "@/core/dates";
import { toClock } from "@/core/events";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { MENU_EVENT, sendMenu, sendOpenedFile } from "@/lib/desktop-events";
import { blockToNotify, listStatus, nextBlock, peekData, readSettings, remindersDue, trayText, type DesktopSettings } from "@/lib/desktop-status";
import { notifyDesktop as notify } from "@/lib/notify";
import { toggleAccess } from "@/lib/assistant-access";
import { inDesktopApp } from "@/lib/plan-store";
import { saveNow } from "@/lib/save-now";
import { onKeymapChange, setHotkeyTrouble, systemKey } from "@/logic/keymap";
import { setting } from "@/logic/settings";
import { listPercents, tellWhenOver } from "@/logic/switches";
import { DesktopSettingsDialog } from "./desktop-settings";
import { NowOnWatch } from "./now-on-watch";
import { useTauriEvent } from "./use-tauri-event";
import { useSwitch } from "./use-stores";
import { addCapture, addedSays, readTaskLine } from "@/logic/quick-capture";
import { endingAt } from "@/logic/now-on";
import { pomodoroRun } from "@/logic/pomodoro";
import type { Mutator, RecordLog } from "@/logic/session";
import { timerRun, timerText, timerView } from "@/logic/timer";
import { useTimer } from "@/lib/pomodoro";
import { shareTimer } from "@/lib/timer-file";

const SENT_KEY = "shed-reminders-notified";

const minuteNow = () => {
  const t = new Date();
  return t.getHours() * 60 + t.getMinutes();
};
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * The desktop app's side of the native features (TODO: desktop app, phase 5):
 * - the tray says today's next block; notifications when a block starts and
 *   once a day for reminders (Settings… in the tray or the File menu);
 * - what is on now: its small window and what is told when it is over (now-on-watch.tsx);
 * - the capture window (Ctrl+Alt+Space) sends its line here, where the plan is;
 * - native menu items and opened `.shed` files become page events
 *   (desktop-events.ts) for the parts that own them.
 * Renders only the settings dialog; does nothing in a browser.
 */
/** A block (or task) Peek today asked to see: Today shows it, highlighted, or opens the task. */
export interface Reveal {
  workId: string;
  /** the block's start (minutes); none: open the task's panel */
  start?: number;
  /** changes each time, so the same block can be shown twice */
  n: number;
}

export function DesktopBridge({ inputs, sched, log, update, record, resolve, onReveal }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; update: (m: Mutator, key?: string) => void; record: RecordLog; resolve: () => void; onReveal: (r: Reveal) => void }) {
  const [settings, setSettings] = useState<DesktopSettings>(readSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const timer = useTimer(log, "minute")?.view;
  const timerIs = timer ? `${timer.state}|${timer.paused}|${timer.on.map((x) => x.id).join()}` : "";

  // where Peek opens is the shell's to do, so it hears the setting
  useEffect(() => {
    if (!inDesktopApp()) return;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_peek_position", { at: settings.peekAt })).catch(() => {});
  }, [settings.peekAt]);

  // Quick add and Peek from any app: the keys set in Keyboard shortcuts (the shell registers them)
  useEffect(() => {
    if (!inDesktopApp()) return;
    let last = "";
    const send = () => {
      const keys = { capture: systemKey("desktop-capture"), peek: systemKey("desktop-peek") };
      if (JSON.stringify(keys) === last) return;
      last = JSON.stringify(keys);
      void import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke<string[]>("set_hotkeys", keys))
        .then((p) => setHotkeyTrouble(p ?? []))
        .catch(() => {});
    };
    send();
    return onKeymapChange(send);
  }, []);

  // Peek today: the day for it (when it asks, and whenever the plan changes), and its clicks
  const percents = useSwitch(listPercents);
  const sendPeek = async () => {
    if (!sched) return;
    const { emitTo } = await import("@tauri-apps/api/event");
    await emitTo("peek", "peek-data", peekData(inputs, sched, log, todayISO(), minuteNow(), listPercents.on())).catch(() => {});
  };
  useTauriEvent<null>("peek-request", () => void sendPeek());
  useEffect(() => {
    if (inDesktopApp()) void sendPeek();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, sched, log, percents]);
  useTauriEvent<{ workId: string; start?: number }>("peek-open", ({ workId, start }) => onReveal({ workId, ...(start !== undefined && { start }), n: Date.now() }));

  // the tray's menu: settings here, the rest to whoever owns it
  useTauriEvent<string>("menu", (id) => (id === "settings" ? setSettingsOpen(true) : sendMenu(id)));
  // the app's own commands (the menu bar, the palette, keys): its settings and its window
  useEffect(() => {
    if (!inDesktopApp()) return;
    const on = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id === "settings") setSettingsOpen(true);
      // to one of its settings (the planner asks for it: run-command.ts)
      else if (id.startsWith("setting-") && setting(id.slice(8))?.where === "desktop") setSettingsOpen(true);
      // the switches in Settings, which opens to show how they are now
      else if (id === "assistants-allow" || id === "assistants-read-only")
        void toggleAccess(id === "assistants-allow" ? "allowed" : "readOnly")
          .catch((e) => console.warn("assistants' access not saved", e))
          .then(() => setSettingsOpen(true));
      else if (id === "window-hide") void import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().hide());
      else if (id === "quit") void Promise.all([import("@tauri-apps/api/core"), saveNow()]).then(([{ invoke }]) => invoke("quit_app"));
    };
    window.addEventListener(MENU_EVENT, on);
    return () => window.removeEventListener(MENU_EVENT, on);
  }, []);

  // a .shed file opened with the app: the one it was started with, then any later
  useTauriEvent<string>("open-file", (text) => sendOpenedFile(text));
  useEffect(() => {
    if (!inDesktopApp()) return;
    void import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke<string | null>("take_opened_file"))
      .then((text) => text && sendOpenedFile(text))
      .catch((e) => console.warn("opened file not read", e));
  }, []);

  // the capture window's line: added here, as Add a task adds it; the answer goes back
  useTauriEvent<{ text: string }>("capture-line", ({ text }) => {
    const today = todayISO();
    const nowMinute = minuteNow();
    const c = readTaskLine(text, inputs, today, nowMinute);
    const reply = async (message: string, ok: boolean) => (await import("@tauri-apps/api/event")).emitTo("capture", "capture-done", { message, ok });
    if (!c) return void reply(`Couldn't read a task from "${text}".`, false);
    update((d) => void addCapture(d, c, today, nowMinute));
    void reply(addedSays(inputs.work, c), true);
  });

  // the timer in its file, for assistants (logic/timer-file.ts)
  useEffect(shareTimer, []);

  // the tray's tooltip (every minute) and the notifications
  useEffect(() => {
    if (!inDesktopApp() || !sched) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let notified = "";
    const tick = async () => {
      const today = todayISO();
      const m = minuteNow();
      const b = nextBlock(inputs, sched, log, today, m);
      const onNow = timerView(timerRun(), log, Date.now());
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_tray_status", { text: trayText(b, listStatus(inputs, sched, log, today, m), onNow ? timerText(onNow) : null) }).catch(() => {});
      void sendPeek();
      const due = settings.blocks ? blockToNotify(b, m, settings.blocksBefore) : null;
      const key = due ? `${today}|${due.start}|${due.name}` : "";
      if (due && notified !== key) {
        notified = key;
        // the block before it that ends now says what comes next (now-on.ts)
        const said = !settings.blocksBefore && tellWhenOver.on() && endingAt({ inputs, sched, log }, pomodoroRun(), today, due.start).length > 0;
        if (!said) void notify(settings.blocksBefore ? `In ${settings.blocksBefore} min: ${due.name}` : `Now: ${due.name}`, `${toClock(due.start)}–${toClock(due.end)}`);
      }
      if (settings.reminders && m >= toMinutes(settings.remindersAt) && localStorage.getItem(SENT_KEY) !== today) {
        const list = remindersDue(inputs, log, today);
        localStorage.setItem(SENT_KEY, today);
        if (list.length) void notify(`Reminders today (${list.length})`, list.join(" · "));
      }
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    void tick();
    return () => {
      if (timer) clearTimeout(timer);
    };
    // started, stopped or switched: said at once, not at the next minute
  }, [inputs, sched, log, settings, timerIs]);

  if (!inDesktopApp()) return null;
  return (
    <>
      <NowOnWatch inputs={inputs} sched={sched} log={log} update={update} record={record} resolve={resolve} onOpen={(workId) => onReveal({ workId, n: Date.now() })} />
      <DesktopSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} onChange={setSettings} />
    </>
  );
}
