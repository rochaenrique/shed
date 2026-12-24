import { toClock } from "@/core/events";
import { entry, removeEntries, type LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { partsOf, shareMinutes } from "@/core/today";
import { skipIt } from "./blocks";
import { confirmDelete, type AskFor } from "./questions";
import type { RecordLog, Update } from "./session";
import { isGroup, removeTasks } from "./task-edits";
import { occurrenceOn, type SessionRow } from "./today-rows";

/** What the rows of Today do: a block or a whole row checked in, that taken back, a task removed, time logged. */

export interface CheckingIn {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  record: RecordLog;
  update: Update;
  resolve: () => void;
  /** the day showing */
  date: string;
  today: string;
  /** minutes since midnight */
  now: number;
}

/**
 * A check-in. With the block's `end`: ticked before it's over (done or partly), the time counts for the
 * task but holds none of the day (log.ts `free`), and today re-plans from now, so the block's time goes
 * to other work (the user's ask, 14 Dec 2026). Logged at a time (Log time) or skipped: as it says.
 * (blocks.ts checkinBlock is Selection's: it shares hours rounded to a quarter over the blocks. Here each has its own.)
 */
export function checkIn(p: CheckingIn, shown: string, parts: { start: number; end?: number; hours: number }[], outcome: "done" | "partial" | "skipped") {
  const { date, today } = p;
  const workId = occurrenceOn(p.sched, shown, date);
  const isEarly = (x: { end?: number; hours: number }) => x.end !== undefined && outcome !== "skipped" && x.hours > 0 && (date > today || (date === today && x.end > p.now));
  p.record(parts.map((x) => entry({ kind: "checkin", workId, date, hours: x.hours, block: toClock(x.start), outcome: outcome === "partial" && x.hours === 0 ? "skipped" : outcome, ...(isEarly(x) && { free: true }) })));
  if (parts.some(isEarly) && date === today) {
    if (p.inputs.replanFrom !== today) p.update((d) => void (d.replanFrom = today));
    p.resolve();
  }
}

/** A whole row checked in: done or skipped, every block of it. */
export const checkInRow = (p: CheckingIn, r: SessionRow, outcome: "done" | "skipped") =>
  outcome === "skipped" ? skipIt(p, occurrenceOn(p.sched, r.workId, p.date), p.date, partsOf(r)) : checkIn(p, r.workId, partsOf(r).map((x) => ({ ...x, hours: (x.end - x.start) / 60 })), outcome);

/** A row partly done: the minutes it took, asked for (to the quarter hour; none is a skip). */
export async function checkInPartly(p: CheckingIn, r: SessionRow, name: string, ask: AskFor) {
  const a = await ask({
    title: `${r.past ? "Minutes it took" : "Partly done"}: ${name}`,
    fields: [{ label: "Minutes spent", value: String(Math.round((r.end - r.start) / 2)), type: "number" }],
    check: ([m]) => (m !== "" && Number.isFinite(Number(m)) && Number(m) >= 0 ? null : "Minutes, 0 or more."),
    ok: "Log it",
  });
  if (!a) return;
  const v = Math.round(Number(a[0]) / 15) * 15;
  if (v > 0) checkIn(p, r.workId, shareMinutes(partsOf(r), v), v < r.end - r.start ? "partial" : "done");
  else checkInRow(p, r, "skipped");
}

/** The entries that take back the check-ins of a task's blocks starting at these minutes. */
export const withoutCheckins = (log: LogEntry[], workId: string, date: string, starts: number[]) =>
  removeEntries(log, (e) => e.kind === "checkin" && e.workId === workId && e.date === date && starts.map(toClock).includes(e.block));
/** The same for a row: a block's (every block it stands for), or time logged. */
export const withoutRowCheckin = (log: LogEntry[], r: { workId: string; start: number; end: number; parts?: { start: number; end: number }[] }, date: string) => withoutCheckins(log, r.workId, date, partsOf(r).map((x) => x.start));

/** delete: a generated task is removed for this occurrence only; a normal task is deleted (both undoable) */
export async function removeShown(p: { inputs: PlanInput; update: Update }, workId: string, name: string) {
  if (workId.includes("@")) {
    p.update((d) => {
      d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
      d.locks = d.locks.filter((l) => l.workId !== workId);
    });
    return;
  }
  if (!(await confirmDelete(name, isGroup(p.inputs, workId)))) return;
  p.update((d) => removeTasks(d, [workId]));
}

/** What time can be logged on: anything planned (including generated work) or any task that isn't a group. */
export const loggable = (inputs: PlanInput, sched: Schedule | null): { id: string; name: string }[] => [
  ...(sched?.buckets.filter((b) => !b.doneOn).map((b) => ({ id: b.id, name: b.name })) ?? []),
  ...inputs.work.filter((w) => !isGroup(inputs, w.id) && !sched?.buckets.some((b) => b.id === w.id)).map((w) => ({ id: w.id, name: `${w.name} (${w.status ?? "not planned"})` })),
];

/** A task that used up its estimate needs this many hours more than what was logged. */
export function needsMore(d: PlanInput, workId: string, logged: number, hours: number) {
  const x = d.work.find((y) => y.id === workId);
  if (x?.demand.kind !== "fixed") return;
  x.demand.hours = Math.round((logged + hours) * 4) / 4;
  if (x.demand.max !== undefined && x.demand.max < x.demand.hours) delete x.demand.max;
}
