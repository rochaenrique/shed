import { addDays, daysBetweenInclusive, type ISODate } from "./dates";
import { occurrences, onItsDates } from "./repeat";
import { entry, removeEntries, viewLog, type LogEntry } from "./log";
import type { PlanInput, Work } from "./schema";
import { subtreeIds } from "./work";

/**
 * Reminders: tasks marked `reminder`, to see and tick off in Today, never
 * planned. Everything else about tasks applies (project, search, repeat,
 * start, deadline, waits for, status). The old daily checklist is reminders
 * repeating on weekdays (migrate.ts).
 *
 * - A one-off reminder is due from its start (or its deadline; with neither,
 *   from now on) until it's ticked; ticking marks the task done.
 * - A repeating one is due on each of its days, from its start (or the
 *   plan's), and stays until ticked or until the next one is due; ticking
 *   records a tick for that day (ref `check:<id>`, as the checklist did).
 * - One counted from when it's done (`repeat.fromDone`): the next one is due
 *   that many days after the last tick, late or early, so its days are read
 *   from the log and un-ticking puts the next one back. One you don't tick
 *   stays due from its day until you do; none is added on top of it.
 * - One that waits for other tasks shows up once they're done.
 * - One kept for some days (`reminder.ends`): due on each of them, and gone after its deadline, ticked or not.
 * - Its minutes come off each day it's due, like the checklist's did.
 * - A task that waits for a reminder waits for the reminder's day (and not at
 *   all once it's ticked): the planner can't know when you'll tick it.
 */

export const tickRef = (id: string) => `check:${id}`;

/** The reminders of a plan: marked ones, and anything inside a marked group. */
export function reminderIds(work: Work[]): Set<string> {
  const out = new Set<string>();
  for (const w of work) if (w.reminder) for (const id of subtreeIds(work, w.id)) out.add(id);
  return out;
}

export interface DueReminder {
  work: Work;
  /** the day it's for (a repeat's occurrence, a one-off's start); undefined: any day */
  due?: ISODate;
  /** due before `date` and still not ticked */
  late: boolean;
  minutes: number;
}

type Ticks = { done: Map<string, string>; ticks: Set<string> };

/** Does its next one count from when it's ticked, instead of staying on its dates? */
export const countsFromDone = (w: Pick<Work, "reminder" | "repeat">): boolean => !!w.reminder && !!w.repeat?.fromDone && !w.repeat.weekdays?.length;

/** Has a reminder's repeat count from when it's done (every N days only), or stay on its dates. */
export function setFromDone(w: Work, on: boolean): void {
  if (!w.reminder || !w.repeat) return;
  w.repeat = { ...onItsDates(w.repeat), ...(on && !w.repeat.weekdays?.length && { fromDone: true }) };
}

const daysOf = new WeakMap<Set<string>, Map<string, ISODate[]>>();
/** The days a reminder was ticked, in order (read once per log view: compile asks for every day). */
function tickDays(ticks: Set<string> | undefined, id: string): ISODate[] {
  if (!ticks) return [];
  let byRef = daysOf.get(ticks);
  if (!byRef) {
    byRef = new Map();
    for (const t of ticks) {
      const at = t.lastIndexOf("@");
      const list = byRef.get(t.slice(0, at));
      if (list) list.push(t.slice(at + 1));
      else byRef.set(t.slice(0, at), [t.slice(at + 1)]);
    }
    for (const list of byRef.values()) list.sort();
    daysOf.set(ticks, byRef);
  }
  return byRef.get(tickRef(id)) ?? [];
}

/**
 * A reminder counted from when it's done, with the ticks up to `until`: each time it was done (the day it was due and
 * the day it was ticked), and the day the next is due (none past its end). The first is due on its start; a tick so
 * long before the start that the next would come before it too is from an earlier round, and doesn't count.
 */
function rounds(w: Work, planStart: ISODate, ticks: Set<string> | undefined, until?: ISODate): { done: { due: ISODate; ticked: ISODate }[]; due?: ISODate } {
  const first = w.start ?? planStart;
  const done: { due: ISODate; ticked: ISODate }[] = [];
  let due = first;
  for (const t of tickDays(ticks, w.id)) {
    if (until && t > until) break;
    const next = addDays(t, w.repeat!.every);
    if (next <= first) continue;
    done.push({ due, ticked: t });
    due = next;
  }
  return { done, ...(!(w.deadline && due > w.deadline) && { due }) };
}

/** The day a repeating reminder is due next: today or later, or an earlier one still waiting to be ticked when it counts from when it's done. */
export function nextDue(w: Work, today: ISODate, planStart: ISODate, ticks?: Set<string>): ISODate | undefined {
  if (!w.repeat) return undefined;
  if (countsFromDone(w)) return rounds(w, planStart, ticks).due;
  const end = addDays(today, 400);
  return occurrences(w.repeat, w.start ?? planStart, w.deadline && w.deadline < end ? w.deadline : end).find((d) => d >= today);
}

/** The latest day on or before `date` a repeating reminder is due, and the one after it (one that stays on its dates). */
function around(w: Work, date: ISODate, planStart: ISODate): { last?: ISODate; next?: ISODate } {
  const first = w.start ?? planStart;
  if (date < first) return {};
  const end = w.deadline && w.deadline < addDays(date, 400) ? w.deadline : addDays(date, 400);
  // look back far enough for "every 10 days"
  const from = addDays(date, -Math.max(14, w.repeat!.every * 2));
  const days = occurrences(w.repeat!, first, end).filter((d) => d >= from);
  const last = [...days].reverse().find((d) => d <= date);
  return { last, next: days.find((d) => d > date) };
}

/** Whether a reminder has been ticked for the occurrence on `due` (any tick from then on counts). */
function tickedSince(view: Ticks, id: string, due: ISODate, until: ISODate): boolean {
  for (let d = due; d <= until; d = addDays(d, 1)) if (view.ticks.has(`${tickRef(id)}@${d}`)) return true;
  return false;
}

/** What's due on `date` (shown in Today), late ones included; with `withTicked` those ticked that day too, at the end. */
export function remindersOn(input: Pick<PlanInput, "work" | "horizon">, date: ISODate, view: Ticks, withTicked = false): (DueReminder & { ticked: boolean })[] {
  const out: (DueReminder & { ticked: boolean })[] = [];
  const doneIds = (ids: string[]) => ids.every((id) => isDone(input.work, id, view));
  for (const w of input.work) {
    if (!w.reminder || (w.status ?? "next") !== "next") continue;
    if (w.after?.length && !doneIds(w.after)) continue;
    // kept for some days (rough-length.ts keepFor): gone after the last
    if (w.reminder.ends && w.deadline && date > w.deadline) continue;
    const minutes = w.reminder.minutes ?? 0;
    if (countsFromDone(w)) {
      const { done, due } = rounds(w, input.horizon.start, view.ticks, date);
      if (due && due <= date) out.push({ work: w, due, late: due < date, minutes, ticked: false });
      else if (withTicked && done.at(-1)?.ticked === date) out.push({ work: w, due: done.at(-1)!.due, late: done.at(-1)!.due < date, minutes, ticked: true });
      continue;
    }
    if (w.repeat) {
      const { last } = around(w, date, input.horizon.start);
      if (!last) continue;
      const ticked = tickedSince(view, w.id, last, date);
      if (ticked && !(withTicked && view.ticks.has(`${tickRef(w.id)}@${date}`))) continue;
      out.push({ work: w, due: last, late: last < date, minutes, ticked });
      continue;
    }
    const due = w.start ?? w.deadline;
    if (due && due > date) continue;
    const doneOn = view.done.get(w.id);
    if (doneOn !== undefined && !(withTicked && doneOn === date)) continue;
    out.push({ work: w, due, late: !!due && due < date && !w.reminder.ends, minutes, ticked: doneOn !== undefined });
  }
  return out.sort((a, b) => Number(a.ticked) - Number(b.ticked) || Number(b.late) - Number(a.late) || (a.due ?? "").localeCompare(b.due ?? "") || a.work.name.localeCompare(b.work.name));
}

/** A task, or every part of a group, is out of the way: marked done, or dropped (nothing waits for that). */
function isDone(work: Work[], id: string, view: Ticks): boolean {
  if (view.done.has(id) || work.find((w) => w.id === id)?.status === "dropped") return true;
  const parts = [...subtreeIds(work, id)].filter((x) => x !== id && !work.some((w) => w.parent === x));
  return parts.length > 0 && parts.every((x) => view.done.has(x) || work.find((w) => w.id === x)?.status === "dropped");
}

/**
 * How a repeating reminder went from `from` to `today`: occurrences due and
 * ticked (a tick any day before the next one counts), and the streak of
 * ticked ones up to the latest (today's counts only once ticked). One counted
 * from when it's done is due once until it's ticked, however late; a tick so
 * late that another would have come starts the streak again.
 */
export function reminderStreak(w: Work, from: ISODate, today: ISODate, planStart: ISODate, view: Pick<Ticks, "ticks">): { due: number; ticked: number; streak: number } {
  if (!w.repeat) return { due: 0, ticked: 0, streak: 0 };
  if (countsFromDone(w)) {
    const { done, due } = rounds(w, planStart, view.ticks, today);
    const ticked = done.filter((r) => r.ticked >= from).length;
    let streak = 0;
    if (!due || due >= today)
      for (const r of [...done].reverse()) {
        streak++;
        if (r.ticked >= addDays(r.due, w.repeat.every)) break;
      }
    return { due: ticked + (due && due <= today ? 1 : 0), ticked, streak };
  }
  const first = w.start ?? planStart;
  const all = occurrences(w.repeat, first, w.deadline && w.deadline < today ? w.deadline : addDays(today, 400));
  const okAt = (i: number) => tickedSince({ ticks: view.ticks, done: new Map() }, w.id, all[i], all[i + 1] ? addDays(all[i + 1], -1) : today);
  let due = 0;
  let ticked = 0;
  let last = -1;
  all.forEach((d, i) => {
    if (d > today) return;
    last = i;
    if (d < from) return;
    due++;
    if (okAt(i)) ticked++;
  });
  let streak = 0;
  for (let i = last; i >= 0; i--) {
    if (okAt(i)) streak++;
    else if (i === last && all[i] === today) continue;
    else break;
  }
  return { due, ticked, streak };
}

/**
 * Minutes of reminders due on `date` (their own day only, not carried over): they come off that day. One counted from
 * when it's done takes them on the day it was ticked; the next one is counted on its day, or on `today` when it's
 * late, and those after it from there, as if each were ticked on its day.
 */
export function reminderMinutes(work: Work[], date: ISODate, planStart: ISODate, ticks?: Set<string>, today?: ISODate): number {
  let m = 0;
  for (const w of work) {
    if (!w.reminder?.minutes || (w.status ?? "next") !== "next") continue;
    if (countsFromDone(w)) {
      // asked for every day of the plan: the last tick alone says when the next is due
      const [first, every, days] = [w.start ?? planStart, w.repeat!.every, tickDays(ticks, w.id)];
      const after = days.length ? addDays(days.at(-1)!, every) : first;
      const due = after > first ? after : first;
      const next = today && due < today ? today : due;
      const comes = !(w.deadline && due > w.deadline) && date >= next && (date === next || !w.deadline || date <= w.deadline) && (daysBetweenInclusive(next, date) - 1) % every === 0;
      if (comes || (days.includes(date) && addDays(date, every) > first)) m += w.reminder.minutes;
    } else if (w.repeat) {
      if (around(w, date, planStart).last === date) m += w.reminder.minutes;
    } else if ((w.start ?? w.deadline) === date) m += w.reminder.minutes;
  }
  return m;
}

/**
 * The plan as the planner sees it: reminders leave no work, and a task
 * waiting for one waits for its day instead (nothing once it's ticked). A
 * repeating one holds nothing up, on its dates or counted from when it's done.
 */
export function withoutReminders<T extends Pick<PlanInput, "work">>(input: T, done: Map<string, string> | undefined): T {
  const rem = reminderIds(input.work);
  if (!rem.size) return input;
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const work = input.work.map((w) => {
    // a reminder's own "waits for" only decides when it shows
    if (rem.has(w.id)) return w.after ? (({ after: _a, ...rest }) => (void _a, rest as Work))(w) : w;
    if (!w.after?.some((a) => rem.has(a))) return w;
    let start = w.start;
    for (const a of w.after.filter((x) => rem.has(x))) {
      const r = byId.get(a);
      if (!r || done?.has(a) || r.repeat) continue;
      const day = r.start ?? r.deadline;
      if (day && (!start || day > start)) start = day;
    }
    const after = w.after.filter((a) => !rem.has(a));
    const next: Work = { ...w, ...(start && { start }) };
    if (after.length) next.after = after;
    else delete next.after;
    return next;
  });
  return { ...input, work };
}

/** Reminders that repeat on weekdays (what the daily checklist was), for the weekly views. */
export function weekdayReminders(work: Work[]): Work[] {
  return work.filter((w) => w.reminder && w.repeat?.weekdays?.length);
}

/** Adds a reminder repeating on `weekdays` (no project); returns its id. */
export function addWeekdayReminder(d: Pick<PlanInput, "work">, id: string, name: string, weekdays: number[], minutes = 0): string {
  d.work.push({ id, name, color: "#a3a3a3", demand: { kind: "fixed", hours: 0 }, reminder: minutes ? { minutes } : {}, repeat: { every: 7, window: 0, weekdays } });
  return id;
}

/** Whether a reminder is done for `date`: a repeating one ticked that day, a one-off marked done. */
export function doneToday(w: Work, date: ISODate, view: Ticks): boolean {
  return w.repeat ? view.ticks.has(`${tickRef(w.id)}@${date}`) : view.done.has(w.id);
}

/**
 * The log change that marks a reminder done for `date`, or takes that back: a repeating one is ticked
 * for the day (it comes back on its next day), a one-off is marked done.
 */
export function toggleDoneToday(log: LogEntry[], w: Work, date: ISODate): LogEntry[] {
  const v = viewLog(log);
  if (w.repeat) {
    const ref = tickRef(w.id);
    return doneToday(w, date, v) ? removeEntries(log, (e) => e.kind === "tick" && e.ref === ref && e.date === date) : [entry({ kind: "tick", ref, date })];
  }
  return v.done.has(w.id) ? removeEntries(log, (e) => e.kind === "done" && e.workId === w.id) : [entry({ kind: "done", workId: w.id, date })];
}
