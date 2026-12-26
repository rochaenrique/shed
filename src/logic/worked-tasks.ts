import { todayISO, type ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { PomodoroRun } from "@/core/pomodoro";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { SearchMode } from "@/core/task-query";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { listSort, listView } from "./list-day";
import { stopSheet } from "./timer";

/** Which task time went to, picked from every task with the day's own first (worked-task-dialog.tsx): Today's Log time, and "Another task…" when the timer stops. */

export interface WorkedTasks {
  rows: TaskRow[];
  /** the day has these: its list (or its blocks), and on a List day what was worked on or finished then */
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

/** Every task time can be logged on, the day's first. `but`: those left out. */
export function workedTasks(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, but: readonly string[] = [], now = Date.now()): WorkedTasks {
  const at = new Date(now);
  const today = date === todayISO();
  const order = new Map([...new Set(dayTasks(inputs, sched, log, date, today ? at.getHours() * 60 + at.getMinutes() : null))].map((id, i) => [id, i]));
  const all = taskRows(inputs, sched, log, date, { generated: true }).filter((r) => !but.includes(r.w.id));
  const first = all.filter((r) => order.has(r.w.id)).sort((a, b) => order.get(a.w.id)! - order.get(b.w.id)!);
  return {
    rows: [...first, ...all.filter((r) => !order.has(r.w.id))],
    day: new Set(first.map((r) => r.w.id)),
    heading: `${today ? "Today's" : "That day's"} ${sched?.days.find((d) => d.date === date)?.list ? "list" : "plan"}`,
  };
}

/** The tasks Stop's card has a line for already. */
export const onSheet = (run: PomodoroRun, inputs: PlanInput, sched: Schedule | null, log: LogEntry[], now = Date.now()) => stopSheet(run, inputs, sched, log, now).lines.map((l) => l.id);

/** Those a search is on. Finished and dropped ones of other days only show when searched for. */
export const findWorkedTasks = (t: WorkedTasks, query: string, mode: SearchMode, inputs: PlanInput): TaskRow[] =>
  t.rows.filter((r) => (query.trim() ? matches(r, query, mode, todayISO(), inputs) : t.day.has(r.w.id) || (!r.done && r.status !== "dropped")));
