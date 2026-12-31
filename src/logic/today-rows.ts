import { formatShort } from "@/core/dates";
import { duePassed, withTime } from "@/core/due-time";
import { isTail, occurrenceLabel, toClock, wholeEnd, type Occurrence } from "@/core/events";
import { generatedWork } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { beforeWhat, fmtH, fmtLogged, summedOccurrence, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { pathText, projectPath } from "@/core/task-path";
import { dayOverview, duringHosts, mergeSessions, partsOf, type AgendaRow, type SessionRow, type TaskProgress } from "@/core/today";
import { eventColor } from "./colors";

/**
 * What Today shows of a day (core/today.ts): its rows, each with its colour and what it belongs to, what's on now and
 * next, and the texts of its tasks. A read of the plan: what a press changes is in today-checkins.ts, event-day.ts and
 * today-plan.ts.
 */

export type { AgendaRow, SessionRow, TaskProgress };
export type EventRow = Extract<AgendaRow, { kind: "event" }>;
/** a row that was planned: a block or an event */
export type PlannedRow = Exclude<AgendaRow, { kind: "logged" }>;

/** The day at a glance and its rows. `now`: minutes since midnight when the date is today, else null. `timing`: hours on the timer that aren't logged yet, done all the same. */
export function dayAgenda(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: string, now: number | null, today: string, timing = 0) {
  const o = dayOverview(inputs, sched, log, date, now, today);
  return {
    o: { ...o, done: o.done + timing },
    // back-to-back blocks of one task show as one row (today.ts)
    rows: mergeSessions(o.rows),
    /** each task of the day, by id */
    progress: new Map(o.tasks.map((t) => [t.workId, t])),
  };
}

/** What the log says of the whole plan: the finished tasks, and the plan accepted last. */
export function finishedAndAccepted(log: LogEntry[]) {
  const { done, accepted } = viewLog(log);
  return { done, accepted };
}

/** a summed far task's block (a far day, lazy.ts): acting on it acts on the occurrence whose window holds this day */
export function occurrenceOn(sched: Schedule | null, workId: string, date: string): string {
  const b = sched?.buckets.find((x) => x.id === workId);
  return b?.summed ? summedOccurrence(b, date) : workId;
}

/** Where a task is, its project and the groups down to its own: `SO › Section 5 › Problems` (core/task-path.ts); generated work included. */
export function projectPaths(inputs: PlanInput): (workId: string) => string | undefined {
  const all = [...inputs.work, ...generatedWork(inputs)];
  return (workId) => {
    const path = projectPath(all, workId);
    return path.length ? pathText(path) : undefined;
  };
}

/** A row's colour: its task's, or its event's. */
export const rowColor = (inputs: PlanInput, sched: Schedule | null, r: AgendaRow) => (r.kind === "session" ? sched!.buckets[r.bucketIndex].color : r.kind === "logged" ? r.color : eventColor(inputs, r.event));

/** When a row ends; for an event that goes on past midnight, when all of it does. */
export const endOf = (r: AgendaRow) => (r.kind === "event" ? wholeEnd(r.event) : r.end);

/** Whether one of the blocks a row stands for starts then. */
export const startsAt = (r: SessionRow, start: number) => partsOf(r).some((x) => x.start === start);

/** What a fixed block comes before though it waits for it: it's fixed on this day before that is done. */
export function pinnedBefore(sched: Schedule, r: SessionRow, date: string): string | undefined {
  const pe = sched.buckets[r.bucketIndex].pinnedEarly.find((x) => x.date === date);
  return pe && beforeWhat(sched, pe);
}

// ---- two things at once

/** For each row, the row of the event or commute you work during it (null: none): two things at once, drawn as such (the user's ask, 11 Dec 2026). */
export const hostRows = (rows: AgendaRow[]) => duringHosts(rows);

/** The rows of one event and its blocks share a rail: each row's place on it. */
export function railOf(rows: AgendaRow[], hosts: (number | null)[]) {
  const link: ("first" | "middle" | "last" | undefined)[] = rows.map(() => undefined);
  hosts.forEach((h) => {
    if (h === null) return;
    const group = rows.map((_, j) => j).filter((j) => j === h || hosts[j] === h);
    group.forEach((j, k) => (link[j] = k === 0 ? "first" : k === group.length - 1 ? "last" : "middle"));
  });
  return link;
}

// ---- around now

/** Today's rows against the clock: what's on, what's next, and the first row still to start (-1: none). */
export function nowAndNext(rows: AgendaRow[], now: number) {
  return {
    current: rows.find((r) => r.now && r.kind !== "logged"),
    next: rows.find((r) => r.kind !== "logged" && !r.past && !r.now && !(r.kind === "session" && r.status)),
    nowIndex: rows.findIndex((r) => r.start > now),
  };
}

/**
 * The rows that show whatever is folded: today's timeline stays short, up to 3 blocks before now (the current one
 * included) started in the last 5 hours. A marked block shows, however early it was. `split`: the first row after now.
 */
export function keptRows(rows: AgendaRow[], split: number, now: number, marked: ((r: AgendaRow) => boolean) | null): Set<number> {
  const before = rows.map((r, i) => ({ r, i })).slice(0, split).filter(({ r }) => r.now || r.start >= now - 5 * 60);
  const keep = new Set(before.slice(-3).map(({ i }) => i));
  if (marked) rows.forEach((r, i) => marked(r) && keep.add(i));
  return keep;
}

/** Focus's block: the one on now if it isn't checked in, else the next one not checked in (then the earliest block still open from earlier today). */
export const rowToFocus = (sessions: SessionRow[], now: number) => sessions.find((s) => !s.status && s.now) ?? sessions.find((s) => !s.status && s.end > now) ?? sessions.find((s) => !s.status);

/** Focus's picture of now: the row before, what's on now and the next few. Ticked blocks go. */
export function aroundNow(rows: AgendaRow[], now: number): PlannedRow[] {
  const live = rows.filter((r): r is PlannedRow => r.kind !== "logged" && !(r.kind === "session" && r.status));
  const before = live.filter((r) => r.end <= now).pop();
  return [...(before ? [before] : []), ...live.filter((r) => r.end > now).slice(0, 4)];
}

/**
 * The one row to mark (its index, -1 for none): the row picked in Today, or for a task selected in another view its
 * block on now or next. After a re-plan moved the picked block, the task's closest one.
 */
export function markedRow(rows: AgendaRow[], selected: string | null, picked: { start: number; workId?: string; eventId?: string } | null): number {
  if (!selected) return picked?.eventId === undefined ? -1 : rows.findIndex((r) => r.kind === "event" && (r.event.eventId ?? r.event.title) === picked.eventId && r.start === picked.start);
  const mine = rows.flatMap((r, i) => (r.kind !== "event" && r.workId === selected ? [i] : []));
  if (!mine.length) return -1;
  if (picked?.workId === selected) return mine.reduce((best, i) => (Math.abs(rows[i].start - picked.start) < Math.abs(rows[best].start - picked.start) ? i : best));
  return mine.find((i) => !rows[i].past && rows[i].kind === "session" && !(rows[i] as SessionRow).status) ?? mine[0];
}

// ---- texts

/** When a task is due, "" with no deadline. */
const dueText = (t: TaskProgress) => (t.deadline ? ` · due ${withTime(formatShort(t.deadline), t.deadlineTime)}` : "");

/** How far a task is: "2h of 5h · 3h left · due 12 Dec". With percentages (`way`, block-progress.ts) "40% → 60% · due 12 Dec". */
export function progressText(t: TaskProgress, way?: string): string {
  if (t.doneOn) return `finished · ${fmtLogged(t.logged)} in all`;
  if (t.estimate === null) return t.logged > 0 ? `${fmtLogged(t.logged)} so far` : "";
  if (way) return `${way}${dueText(t)}`;
  return `${fmtLogged(t.logged)} of ${fmtH(t.estimate)} · ${t.left! > 0 ? `${fmtLogged(t.left!)} left` : "estimate used up"}${dueText(t)}`;
}

/** Whether a task is past its deadline. */
export const isPastDue = (t: TaskProgress | undefined, today: string, now: number) => !!t?.deadline && duePassed(t.deadline, t.deadlineTime, today, now);

/** The rest of an event across days, on one of them: since when it goes on, or until when. */
export const otherEnd = (o: Occurrence & { span: NonNullable<Occurrence["span"]> }) => (isTail(o) ? `since ${formatShort(o.span.date)} ${toClock(o.span.start)}` : occurrenceLabel(o).replace(/^\S+–/, "until "));
