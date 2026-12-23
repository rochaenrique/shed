import { weekStart, type ISODate } from "./dates";
import { dueKey, dueMinute } from "./due-time";
import type { FreeCheck } from "./free-check";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";

/**
 * Free time (DESIGN §8.7): how much of today, and of the days before each deadline, can be taken off with every deadline and
 * weekly goal still met. Worked out from the schedule at once (`freeTime`, an upper bound: it ignores order, daily
 * limits and start dates), then with the solver's answer (free-check.ts) when it is in.
 */
export interface FreeRoom {
  date: ISODate;
  /** by this time of it (a deadline with a time) */
  time?: string;
  key: string;
  /** hours available from now to it */
  have: number;
  /** hours of them that can be taken off, wherever they fit best before it */
  free: number;
  /** hours still due by it */
  due: number;
  /** the solver's number, not the estimate */
  checked: boolean;
}

export interface FreeTime {
  /** null: the plan has no hours for today to speak of (it starts later, or is over) */
  today: { free: number; of: number } | null;
  /** every deadline from today on, by date */
  rooms: FreeRoom[];
  /** the deadline after today whose time before it is the fullest */
  critical: FreeRoom | null;
  /** all of it is the solver's */
  checked: boolean;
}

const EPS = 0.01;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
/** Free time is never rounded up: a quarter hour that isn't there can't be taken. */
const quarters = (h: number) => Math.max(0, Math.floor(h * 4 + 0.02) / 4);
/** How full the time before a deadline is, 0 to 1. */
export const fullness = (r: Pick<FreeRoom, "free" | "have">) => (r.have > EPS ? 1 - Math.min(1, r.free / r.have) : 1);
/** Little room before it: under 5h, or under a tenth of the time there is. */
export const isTight = (r: Pick<FreeRoom, "free" | "have">) => r.free < 5 || r.free < 0.1 * r.have;

/** Hours a day has before a time of it. */
export function hoursBefore(day: Schedule["days"][number], time: string): number {
  return hoursIn(day, 0, dueMinute(time));
}
function hoursIn(day: Schedule["days"][number], from: number, to: number): number {
  const len = day.windows.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
  return Math.min(day.capacity, len / 60);
}

/** Per task, the hours logged today: they are in the plan's day already, and aren't to do any more. */
export function doneOn(actuals: { workId: string; date: ISODate; hours: number }[], date: ISODate): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of actuals) if (a.date === date) out.set(a.workId, (out.get(a.workId) ?? 0) + a.hours);
  return out;
}

/** `check`: the solver's answer; `fresh`: for this very schedule (else for the one before an edit, and only trusted to lower the estimate). */
export function freeTime(input: PlanInput, sched: Schedule, done: ReadonlyMap<string, number>, now: { date: ISODate; minute: number }, check: FreeCheck | null = null, fresh = true): FreeTime {
  const { date: today, minute } = now;
  const last = sched.days.at(-1)?.date ?? today;
  const open = sched.days.map((d) => d.date >= today && !d.frozen);
  const t = sched.days.findIndex((d, i) => open[i] && d.date === today);
  const doneIn = (b: number) => (t < 0 ? 0 : Math.min(sched.alloc[b]?.[t] ?? 0, done.get(sched.buckets[b].id) ?? 0));
  const doneToday = sum(sched.buckets, (b) => doneIn(sched.buckets.indexOf(b)));
  /** hours left of today, up to a time of it */
  const left = (to = 24 * 60) => {
    if (t < 0) return 0;
    const d = sched.days[t];
    const rest = Math.max(0, d.capacity - doneToday);
    return d.windows?.some(([a, b]) => b > a) ? Math.min(rest, hoursIn(d, minute, to)) : rest;
  };
  const have = (date: ISODate, time?: string) =>
    sum(sched.days.filter((d, i) => open[i] && d.date <= date), (d) => (d.date === today ? left(date === today && time ? dueMinute(time) : undefined) : time && d.date === date ? hoursBefore(d, time) : d.capacity));

  // what is due and by when: deadlines, each week's part of a weekly goal by its Sunday, the rest by the plan's end
  const demands = new Map(input.work.map((w) => [w.id, w.demand]));
  const work: { by: ISODate; time?: string; key: string; hours: number; deadline: boolean }[] = [];
  sched.buckets.forEach((b, i) => {
    if (b.mode !== "fixed" || b.deadline < today) return;
    let hours = sum((sched.alloc[i] ?? []).filter((_, d) => open[d]), (h) => h) - doneIn(i) + b.shortfall;
    const dm = demands.get(b.id);
    if (dm?.kind === "rate" && dm.per === "week") {
      const weeks = new Map<ISODate, { by: ISODate; hours: number }>();
      sched.days.forEach((d, k) => {
        const h = open[k] ? (sched.alloc[i]?.[k] ?? 0) - (k === t ? doneIn(i) : 0) : 0;
        const w = weeks.get(weekStart(d.date));
        weeks.set(weekStart(d.date), { by: d.date, hours: (w?.hours ?? 0) + h });
      });
      for (const w of weeks.values()) {
        const h = Math.min(w.hours, dm.min ?? dm.hours);
        if (h <= EPS) continue;
        work.push({ by: w.by, key: dueKey(w.by), hours: h, deadline: false });
        hours -= h;
      }
    }
    if (hours > EPS) work.push({ by: b.deadline, time: b.deadlineTime, key: dueKey(b.deadline, b.deadlineTime), hours, deadline: b.deadline < last || !!b.deadlineTime });
  });

  const byKey = new Map<string, (typeof work)[number]>();
  for (const w of work) if (!byKey.has(w.key) || w.deadline) byKey.set(w.key, w);
  const dates = [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  const rooms: FreeRoom[] = [];
  let room = Infinity;
  let all = true;
  // latest first: time off before a date is time off before every later one
  for (const { by, time, key, deadline } of dates.reverse()) {
    const h = have(by, time);
    const due = sum(work.filter((w) => w.key <= key), (w) => w.hours);
    room = Math.min(room, h - due);
    if (!deadline) continue;
    const need = check?.by[key];
    const solved = need === undefined ? room : h - Math.max(0, need - doneToday);
    const checked = need !== undefined && fresh;
    all &&= checked;
    rooms.push({ date: by, ...(time && { time }), key, have: h, due, free: quarters(Math.min(h, checked ? solved : Math.min(room, solved))), checked });
  }
  rooms.reverse();

  const after = rooms.filter((r) => r.date > today);
  const known = after.filter((r) => check?.by[r.key] !== undefined);
  const critical = (known.length ? known : after).reduce<FreeRoom | null>((best, r) => {
    const by = best ? fullness(r) - fullness(best) : 1;
    // as full as another (nothing free before either): the one whose own work fills it, not one that inherits it
    return by > 1e-6 || (by > -1e-6 && r.have - r.due < best!.have - best!.due) ? r : best;
  }, null);
  let now_: FreeTime["today"] = null;
  if (t >= 0) {
    const of = left();
    const est = Math.min(of, room);
    const solved = check ? of - Math.max(0, check.today - doneToday) : est;
    const free = check && fresh ? solved : Math.min(est, solved);
    // all of it: the odd minutes over a quarter hour too
    now_ = { of, free: free >= of - EPS ? of : quarters(free) };
  }
  return { today: now_, rooms, critical, checked: !!check && fresh && (critical?.checked ?? true) && (all || known.length > 0) };
}

/** At most this many deadlines are asked of the solver: the next ones, and the fullest. */
const NEXT = 6;
const FULLEST = 6;
export function freeAsks(f: FreeTime): { date: ISODate; time?: string; key: string }[] {
  const full = [...f.rooms].filter((r) => r.date > (f.rooms[0]?.date ?? "")).sort((a, b) => fullness(b) - fullness(a));
  return [...new Map([...f.rooms.slice(0, NEXT), ...full.slice(0, FULLEST)].map((r) => [r.key, { date: r.date, ...(r.time && { time: r.time }), key: r.key }])).values()];
}
