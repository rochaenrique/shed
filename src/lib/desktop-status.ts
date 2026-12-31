import { toClock } from "@/core/events";
import { dayRows } from "@/core/list-day";
import { viewLog, type LogEntry } from "@/core/log";
import { remindersOn } from "@/core/reminders";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { projectOf } from "@/core/projects";
import { dayOverview } from "@/core/today";
import type { ISODate } from "@/core/dates";
import { blockProgress } from "@/logic/block-progress";
import { rowProgress } from "@/logic/list-day";
import type { SolverBackend } from "./solver-native";

export interface NextBlock {
  name: string;
  /** minutes since midnight */
  start: number;
  end: number;
  /** on now (started, not over, not checked in) */
  now: boolean;
}

/** Today's block on now, else the next one not checked in (what the tray and notifications say). */
export function nextBlock(input: PlanInput, sched: Schedule, log: LogEntry[], today: ISODate, minute: number): NextBlock | null {
  const o = dayOverview(input, sched, log, today, minute, today);
  const r = o.rows.find((x) => x.kind === "session" && !x.status && x.end > minute);
  if (!r || r.kind !== "session") return null;
  return { name: sched.buckets[r.bucketIndex].label, start: r.start, end: r.end, now: r.start <= minute };
}

/** On a List day the tray says what's left and what is next, at no time. */
export function listStatus(input: PlanInput, sched: Schedule, log: LogEntry[], today: ISODate, minute: number): string | null {
  const day = sched.days.find((d) => d.date === today);
  if (!day?.list) return null;
  const next = dayRows(input, sched, log, today, minute).rows[0];
  return next ? `${fmtH(day.listHours!.left)} left · next: ${next.label}` : "done for today";
}

/** The tray's tooltip text. `timer`: what is on it ("Fix login bug · 1h05"), with a List day's hours after it. */
export function trayText(b: NextBlock | null, list: string | null = null, timer: string | null = null): string {
  if (timer) return list ? `${timer} · ${list.split(" · ")[0]}` : timer;
  if (list) return list;
  if (!b) return "nothing more planned today";
  return `${b.now ? "now" : "next"}: ${b.name} ${toClock(b.start)}–${toClock(b.end)} (${fmtH((b.end - b.start) / 60)})`;
}

/** Reminders due today and not ticked, for the day's notification. */
export function remindersDue(input: PlanInput, log: LogEntry[], today: ISODate): string[] {
  return remindersOn(input, today, viewLog(log)).map((r) => r.work.name + (r.minutes ? ` (${r.minutes}m)` : ""));
}

/** The desktop app's own settings (this device, not the plan). */
export interface DesktopSettings {
  /** notify when a planned block starts */
  blocks: boolean;
  /** minutes before the block (0: when it starts) */
  blocksBefore: 0 | 5 | 10;
  /** one notification a day with the reminders due */
  reminders: boolean;
  /** when, "HH:MM" */
  remindersAt: string;
  /** where Peek today opens: by the tray (bottom right) or in the middle of the screen */
  peekAt: "tray" | "center";
  /** which solver plans: the app's native HiGHS, shed's own solver, or HiGHS as WASM in the page (solver-native.ts) */
  solver: SolverBackend;
}

export const DEFAULT_SETTINGS: DesktopSettings = { blocks: true, blocksBefore: 0, reminders: true, remindersAt: "09:00", peekAt: "tray", solver: "shed" };
const SETTINGS_KEY = "shed-desktop-settings";

export function readSettings(): DesktopSettings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<DesktopSettings>;
    return {
      blocks: typeof s.blocks === "boolean" ? s.blocks : DEFAULT_SETTINGS.blocks,
      blocksBefore: s.blocksBefore === 5 || s.blocksBefore === 10 ? s.blocksBefore : 0,
      reminders: typeof s.reminders === "boolean" ? s.reminders : DEFAULT_SETTINGS.reminders,
      remindersAt: typeof s.remindersAt === "string" && /^\d\d:\d\d$/.test(s.remindersAt) ? s.remindersAt : DEFAULT_SETTINGS.remindersAt,
      peekAt: s.peekAt === "center" ? "center" : "tray",
      solver: s.solver === "wasm" || s.solver === "shed" || s.solver === "native" ? s.solver : DEFAULT_SETTINGS.solver,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const writeSettings = (s: DesktopSettings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

/**
 * The block to notify about this minute, if any: the next one not checked in
 * whose start (less `before` minutes) is now.
 */
export function blockToNotify(b: NextBlock | null, minute: number, before: number): NextBlock | null {
  return b && b.start - before === minute ? b : null;
}

/** One line of Peek today: a planned block or an event (read only). */
export interface PeekRow {
  kind: "block" | "event";
  /** the task (blocks only): what a click opens */
  workId?: string;
  name: string;
  project?: string;
  color: string;
  /** minutes since midnight */
  start: number;
  end: number;
  status?: "done" | "partial" | "skipped";
  now: boolean;
  /** how far it takes its task, in percent, with those on */
  how?: { text: string; title: string };
  /** a commute (events only): shown, never the current block */
  commute?: boolean;
}

/** What Peek today shows; the main window makes it (it has the plan) and sends it over. */
export interface PeekData {
  date: ISODate;
  minute: number;
  /** the block on now (or next), with how much of its task is left */
  current: (PeekRow & { left: number | null; estimate: number | null }) | null;
  /** later today, in order: blocks not checked in and events */
  later: PeekRow[];
  /** the rest of today in order, the one on now first (event, commute or block): Peek's timeline */
  rest: PeekRow[];
  /** the last thing that ended before now (shown above the timeline, faded) */
  past: PeekRow | null;
  /** checked in today, and planned for the day */
  done: number;
  planned: number;
  /** on a List day: what's left of it, in its order, with no times */
  list?: { workId: string; name: string; color: string; hours: number; /** how far it is */ how?: { text: string; title: string } }[];
  /** due today: a click opens the reminder's panel */
  reminders: { workId: string; name: string; minutes: number }[];
}

/** Peek shows this many rows from now on at once (the one on now and the next two); the rest behind "Show more". */
export const PEEK_AHEAD = 3;

export function peekData(input: PlanInput, sched: Schedule, log: LogEntry[], today: ISODate, minute: number, percents = false): PeekData {
  const o = dayOverview(input, sched, log, today, minute, today);
  const progress = new Map(o.tasks.map((t) => [t.workId, t]));
  const ways = percents ? blockProgress(input, sched, log, today, minute, o.rows) : null;
  const rows: PeekRow[] = [];
  for (const r of o.rows) {
    if (r.kind === "session") {
      const b = sched.buckets[r.bucketIndex];
      const p = projectOf(input.work, r.workId);
      const project = p && p.id !== r.workId && !p.id.startsWith("gen:") ? p.name : undefined;
      rows.push({ kind: "block", workId: r.workId, name: b.name, ...(project && { project }), color: b.color, start: r.start, end: r.end, ...(r.status && { status: r.status }), ...(ways?.get(r) && { how: ways.get(r) }), now: r.now });
    } else if (r.kind === "event") rows.push({ kind: "event", name: r.event.title, color: "#64748b", start: r.start, end: r.end, now: r.now, ...(r.event.commute && { commute: true }) });
  }
  const cur = rows.find((r) => r.kind === "block" && !r.status && r.end > minute) ?? null;
  const t = cur?.workId ? progress.get(cur.workId) : undefined;
  return {
    date: today,
    minute,
    current: cur && { ...cur, left: t?.left ?? null, estimate: t?.estimate ?? null },
    later: rows.filter((r) => r !== cur && r.end > minute && !r.status && !r.commute),
    rest: rows.filter((r) => r.end > minute && !r.status),
    past: rows.filter((r) => r.end <= minute).sort((a, b) => a.end - b.end).at(-1) ?? null,
    done: o.done,
    planned: o.planned,
    ...(sched.days.find((d) => d.date === today)?.list && { list: dayRows(input, sched, log, today, minute).rows.filter((t) => t.at === undefined).map((t) => ({ workId: t.workId, name: t.label, color: t.color, hours: t.left, ...(rowProgress(t, percents) && { how: rowProgress(t, percents)! }) })) }),
    reminders: remindersOn(input, today, viewLog(log)).map((r) => ({ workId: r.work.id, name: r.work.name, minutes: r.minutes })),
  };
}
