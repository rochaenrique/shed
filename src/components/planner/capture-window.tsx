"use client";

import { useEffect, useRef, useState } from "react";
import { describeCapture, parseCapture } from "@/core/capture";
import { todayISO } from "@/core/dates";
import { inDesktopApp } from "@/lib/plan-store";

/**
 * The desktop app's capture window (Ctrl+Alt+Space, or the tray's Add a
 * task…): one line, read as Add a task reads it. Enter sends it to the main
 * window, which owns the plan and adds it (desktop-bridge.tsx), then answers.
 * Escape or clicking elsewhere hides it.
 */
export function CaptureWindow() {
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<{ message: string; ok: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const hide = async () => {
    if (!inDesktopApp()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().hide();
  };

  useEffect(() => {
    if (!inDesktopApp()) return;
    const stops: (() => void)[] = [];
    let alive = true;
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      const add = (u: () => void) => (alive ? stops.push(u) : u());
      add(
        await listen<{ message: string; ok: boolean }>("capture-done", (e) => {
          setSending(false);
          setAnswer(e.payload);
          if (e.payload.ok) {
            setText("");
            setTimeout(() => void hide().then(() => setAnswer(null)), 1200);
          }
        }),
      );
      // shown again: ready to type; clicked away: out of the way
      add(
        await w.onFocusChanged(({ payload: focused }) => {
          if (focused) input.current?.focus();
          else void hide();
        }),
      );
    })();
    return () => {
      alive = false;
      stops.forEach((s) => s());
    };
  }, []);

  const parsed = text.trim() ? parseCapture(text, todayISO()) : null;
  const send = async () => {
    if (!text.trim() || sending) return;
    if (!inDesktopApp()) return;
    setSending(true);
    setAnswer(null);
    const { emitTo } = await import("@tauri-apps/api/event");
    await emitTo("main", "capture-line", { text });
  };

  return (
    <main className="flex h-dvh flex-col justify-center gap-2 border border-border bg-background px-4 py-3">
      <input
        ref={input}
        autoFocus
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAnswer(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") void send();
          if (e.key === "Escape") void hide();
        }}
        placeholder="Add a task: Call the bank 30m due Fri #Admin"
        aria-label="New task"
        className="h-10 w-full rounded-md border border-border bg-transparent px-3 text-sm outline-none focus:border-sky-400/70"
      />
      <p className={`min-h-4 truncate text-xs ${answer ? (answer.ok ? "text-emerald-300" : "text-red-300") : "text-muted-foreground"}`}>
        {answer ? answer.message : parsed ? describeCapture(parsed) : inDesktopApp() ? "Enter adds it · Esc closes" : "This page is the desktop app's capture window."}
      </p>
    </main>
  );
}
