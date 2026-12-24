"use client";

import { Bell, Check, Flag, Play } from "lucide-react";
import { formatShort, todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { dayChecklist, toggleNudge, toggleReminder } from "@/logic/checklist";
import { runCommandOn } from "@/logic/commands";
import { repeatText } from "@/logic/labels";
import { completedReminders } from "@/logic/switches";
import { timerAllowed } from "@/logic/timer";
import { useSwitch } from "./use-stores";
import { cn } from "@/lib/utils";

function Box({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick} className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-emerald-400 bg-emerald-400/20 text-emerald-300" : "border-border")}>
      {on && <Check className="size-3" />}
    </button>
  );
}

/**
 * What to see and tick today (TODO P3): markers on this day and the next
 * three, reminder nudges (they stay until ticked), and reminders: tasks
 * never planned, due today or late (core/reminders.ts; the old daily checklist).
 * Ticked ones leave the list; "Show completed" keeps the day's at its end.
 */
export function Checklist({ date, inputs, log, record, onOpen }: { date: string; inputs: PlanInput; log: LogEntry[]; record: (entries: LogEntry[]) => void; onOpen?: (workId: string) => void }) {
  const showDone = useSwitch(completedReminders);
  const { markers, nudges, reminders, done } = dayChecklist(inputs, log, date);
  if (markers.length + nudges.length + reminders.length === 0) return null;

  /** Records a tick; when its row leaves or moves, the keyboard goes to the row now in its place. */
  const tick = (entries: LogEntry[]) => {
    const active = document.activeElement as HTMLElement | null;
    const card = active?.closest<HTMLElement>("[data-checklist]");
    const boxes = () => [...(card?.querySelectorAll<HTMLElement>("[role=checkbox]") ?? [])];
    const at = active ? boxes().indexOf(active) : -1;
    record(entries);
    if (at < 0) return;
    requestAnimationFrame(() => {
      const now = boxes();
      if (document.activeElement === document.body) (now[at] ?? now[now.length - 1] ?? card?.querySelector<HTMLElement>("[role=switch]"))?.focus({ preventScroll: true });
    });
  };
  const nudgeRow = (n: (typeof nudges)[number]) => (
    <li key={n.ref} className="flex items-center gap-2">
      <Box
        on={n.on}
        onClick={() => tick(toggleNudge(log, n))}
        label={`${n.on ? "Untick" : "Tick"}: ${n.text}`}
      />
      <span className={cn("flex-1 truncate", n.on && "text-muted-foreground line-through")}>{n.text}</span>
      {!n.on && n.date < date && <span className="text-[10px] text-amber-300">since {formatShort(n.date)}</span>}
    </li>
  );
  const reminderRow = (r: (typeof reminders)[number]) => (
    <li key={r.work.id} className="flex items-center gap-2">
      {/* a repeating one is ticked for the day; a one-off is marked done */}
      <Box on={r.ticked} onClick={() => tick(toggleReminder(log, r.work, date))} label={`${r.ticked ? "Untick" : "Tick"}: ${r.work.name}`} />
      <Bell className="size-3 shrink-0 text-violet-300/80" aria-hidden />
      {/* a click opens the reminder's panel, as a task's name does */}
      <button
        type="button"
        onClick={() => onOpen?.(r.work.id)}
        className={cn("min-w-0 flex-1 truncate text-left hover:underline", r.ticked && "text-muted-foreground line-through")}
        title={`${r.work.repeat ? repeatText(r.work.repeat) : "Reminder"} · click to open`}
      >
        {r.work.name}
      </button>
      {/* kept for some days: no time is planned for it, but it can have some */}
      {r.work.reminder?.ends && !r.ticked && r.work.deadline && <span className="text-[10px] text-muted-foreground">until {formatShort(r.work.deadline)}</span>}
      {r.work.reminder?.ends && !r.ticked && date === todayISO() && timerAllowed(inputs, date) && (
        <button type="button" aria-label={`Start the timer on: ${r.work.name}`} title="Start the timer on it" onClick={() => runCommandOn("timer-start", r.work.id)} className="text-muted-foreground hover:text-foreground">
          <Play className="size-3.5" />
        </button>
      )}
      {r.late && !r.ticked && <span className="text-[10px] text-amber-300">since {formatShort(r.due!)}</span>}
      {r.minutes > 0 && <span className="text-xs text-muted-foreground">{r.minutes}m</span>}
    </li>
  );
  return (
    <div data-checklist className="flex flex-col gap-1 rounded-md border border-border/60 p-2 text-sm">
      <ul className="flex flex-col gap-1 empty:hidden" aria-label="Checklist">
        {markers.map((m) => (
          <li key={m.id} className="flex items-center gap-2">
            <Flag className={cn("size-3.5 shrink-0", m.kind === "deadline" || m.kind === "exam" ? "text-red-300" : "text-muted-foreground")} />
            <span className="flex-1 truncate">{m.title}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {m.date === date ? "today" : formatShort(m.date)}
              {m.time ? ` ${m.time}` : ""}
            </span>
          </li>
        ))}
        {nudges.filter((n) => !n.on).map(nudgeRow)}
        {reminders.filter((r) => !r.ticked).map(reminderRow)}
        {showDone && nudges.filter((n) => n.on).map(nudgeRow)}
        {showDone && reminders.filter((r) => r.ticked).map(reminderRow)}
      </ul>
      {nudges.length + reminders.length > 0 && (
        <button
          type="button"
          role="switch"
          aria-checked={showDone}
          aria-label="Show completed reminders"
          title="Reminders ticked this day, at the end of the list"
          onClick={() => completedReminders.set(!showDone)}
          className="self-end text-[11px] text-muted-foreground/70 hover:text-foreground"
        >
          Show completed{done > 0 ? ` (${done})` : ""}: {showDone ? "on" : "off"}
        </button>
      )}
    </div>
  );
}
