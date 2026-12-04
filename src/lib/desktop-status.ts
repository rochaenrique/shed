import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { remindersOn } from "@/core/reminders";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { dayOverview } from "@/core/today";
import type { ISODate } from "@/core/dates";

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

/** The tray's tooltip text. */
export function trayText(b: NextBlock | null): string {
  if (!b) return "nothing more planned today";
  return `${b.now ? "now" : "next"}: ${b.name} ${toClock(b.start)}–${toClock(b.end)} (${fmtH((b.end - b.start) / 60)})`;
}

/** Reminders due today and not ticked, for the day's notification. */
export function remindersDue(input: PlanInput, log: LogEntry[], today: ISODate): string[] {
  return remindersOn(input, today, viewLog(log)).map((r) => r.work.name + (r.minutes ? ` (${r.minutes}m)` : ""));
}
