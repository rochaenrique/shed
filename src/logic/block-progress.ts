import type { ISODate } from "@/core/dates";
import { dayTasks } from "@/core/list-day";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { AgendaRow } from "@/core/today";
import { rowProgress } from "./list-day";

/**
 * How far each block of a Timeline day takes its task, as a List day's rows say it (list-day.ts `rowProgress`): "50% → 75%".
 * A block starts where the one before it ends, today's still open ones counted as if done; one checked in says where the
 * task is now. By row; none for a task with no length, or one finished.
 */
export function blockProgress(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, now: number | null, rows: AgendaRow[]): Map<AgendaRow, { text: string; title: string }> {
  const out = new Map<AgendaRow, { text: string; title: string }>();
  const blocks = rows.filter((r) => r.kind === "session");
  if (!blocks.length) return out;
  const tasks = new Map(dayTasks(inputs, sched, log, date, now).map((t) => [t.workId, t]));
  /** where each task is once the blocks so far are done */
  const at = new Map<string, number>();
  for (const r of blocks) {
    const t = tasks.get(r.workId);
    if (!t?.way) continue;
    const from = r.status ? t.logged : (at.get(r.workId) ?? t.way.from);
    const to = r.status ? from : from + (r.end - r.start) / 60;
    if (!r.status) at.set(r.workId, to);
    const lastToday = !blocks.some((x) => x.workId === r.workId && x.start > r.start && !x.status);
    const how = rowProgress({ logged: t.logged, way: { from, to, of: t.way.of }, last: t.last && lastToday && !r.status }, true);
    if (how) out.set(r, r.status ? { text: how.text, title: how.title.replace(/ Its time here,.*?\.(?= Counted)/, "") } : how);
  }
  return out;
}
