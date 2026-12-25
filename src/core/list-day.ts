import { formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "./dates";
import { dueKey, dueMinute, duePassed, withTime } from "./due-time";
import { viewLog, type LogEntry } from "./log";
import { fmtH, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { flattenDeps, inherited } from "./work";

/**
 * A List day's tasks in an order, and "I have 30m" (docs/list-days-plan.md §2, §3). Both use one order, "best next": what must be
 * done that day for its deadline; what you put on top; what can be finished in the time; priority; the earlier deadline;
 * what more tasks wait for; the plan's own order. Each only breaks a tie of the ones before. Read from the plan as it
 * is: ordering a day never plans it again.
 */
export type ListSort = "best" | "priority" | "deadline";
export const LIST_SORTS: { id: ListSort; label: string }[] = [
  { id: "best", label: "Best next" },
  { id: "priority", label: "Priority" },
  { id: "deadline", label: "Deadline" },
];

export interface DayTask {
  workId: string;
  bucketIndex: number;
  name: string;
  label: string;
  color: string;
  /** planned that day, what's done of it included */
  hours: number;
  /** logged that day */
  done: number;
  /** still planned that day */
  left: number;
  /** what the whole task still needs, that day's part included; null: it has no end (elastic) */
  taskLeft: number | null;
  /** logged on it, all days */
  logged: number;
  /** its length, and how far the plan has it before that day's part and after it, in hours; none without a length */
  way?: { from: number; to: number; of: number };
  /** nobody knows how long it takes: its hours are a guess (rough-length.ts) */
  noLength?: true;
  /** nothing of it is planned after that day: this is its last part */
  last: boolean;
  /** you set it at this time */
  at?: number;
  /** due that day at this time, not yet passed */
  by?: number;
  /** needed that day for its deadline (or one of what waits for it) */
  must: boolean;
  essential: boolean;
  priority: number;
  deadline: ISODate | null;
  deadlineTime?: string;
  /** tasks that wait for it, and for those */
  unblocks: number;
  /** what it waits for, not finished yet */
  waits: string[];
  /** its place among those you put on top, null when you didn't */
  put: number | null;
  /** you skipped it for now */
  skipped: boolean;
  /** finished that day */
  finished: boolean;
}

const EPS = 1e-6;
const dayWords = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;

/** Every open task the plan has, as a day of it sees them. */
export function dayTasks(input: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number | null): DayTask[] {
  if (!sched) return [];
  const v = viewLog(log);
  const di = sched.days.findIndex((d) => d.date === date);
  const day = sched.days[di];
  const [logged, today] = [new Map<string, number>(), new Map<string, number>()];
  for (const a of v.actuals) {
    logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
    if (a.date === date) today.set(a.workId, (today.get(a.workId) ?? 0) + a.hours);
  }
  const demand = new Map(sched.buckets.map((b) => [b.id, b]));
  const finished = (id: string) => v.done.has(id) || (demand.get(id)?.mode === "fixed" && (logged.get(id) ?? 0) >= demand.get(id)!.demand - 1e-9);
  const { edges } = flattenDeps(input.work);
  const [preds, succs] = [new Map<string, string[]>(), new Map<string, string[]>()];
  for (const e of edges) {
    if (!finished(e.pred)) preds.set(e.succ, [...(preds.get(e.succ) ?? []), e.pred]);
    if (!finished(e.succ)) succs.set(e.pred, [...(succs.get(e.pred) ?? []), e.succ]);
  }
  const waitFor = (id: string) => {
    const seen = new Set<string>();
    const go = (x: string) => (succs.get(x) ?? []).forEach((s) => !seen.has(s) && (seen.add(s), go(s)));
    go(id);
    return seen.size;
  };
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const order = input.dayOrders?.find((o) => o.date === date);
  return sched.buckets.map((b, bi): DayTask => {
    const item = day?.list?.find((x) => x.bucketIndex === bi);
    const done = today.get(b.id) ?? 0;
    const hours = di < 0 ? 0 : sched.alloc[bi][di];
    const over = v.done.has(b.id);
    const own = inherited(input.work, b.id, false, byId);
    const fixed = b.mode === "fixed";
    const by = item?.by !== undefined && (minute === null || item.by > minute) ? item.by : undefined;
    const got = logged.get(b.id) ?? 0;
    const left = over ? 0 : Math.max(0, hours - done);
    // a day ahead starts where the ones before it end: what is left once it and those after it are done is unpaid
    const ahead = minute === null ? b.demand - b.shortfall - sched.alloc[bi].slice(di + 1).reduce((s, h) => s + h, 0) - left : 0;
    const from = Math.max(got, ahead);
    const put = order?.first.indexOf(b.id) ?? -1;
    return {
      workId: b.id,
      bucketIndex: bi,
      name: b.name,
      label: b.label,
      color: b.color,
      hours,
      done,
      left,
      logged: got,
      ...(fixed && b.demand > EPS && !byId.get(b.id)?.noLength && di >= 0 && { way: { from, to: from + left, of: b.demand } }),
      taskLeft: over ? 0 : fixed ? Math.max(0, b.demand - got) : null,
      last: fixed && !sched.alloc[bi].slice(di + 1).some((h) => h > EPS) && b.shortfall < 0.25,
      ...(item?.at !== undefined && { at: item.at }),
      ...(by !== undefined && { by }),
      ...(byId.get(b.id)?.noLength && { noLength: true as const }),
      must: !!item?.must || by !== undefined || (fixed && b.deadline === date),
      essential: b.essential,
      priority: own.priority ?? 1,
      deadline: fixed && b.deadline < sched.days.at(-1)!.date ? b.deadline : (own.deadline ?? null),
      ...(b.deadlineTime && { deadlineTime: b.deadlineTime }),
      unblocks: waitFor(b.id),
      waits: preds.get(b.id) ?? [],
      put: put >= 0 ? put : null,
      skipped: !!order?.last?.includes(b.id),
      finished: v.done.get(b.id) === date,
    };
  });
}

/** Can it be finished in this long (without one: in what the day gives it)? */
const finishable = (t: DayTask, hours: number | null) => !t.noLength && t.taskLeft !== null && t.taskLeft > EPS && t.taskLeft <= (hours ?? t.left) + EPS;
const dueAt = (t: DayTask) => (t.deadline ? dueKey(t.deadline, t.deadlineTime) : "9999");

/** The rules of "best next", in order; each gives a task's number, lower first, and what it says when it decides. */
const RULES: { key: "must" | "put" | "finish" | "essential" | "priority" | "deadline" | "unblocks" | "plan"; of: (t: DayTask, hours: number | null) => number | string; why: (t: DayTask) => string }[] = [
  { key: "must", of: (t) => (t.must ? 0 : 1), why: (t) => (t.by !== undefined ? `due today at ${withTime("", t.deadlineTime).trim()}` : t.deadline ? `needed today for ${withTime(dayWords(t.deadline), t.deadlineTime)}` : "needed today for what waits for it") },
  { key: "put", of: (t) => t.put ?? Infinity, why: () => "you put it on top" },
  { key: "finish", of: (t, h) => (finishable(t, h) ? 0 : 1), why: () => "can be finished in that time" },
  { key: "essential", of: (t) => (t.essential ? 0 : 1), why: () => "a must-do" },
  { key: "priority", of: (t) => -t.priority, why: () => "the highest priority" },
  { key: "deadline", of: dueAt, why: (t) => (t.deadline ? `due first, ${withTime(dayWords(t.deadline), t.deadlineTime)}` : "next in the plan") },
  { key: "unblocks", of: (t) => -t.unblocks, why: (t) => `${t.unblocks} ${t.unblocks === 1 ? "task waits" : "tasks wait"} for it` },
  { key: "plan", of: (t) => t.bucketIndex, why: () => "next in the plan" },
];
const less = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);

export function bestFirst(hours: number | null = null, first: ("priority" | "deadline")[] = []): (a: DayTask, b: DayTask) => number {
  const lead = first.flatMap((k) => RULES.filter((r) => r.key === k || (k === "priority" && r.key === "essential")));
  const rules = [...lead, ...RULES.filter((r) => !lead.includes(r))];
  return (a, b) => {
    if (a.skipped !== b.skipped) return a.skipped ? 1 : -1;
    for (const r of rules) {
      const c = less(r.of(a, hours), r.of(b, hours));
      if (c) return c;
    }
    return 0;
  };
}

/** Why the first of these comes before the second (or, alone, what speaks for it). */
export function whyFirst(a: DayTask, b: DayTask | undefined, hours: number | null = null): string {
  const says = (r: (typeof RULES)[number]) => (r.key === "finish" && hours === null ? "can be finished today" : r.why(a));
  if (b && !b.skipped) return says(RULES.find((r) => less(r.of(a, hours), r.of(b, hours)) < 0) ?? RULES.at(-1)!);
  const yes: Partial<Record<(typeof RULES)[number]["key"], boolean>> = { must: a.must, put: a.put !== null, finish: finishable(a, hours), essential: a.essential, deadline: !!a.deadline, unblocks: a.unblocks > 0 };
  return says(RULES.find((r) => yes[r.key]) ?? RULES.at(-1)!);
}

/** The same order, with nothing above what it waits for. */
function afterWaits(list: DayTask[]): DayTask[] {
  const here = new Set(list.map((t) => t.workId));
  const out: DayTask[] = [];
  const placed = new Set<string>();
  let left = list;
  while (left.length) {
    const i = left.findIndex((t) => t.waits.every((w) => !here.has(w) || placed.has(w)));
    const next = left[Math.max(0, i)];
    out.push(next);
    placed.add(next.workId);
    left = left.filter((t) => t !== next);
  }
  return out;
}

export interface DayList {
  /** to do, in order; one that waits for another of them comes after it */
  rows: (DayTask & { /** why the first is first */ why?: string })[];
  /** on the day, but waiting for something that isn't: what for, by id */
  waiting: DayTask[];
  /** its part for the day is done, or it's finished */
  done: DayTask[];
}

/** A List day's list. What you dragged stays exactly where you put it, then the sort. */
export function dayRows(input: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number | null, sort: ListSort = "best"): DayList {
  const all = dayTasks(input, sched, log, date, minute);
  const open = all.filter((t) => t.left > EPS);
  const here = new Set(open.map((t) => t.workId));
  // waits for something that isn't on the day (or that waits itself)
  const stuck = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of open)
      if (!stuck.has(t.workId) && t.waits.some((w) => !here.has(w) || stuck.has(w))) {
        stuck.add(t.workId);
        grew = true;
      }
  }
  const by = bestFirst(null, sort === "best" ? [] : [sort]);
  const free = open.filter((t) => !stuck.has(t.workId));
  const rows: DayList["rows"] = afterWaits([...free.filter((t) => t.put !== null && !t.skipped).sort((a, b) => a.put! - b.put!), ...free.filter((t) => t.put === null || t.skipped).sort(by)]);
  if (rows.length) rows[0] = { ...rows[0], why: whyFirst(rows[0], rows[1]) };
  return { rows, waiting: open.filter((t) => stuck.has(t.workId)).sort(by), done: all.filter((t) => t.finished || (t.left <= EPS && t.done > EPS)) };
}

export interface Offer {
  task: DayTask;
  /** how long to work on it */
  hours: number;
  /** why it is this one */
  why: string;
  /** it doesn't fit the time: how long it needs at least */
  needs?: number;
  /** not on the day's list */
  extra: boolean;
}

/** The shortest a task may be worked on: its minimum session, or all that is left of it. */
export function shortest(input: PlanInput, t: DayTask): number {
  const w = inherited(input.work, t.workId);
  const least = Math.max(w.minSession ?? input.modifiers.minSession, w.sitting?.min ?? 0);
  return t.taskLeft === null ? least : Math.min(least, t.taskLeft);
}

/**
 * "I have 30m": what to do in that time, best first, up to three. From the day's list; when nothing on it is ready, from
 * the days after. A longer task is offered for the time there is if it can be split that short. When nothing fits, the shortest one.
 */
export function offers(input: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number, hours: number, max = 3): Offer[] {
  const status = new Map(input.work.map((w) => [w.id, inherited(input.work, w.id).status ?? "next"]));
  const all = dayTasks(input, sched, log, date, minute).filter(
    (t) => (t.taskLeft === null ? t.left > EPS : t.taskLeft > EPS) && !t.waits.length && (status.get(t.workId) ?? "next") === "next" && sched!.buckets[t.bucketIndex].from <= date && !sched!.buckets[t.bucketIndex].summed,
  );
  // one you set at a time is for that time
  const now = all.filter((t) => t.at === undefined || t.at <= minute + 15);
  const here = now.filter((t) => t.left > EPS);
  const pool = here.length ? here : now.filter((t) => !t.deadline || !duePassed(t.deadline, t.deadlineTime, date, minute));
  if (!pool.length) return [];
  const extra = !here.length;
  const fits = pool.filter((t) => shortest(input, t) <= hours + EPS).sort(bestFirst(hours));
  if (!fits.length) {
    const t = [...pool].sort((a, b) => shortest(input, a) - shortest(input, b) || bestFirst(hours)(a, b))[0];
    const needs = shortest(input, t);
    return [{ task: t, hours: needs, needs, why: `the shortest there is: it needs ${fmtH(needs)}`, extra }];
  }
  return fits.slice(0, max).map((t, i) => ({ task: t, hours: t.taskLeft === null ? hours : Math.min(hours, t.taskLeft), why: whyFirst(t, fits[i + 1], hours), extra }));
}

/** What to do next when the list is empty: ready tasks of the days after, best first. */
export function extraTasks(input: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number, max = 3): DayTask[] {
  const status = new Map(input.work.map((w) => [w.id, inherited(input.work, w.id).status ?? "next"]));
  return dayTasks(input, sched, log, date, minute)
    .filter((t) => t.left <= EPS && t.taskLeft !== null && t.taskLeft > EPS && !t.waits.length && (status.get(t.workId) ?? "next") === "next" && !sched!.buckets[t.bucketIndex].summed && !(t.deadline && duePassed(t.deadline, t.deadlineTime, date, minute)))
    .sort(bestFirst())
    .slice(0, max);
}

/** The time until something with a time begins (an event, a task you set): what "I have…" offers on a Timeline day. Null: nothing ahead. */
export function untilNext(starts: number[], minute: number): number | null {
  const next = starts.filter((s) => s > minute).sort((a, b) => a - b)[0];
  return next === undefined ? null : (next - minute) / 60;
}

/** A row put at another place of the day's list: the order kept is the rows down to it, and the rest stays sorted. Null: it can't go there. */
export function moveRow(rows: DayTask[], id: string, to: number, was: string[]): string[] | null {
  const from = rows.findIndex((t) => t.workId === id);
  if (from < 0) return null;
  const at = Math.max(0, Math.min(rows.length - 1, to));
  const next = rows.filter((t) => t.workId !== id);
  next.splice(at, 0, rows[from]);
  const place = new Map(next.map((t, i) => [t.workId, i]));
  if (at === from || next.some((t, i) => t.waits.some((w) => (place.get(w) ?? -1) > i))) return null;
  const kept = Math.max(at, from < at ? at : -1, ...was.map((x) => place.get(x) ?? -1));
  return next.slice(0, kept + 1).map((t) => t.workId);
}

/** Minutes of a day a deadline with a time leaves, for "due at 14:00". */
export const dueToday = (t: Pick<DayTask, "deadline" | "deadlineTime">, date: ISODate) => (t.deadline === date && t.deadlineTime ? dueMinute(t.deadlineTime) : null);
