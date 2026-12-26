import { todayISO, type ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { PomodoroRun } from "@/core/pomodoro";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { SearchMode } from "@/core/task-query";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { listSort, listView } from "./list-day";
import { stopSheet } from "./timer";

/** Stop's question, "Another task…": the tasks the time can also have gone to, those of the timer's day first (timer-panel.tsx `TimerTaskDialog`). */

export interface TimerTasks {
  rows: TaskRow[];
  /** the timer's day has these: its list (or its blocks), and what was worked on or finished that day */
  day: ReadonlySet<string>;
  /** their heading */
  heading: string;
}

/** The day's tasks, in the order the day shows them. */
function dayTasks(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number | null): string[] {
  const list = listView(inputs, sched, log, date, minute, listSort());
  if (list) return [...list.rows, ...list.waiting, ...list.did].map((t) => t.workId);
  return (sched?.days.find((d) => d.date === date)?.sessions ?? []).map((s) => sched!.buckets[s.bucketIndex].id);
}

/** Every task but those the sheet has already. */
export function timerTasks(run: PomodoroRun, inputs: PlanInput, sched: Schedule | null, log: LogEntry[], now = Date.now()): TimerTasks {
  const at = new Date(now);
  const today = run.date === todayISO();
  const order = new Map([...new Set(dayTasks(inputs, sched, log, run.date, today ? at.getHours() * 60 + at.getMinutes() : null))].map((id, i) => [id, i]));
  const have = new Set(stopSheet(run, inputs, sched, log, now).lines.map((l) => l.id));
  const all = taskRows(inputs, sched, log, run.date, { generated: true }).filter((r) => !have.has(r.w.id));
  const first = all.filter((r) => order.has(r.w.id)).sort((a, b) => order.get(a.w.id)! - order.get(b.w.id)!);
  return {
    rows: [...first, ...all.filter((r) => !order.has(r.w.id))],
    day: new Set(first.map((r) => r.w.id)),
    heading: `${today ? "Today's" : "That day's"} ${sched?.days.find((d) => d.date === run.date)?.list ? "list" : "plan"}`,
  };
}

/** Those a search is on. Finished and dropped ones of other days only show when searched for. */
export const findTimerTasks = (t: TimerTasks, query: string, mode: SearchMode, inputs: PlanInput): TaskRow[] =>
  t.rows.filter((r) => (query.trim() ? matches(r, query, mode, todayISO(), inputs) : t.day.has(r.w.id) || (!r.done && r.status !== "dropped")));
