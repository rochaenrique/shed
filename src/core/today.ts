import { flattenDeps } from "./work";
import type { ISODate } from "./dates";
import { toClock, toMinutes, withCommutes, type Occurrence } from "./events";
import { viewLog, type LogEntry, type LogView } from "./log";
import { dueKey, dueMinute, duePassed } from "./due-time";
import { overdueWork } from "./review";
import type { Session } from "./layout";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";

/**
 * What one day looks like from Today (TODO R4.2): the timeline with what's
 * done, what's now and what's next; time left per task; what was finished;
 * tasks that used up their estimate; and how far behind the plan the day is.
 * A pure read of plan, schedule and log.
 */
export type RowStatus = "done" | "partial" | "skipped" | undefined;

export type AgendaRow =
  | { kind: "event"; start: number; end: number; event: Occurrence; past: boolean; now: boolean }
  | {
      kind: "session";
      start: number;
      end: number;
      workId: string;
      bucketIndex: number;
      /** check-in on this block, if any */
      status: RowStatus;
      logged?: number;
      pinned: boolean;
      /** no room left in the day's free time: placed after everything else */
      outside: boolean;
      /** a time you set that falls on an event (its title) */
      overlaps?: string;
      /** the planned blocks behind a row merged from several (mergeSessions) */
      parts?: { start: number; end: number }[];
      past: boolean;
      now: boolean;
    }
  /** time logged on something the plan didn't have here */
  | { kind: "logged"; start: number; end: number; workId: string; name: string; color: string; hours: number; past: boolean; now: boolean };

export interface TaskProgress {
  workId: string;
  name: string;
  color: string;
  /** hours the task needs in total (fixed work), null for elastic work */
  estimate: number | null;
  /** hours logged on it, all days */
  logged: number;
  /** estimate − logged, never below 0 */
  left: number | null;
  /** planned for this day */
  today: number;
  deadline: ISODate | null;
  /** its time of day, when the plan keeps to one */
  deadlineTime?: string;
  doneOn: ISODate | null;
}

export interface DayOverview {
  /** hours planned for the day (work only) */
  planned: number;
  /** hours checked in for the day */
  done: number;
  /** planned blocks still ahead (not checked in, ending after now) */
  ahead: number;
  rows: AgendaRow[];
  tasks: TaskProgress[];
  /** tasks whose logged time reached the estimate without being marked done */
  overrun: TaskProgress[];
  finishedToday: TaskProgress[];
  /** blocks ticked before they were over (log.ts `free`): their time went back to the day; `block` is where it was planned */
  early: { workId: string; block: string; hours: number; outcome: "done" | "partial" | "skipped"; name: string }[];
  /** blocks skipped and gone from the day (skip.ts); `next`: when the task is planned next */
  skipped: { workId: string; name: string; start: number; end: number; next: { date: ISODate; start: number } | null }[];
  /** what the day lost against the plan; null when nothing (or when the plan already re-planned from now) */
  behind: { hours: number; unchecked: number; skipped: number; unplanned: number } | null;
}

/** A task's first block still ahead, from a minute of a day on. */
function nextBlock(sched: Schedule | null, workId: string, date: ISODate, minute: number): { date: ISODate; start: number } | null {
  for (const d of sched?.days ?? []) {
    if (d.date < date) continue;
    for (const s of d.sessions) {
      const start = Math.round(s.start * 60);
      if (sched!.buckets[s.bucketIndex].id === workId && !s.done && (d.date > date || start >= minute)) return { date: d.date, start };
    }
  }
  return null;
}

/** The first event (not a commute to it) a block at [a, b) runs into. */
function overlapping(occ: Occurrence[], a: number, b: number): string | undefined {
  return occ.find((o) => !o.commute && o.freeFrom === undefined && a < o.end && b > o.start)?.title;
}

/**
 * Back-to-back blocks of one task as one row (the agenda's): the same check-in state, one ending where the
 * next starts. `parts` keeps the planned blocks, so a check-in or a move still acts on each.
 * `pinsApart`: a pinned block and one shed placed stay two (the Week, where a block is dragged whole).
 */
export function mergeSessions(rows: AgendaRow[], pinsApart = false): AgendaRow[] {
  const out: AgendaRow[] = [];
  // the last session row of each task, in `out`
  const last = new Map<string, number>();
  for (const r of rows) {
    if (r.kind !== "session") {
      out.push(r);
      continue;
    }
    const i = last.get(r.workId);
    const p = i === undefined ? undefined : (out[i] as Extract<AgendaRow, { kind: "session" }>);
    if (p && p.end === r.start && p.status === r.status && p.outside === r.outside && !(pinsApart && p.pinned !== r.pinned)) {
      out[i!] = {
        ...p,
        end: r.end,
        pinned: p.pinned || r.pinned,
        past: r.past,
        now: p.now || r.now,
        ...((p.overlaps ?? r.overlaps) && { overlaps: p.overlaps ?? r.overlaps }),
        ...((p.logged !== undefined || r.logged !== undefined) && { logged: (p.logged ?? 0) + (r.logged ?? 0) }),
        parts: [...(p.parts ?? [{ start: p.start, end: p.end }]), { start: r.start, end: r.end }],
      };
    } else {
      last.set(r.workId, out.length);
      out.push(r);
    }
  }
  return out;
}

/** A planned block's check-in: its state, and the entry behind it (one ticked early held no time: a block planned now at its old start isn't it). */
function checkinOf(v: LogView, workId: string, date: ISODate, s: Session) {
  const ci0 = v.checkins.get(`${workId}|${date}|${toClock(Math.round(s.start * 60))}`);
  const ci = ci0?.free ? undefined : ci0;
  return { ci, status: (s.done ? (ci?.outcome ?? "done") : ci?.outcome) as RowStatus };
}

export type SessionRow = Extract<AgendaRow, { kind: "session" }>;

/** A day's planned blocks as the Week draws them: back-to-back ones of a task as one, like the agenda's. */
export function daySessions(sched: Schedule, v: LogView, day: Schedule["days"][number], pinsApart = true): SessionRow[] {
  const rows = day.sessions.map((s): SessionRow => {
    const workId = sched.buckets[s.bucketIndex].id;
    return { kind: "session", start: Math.round(s.start * 60), end: Math.round((s.start + s.duration) * 60), workId, bucketIndex: s.bucketIndex, status: checkinOf(v, workId, day.date, s).status, pinned: !!s.pinned, outside: !!s.outside, past: false, now: false };
  });
  rows.sort((a, b) => a.start - b.start);
  return mergeSessions(rows, pinsApart) as SessionRow[];
}

/** The planned blocks a row stands for: its own, or those it was merged from. */
export const partsOf = (r: { start: number; end: number; parts?: { start: number; end: number }[] }) => r.parts ?? [{ start: r.start, end: r.end }];

/** Minutes spent shared over a merged row's blocks in order: whole ones done, then the partly done, the rest skipped. */
export function shareMinutes(parts: { start: number; end: number }[], minutes: number) {
  let left = minutes;
  return parts.map((p, i) => {
    // the last takes what's over
    const spent = i === parts.length - 1 ? left : Math.min(left, p.end - p.start);
    left -= spent;
    return { ...p, hours: Math.round((spent / 60) * 4) / 4 };
  });
}

/** `now`: minutes since midnight when `date` is today, else null (a past day is all past, a future one all ahead). */
/**
 * Work that happens during something else: an event you work during, or a commute with time to
 * work. For each row, the index of the event row it happens during (two things at once), or null.
 */
export function duringHosts(rows: AgendaRow[]): (number | null)[] {
  const hosts = rows.flatMap((r, i) =>
    r.kind === "event" && (r.event.freeFrom !== undefined || r.event.commute?.work) ? [{ i, from: Math.max(r.start, r.event.freeFrom ?? r.start), to: r.end }] : [],
  );
  // any overlap: a block may start before the event and run through it
  return rows.map((r) => (r.kind === "event" ? null : (hosts.find((h) => r.start < h.to && r.end > h.from)?.i ?? null)));
}

export function dayOverview(input: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, now: number | null, today: ISODate): DayOverview {
  const v = viewLog(log);
  const day = sched?.days.find((d) => d.date === date) ?? null;
  const di = sched?.days.findIndex((d) => d.date === date) ?? -1;
  const nowMin = date < today ? 24 * 60 : date > today ? -1 : (now ?? 0);
  const when = (a: number, b: number) => ({ past: b <= nowMin, now: a <= nowMin && nowMin < b });

  const rows: AgendaRow[] = [];
  // a cleared time range (no work then) shows like busy time, without event actions
  const cleared: Occurrence[] = (input.slots ?? [])
    .filter((x) => x.date === date && x.kind === "clear")
    .map((x) => ({ eventId: "", date, title: "No work", category: "off", start: toMinutes(x.start), end: toMinutes(x.end), before: 0, after: 0 }));
  const occ = [...withCommutes(input, date), ...cleared].sort((x, y) => x.start - y.start);
  for (const e of occ) rows.push({ kind: "event", start: e.start, end: e.end, event: e, ...when(e.start, e.end) });
  const sessionKeys = new Set<string>();
  for (const s of day?.sessions ?? []) {
    const b = sched!.buckets[s.bucketIndex];
    const a = Math.round(s.start * 60);
    const z = Math.round((s.start + s.duration) * 60);
    const key = `${b.id}|${toClock(a)}`;
    sessionKeys.add(key);
    const { ci, status } = checkinOf(v, b.id, date, s);
    rows.push({
      kind: "session",
      start: a,
      end: z,
      workId: b.id,
      bucketIndex: s.bucketIndex,
      status,
      ...(ci && { logged: ci.hours }),
      pinned: !!s.pinned,
      outside: !!s.outside,
      ...(s.pinned && overlapping(occ, a, z) && { overlaps: overlapping(occ, a, z) }),
      ...when(a, z),
    });
  }
  // check-ins at a time with no matching block: work done outside the plan
  const nameOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.name ?? input.work.find((w) => w.id === id)?.name ?? id;
  const colorOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.color ?? input.work.find((w) => w.id === id)?.color ?? "#888888";
  for (const c of v.checkins.values()) {
    if (c.date !== date || c.free || !/^\d\d:\d\d$/.test(c.block) || c.hours <= 0 || sessionKeys.has(`${c.workId}|${c.block}`)) continue;
    const a = toMinutes(c.block);
    const z = a + Math.round(c.hours * 60);
    rows.push({ kind: "logged", start: a, end: z, workId: c.workId, name: nameOf(c.workId), color: colorOf(c.workId), hours: c.hours, ...when(a, z) });
  }
  rows.sort((x, y) => x.start - y.start || (x.kind === "event" ? -1 : 1));

  const sessions = rows.filter((r): r is Extract<AgendaRow, { kind: "session" }> => r.kind === "session");
  const unplanned = rows.filter((r): r is Extract<AgendaRow, { kind: "logged" }> => r.kind === "logged");
  const doneHours = v.actuals.filter((a) => a.date === date).reduce((s, a) => s + a.hours, 0);
  const planned = sessions.reduce((s, x) => s + (x.end - x.start) / 60, 0);
  const ahead = sessions.filter((s) => !s.status && !s.past).reduce((s, x) => s + (x.end - x.start) / 60, 0);

  // ticked before their block was over: counted, at no time of the day
  const early = [...v.checkins.values()]
    .filter((c) => c.date === date && c.free)
    .map((c) => ({ workId: c.workId, block: c.block, hours: c.hours, outcome: c.outcome ?? "done", name: nameOf(c.workId) }))
    .sort((x, y) => x.block.localeCompare(y.block));
  const skipped = [...v.checkins.values()]
    .filter((c) => c.date === date && c.outcome === "skipped" && c.until && !sessionKeys.has(`${c.workId}|${c.block}`))
    .map((c) => ({ workId: c.workId, name: nameOf(c.workId), start: toMinutes(c.block), end: toMinutes(c.until!), next: nextBlock(sched, c.workId, date, nowMin) }))
    .sort((x, y) => x.start - y.start);
  // per task: everything on today's agenda and what got finished today
  const ids = new Set([...sessions.map((s) => s.workId), ...unplanned.map((u) => u.workId), ...early.map((e) => e.workId), ...[...v.done].filter(([, d]) => d === date).map(([id]) => id)]);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const tasks: TaskProgress[] = [...ids].map((id) => {
    const bi = sched?.buckets.findIndex((b) => b.id === id) ?? -1;
    const b = bi >= 0 ? sched!.buckets[bi] : null;
    const doneOn = v.done.get(id) ?? null;
    // a done task's estimate is what was logged (compile sets it so)
    const estimate = b && b.mode === "fixed" ? b.demand : null;
    const l = logged.get(id) ?? 0;
    return {
      workId: id,
      name: nameOf(id),
      color: colorOf(id),
      estimate,
      logged: l,
      left: estimate === null ? null : Math.max(0, estimate - l),
      today: b && di >= 0 ? sched!.alloc[bi][di] : 0,
      deadline: b && b.mode === "fixed" ? b.deadline : null,
      ...(b?.mode === "fixed" && b.deadlineTime && { deadlineTime: b.deadlineTime }),
      doneOn,
    };
  });

  let behind: DayOverview["behind"] = null;
  if (date === today && input.replanFrom !== today) {
    const unchecked = sessions.filter((s) => s.past && !s.status).reduce((s, x) => s + (x.end - x.start) / 60, 0);
    const notDone = sessions.filter((s) => s.status === "skipped" || s.status === "partial").reduce((s, x) => s + Math.max(0, (x.end - x.start) / 60 - (x.logged ?? 0)), 0);
    const off = unplanned.reduce((s, u) => s + u.hours, 0);
    const hours = unchecked + notDone + off;
    if (hours >= 0.25) behind = { hours, unchecked, skipped: notDone, unplanned: off };
  }

  return {
    planned,
    done: doneHours,
    ahead,
    rows,
    tasks: tasks.sort((a, b) => b.today - a.today || a.name.localeCompare(b.name)),
    overrun: tasks.filter((t) => !t.doneOn && t.estimate !== null && t.estimate > 0 && t.logged >= t.estimate - 1e-6),
    finishedToday: tasks.filter((t) => t.doneOn === date),
    early,
    skipped,
    behind,
  };
}

export interface MissedTask {
  workId: string;
  name: string;
  /** hours planned on earlier days that weren't done (not checked in, skipped, or only partly) */
  hours: number;
  dates: ISODate[];
  /** the missed hours per day (to tick them as done, or skip them) */
  perDate?: { date: ISODate; hours: number }[];
}

/**
 * What the accepted plan had on the last days before today that the log
 * doesn't show (TODO: the plan re-plans from today on its own). Those days
 * are settled to the log, so the time is already back in the plan from
 * today; this is the list to tick ("I did it") or skip.
 */
export function missedFromAccepted(input: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, days = 7): MissedTask[] {
  const v = viewLog(log);
  if (!v.accepted) return [];
  const from = [input.horizon.start, v.accepted.from, addDaysISO(today, -days)].sort().pop()!;
  const planned = new Map<string, number>();
  for (const a of v.accepted.alloc) if (a.date >= from && a.date < today) planned.set(`${a.workId}|${a.date}`, (planned.get(`${a.workId}|${a.date}`) ?? 0) + a.hours);
  const logged = new Map<string, number>();
  const settledDay = new Set<string>();
  for (const c of v.checkins.values()) {
    // a skipped block is answered already: its time was planned for later then
    const skipped = c.outcome === "skipped" && c.until ? (toMinutes(c.until) - toMinutes(c.block)) / 60 : 0;
    logged.set(`${c.workId}|${c.date}`, (logged.get(`${c.workId}|${c.date}`) ?? 0) + c.hours + skipped);
    if (c.block === "day") settledDay.add(`${c.workId}|${c.date}`);
  }
  const names = new Map<string, string>([...input.work.map((w) => [w.id, w.name] as [string, string]), ...(sched?.buckets ?? []).map((b) => [b.id, b.name] as [string, string])]);
  const byTask = new Map<string, MissedTask>();
  for (const [key, hours] of planned) {
    const [workId, date] = key.split("|");
    if (v.done.has(workId) || settledDay.has(key) || !names.has(workId)) continue;
    const short = hours - (logged.get(key) ?? 0);
    if (short < 0.25 - 1e-9) continue;
    const m = byTask.get(workId) ?? { workId, name: names.get(workId)!, hours: 0, dates: [], perDate: [] };
    m.hours += short;
    m.dates.push(date);
    m.perDate!.push({ date, hours: short });
    byTask.set(workId, m);
  }
  for (const m of byTask.values()) {
    m.dates.sort();
    m.perDate!.sort((a, b) => a.date.localeCompare(b.date));
  }
  return [...byTask.values()].sort((a, b) => b.hours - a.hours);
}

/**
 * Hours the plan leaves free from `today` to its end: on each day, the time available that no task got
 * (a day planned past its free time counts none, not less). The status bar's "free", beside "more than
 * you have": room for missed work, or for more.
 */
export function freeHours(sched: Schedule | null, today: ISODate, to = "9999-12-31"): number {
  if (!sched) return 0;
  return sched.days.filter((d) => d.date >= today && d.date <= to && !d.frozen).reduce((s, d) => s + Math.max(0, d.capacity - d.allocated), 0);
}

/** Hours a day has before a time of it. */
export function hoursBefore(day: Schedule["days"][number], time: string): number {
  const len = (to: number) => day.windows.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, to) - a), 0);
  return len(1440) ? Math.min(day.capacity, len(dueMinute(time)) / 60) : 0;
}

export interface TightDate {
  /** the work due by this day is what's tight */
  date: ISODate;
  /** by this time of it, when that is what's tight (a deadline with a time) */
  time?: string;
  /** how much more work due by then could still fit, at most (it ignores start dates, max per day and order) */
  room: number;
}

/** A date is tight with less room than this before it, or than this share of the time until then. */
const TIGHT_HOURS = 5;
const TIGHT_SHARE = 0.1;

/**
 * The deadline with the least room left, when that is little (the status bar names it before "free": a packed
 * stretch before an exam and an empty one after add up to hours that can't be used for the exam). Room before D is
 * the smallest, over every later date too, of the time available from today to it less the work due by it; the date
 * named is the one that sets it (not an earlier one that only inherits it). The plan's last day isn't a deadline:
 * open-ended work ends there. A deadline with a time counts that day's free hours before it.
 */
export function tightDate(sched: Schedule | null, today: ISODate): TightDate | null {
  if (!sched) return null;
  const last = sched.days.at(-1)?.date ?? today;
  const open = sched.days.map((d) => d.date >= today && !d.frozen);
  const work = sched.buckets.flatMap((b, i) => (b.mode === "fixed" ? [{ by: b.deadline, time: b.deadlineTime, key: dueKey(b.deadline, b.deadlineTime), hours: (sched.alloc[i] ?? []).reduce((s, h, d) => s + (open[d] ? h : 0), b.shortfall) }] : [])).filter((w) => w.by >= today && w.hours > 0);
  const dates = [...new Map(work.map((w) => [w.key, w])).values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  let have = 0;
  let d = 0;
  const at = dates.map(({ by: date, time, key }) => {
    for (; d < sched.days.length && (time ? sched.days[d].date < date : sched.days[d].date <= date); d++) if (open[d]) have += sched.days[d].capacity;
    const part = time && open[d] && sched.days[d]?.date === date ? hoursBefore(sched.days[d], time) : 0;
    return { date, time, have: have + part, slack: have + part - work.reduce((s, w) => s + (w.key <= key ? w.hours : 0), 0) };
  });
  let room = Infinity;
  let best: TightDate | null = null;
  // latest first, so each date's room already holds every later one's
  for (let i = at.length - 1; i >= 0; i--) {
    room = Math.min(room, at[i].slack);
    const { date, time, have, slack } = at[i];
    if (slack > room || (date >= last && !time) || (room >= TIGHT_HOURS && room >= TIGHT_SHARE * have)) continue;
    if (!best || Math.max(0, room) <= best.room) best = { date, ...(time && { time }), room: Math.max(0, room) };
  }
  return best;
}

/**
 * What there is to catch up on: overdue work (past its deadline, so it gets no more time) and missed
 * work (planned on earlier days, not logged; overdue work isn't listed twice). `fromToday`: the plan
 * starts from today (the usual), so missed time is already back in it.
 */
export function catchUpLists(input: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, minute?: number) {
  const fromToday = !input.planAhead && today > input.horizon.start;
  const overdue = overdueWork(input, log, today, minute);
  const isOverdue = new Set(overdue.map((w) => w.id));
  const missed = (fromToday ? missedFromAccepted(input, sched, log, today) : missedSinceReplan(input, sched, log, today)).filter((m) => !isOverdue.has(m.workId));
  return { fromToday, overdue, missed, missedHours: missed.reduce((s, m) => s + m.hours, 0) };
}

export interface DayResult {
  date: ISODate;
  /** hours the plan had that day (the accepted plan's, when planning from today) */
  planned: number;
  /** hours logged that day, on anything */
  done: number;
  /** what the plan had and the log doesn't show, by task */
  notDone: { workId: string; name: string; hours: number }[];
  /** the time not done is planned again from today (the usual); else it waits for a re-plan */
  back: boolean;
}

/**
 * How earlier days went, one result per day (the user's ask, 14 Dec 2026: what wasn't done shows as a day's
 * result, not as "missed" hours over the app). Only days with something not done and not yet settled (Did it,
 * Skip), most recent first. Work past its deadline isn't here: it's overdue (Catch up).
 */
export function dayResults(input: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate): DayResult[] {
  const { fromToday, missed } = catchUpLists(input, sched, log, today);
  const v = viewLog(log);
  const byDate = new Map<ISODate, DayResult>();
  for (const m of missed)
    for (const p of m.perDate ?? m.dates.map((date) => ({ date, hours: m.hours / m.dates.length }))) {
      const r = byDate.get(p.date) ?? { date: p.date, planned: 0, done: 0, notDone: [], back: fromToday };
      r.notDone.push({ workId: m.workId, name: m.name, hours: p.hours });
      byDate.set(p.date, r);
    }
  for (const r of byDate.values()) {
    r.planned = fromToday && v.accepted ? v.accepted.alloc.filter((a) => a.date === r.date).reduce((s, a) => s + a.hours, 0) : (sched?.days.find((d) => d.date === r.date)?.allocated ?? 0);
    r.done = [...v.checkins.values()].filter((c) => c.date === r.date).reduce((s, c) => s + c.hours, 0);
    r.notDone.sort((a, b) => b.hours - a.hours);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * What to catch up on (TODO: overdue and missed work): blocks on earlier days
 * since the last re-plan that weren't done, by task. Days before `replanFrom`
 * are already settled (fixed to what was logged; their missed time is back in
 * the plan), so they don't count. Looks back at most `days` days.
 */
export function missedSinceReplan(input: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, days = 14): MissedTask[] {
  if (!sched) return [];
  const v = viewLog(log);
  const from = [input.replanFrom ?? input.horizon.start, addDaysISO(today, -days)].sort().pop()!;
  const byTask = new Map<string, MissedTask>();
  for (const d of sched.days) {
    if (d.date < from || d.date >= today || d.frozen) continue;
    // a whole-day check-in (from the day's detail) settles the day for that task
    const dayLogged = new Map<string, number>();
    for (const c of v.checkins.values()) if (c.date === d.date && c.block === "day") dayLogged.set(c.workId, (dayLogged.get(c.workId) ?? 0) + c.hours);
    for (const s of d.sessions) {
      if (s.done) continue;
      const b = sched.buckets[s.bucketIndex];
      if (dayLogged.has(b.id)) continue;
      const ci = v.checkins.get(`${b.id}|${d.date}|${toClock(Math.round(s.start * 60))}`);
      const short = s.duration - (ci?.hours ?? 0);
      if (short < 0.25 - 1e-9) continue;
      const m = byTask.get(b.id) ?? { workId: b.id, name: b.name, hours: 0, dates: [], perDate: [] };
      m.hours += short;
      if (!m.dates.includes(d.date)) m.dates.push(d.date);
      const p = m.perDate!.find((x) => x.date === d.date);
      if (p) p.hours += short;
      else m.perDate!.push({ date: d.date, hours: short });
      byTask.set(b.id, m);
    }
  }
  return [...byTask.values()].sort((a, b) => b.hours - a.hours);
}

function addDaysISO(d: ISODate, n: number): ISODate {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export interface GetAhead {
  /** the free stretch from now (minutes since midnight) */
  start: number;
  end: number;
  /** what comes next, if anything ("SD") */
  next: string | null;
  /** work that could use it: finishable ones first, then by deadline */
  items: { workId: string; label: string; color: string; left: number; deadline: ISODate; deadlineTime?: string; finishes: boolean; laterToday: boolean }[];
}

/**
 * A short free stretch right now (nothing planned, no event): work you could
 * do in it to get ahead. Open work with time left, finishable in the gap
 * first, then by deadline; up to `max`. Overdue work isn't in `items` (Catch
 * up lists it, with this gap to do it in). null when there's no gap of at
 * least 10 minutes; a gap with nothing to suggest has no items.
 */
export function getAhead(input: PlanInput, sched: Schedule | null, log: LogEntry[], rows: AgendaRow[], today: ISODate, now: number, max = 4): GetAhead | null {
  if (!sched) return null;
  const live = rows.filter((r) => !(r.kind === "session" && (r.status === "skipped" || r.status === "done")));
  if (live.some((r) => r.start <= now && now < r.end)) return null;
  const start = Math.ceil(now / 5) * 5;
  const nextRow = live.filter((r) => r.start >= now).sort((a, b) => a.start - b.start)[0];
  // with nothing later today, offer up to two hours
  const end = Math.min(24 * 60, nextRow ? nextRow.start : start + 120);
  if (end - start < 10) return null;
  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const status = new Map(input.work.map((w) => [w.id, w.status]));
  const laterToday = new Set(live.flatMap((r) => (r.kind === "session" && r.start >= now ? [r.workId] : [])));
  const gap = (end - start) / 60;
  // not what still waits for something unfinished (a task in a group that comes after another)
  const demand = new Map(sched.buckets.map((b) => [b.id, b.demand]));
  const finished = (id: string) => v.done.has(id) || (demand.has(id) && (logged.get(id) ?? 0) >= demand.get(id)! - 1e-9);
  const blocked = new Set(flattenDeps(input.work).edges.flatMap((e) => (finished(e.pred) ? [] : [e.succ])));
  const items = sched.buckets
    .filter((b) => b.mode === "fixed" && !v.done.has(b.id) && !blocked.has(b.id) && (status.get(b.id) ?? "next") === "next" && b.from <= today && !duePassed(b.deadline, b.deadlineTime, today, now))
    .map((b) => ({ b, left: Math.max(0, b.demand - (logged.get(b.id) ?? 0)) }))
    .filter((x) => x.left >= 0.25 - 1e-9)
    .map(({ b, left }) => ({ workId: b.id, label: b.label, color: b.color, left, deadline: b.deadline, ...(b.deadlineTime && { deadlineTime: b.deadlineTime }), finishes: left <= gap + 1e-9, laterToday: laterToday.has(b.id) }))
    .sort((a, b) => Number(b.finishes) - Number(a.finishes) || dueKey(a.deadline, a.deadlineTime).localeCompare(dueKey(b.deadline, b.deadlineTime)) || a.left - b.left)
    .slice(0, max);
  const next = nextRow ? (nextRow.kind === "event" ? nextRow.event.title : nextRow.kind === "session" ? (sched.buckets[nextRow.bucketIndex]?.label ?? null) : null) : null;
  return { start, end, next, items };
}
