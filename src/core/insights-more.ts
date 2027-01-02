import { acceptsOf, UNSURE, viewLog, workedOn, type LogEntry, type LogView } from "./log";
import { compileCapacity } from "./compile";
import { addDays, dateRange, daysBetweenInclusive, weekStart, weekdayIndex, type ISODate } from "./dates";
import { happensOn, merge, offOn, subtract, TIMES_OF_DAY, toMinutes, total, type Interval } from "./events";
import { namer, plansOf, type InsightNow, type Insights, type InsightVersion, type TaskHours } from "./insights";
import { areaLookup, type ReviewRange } from "./review";
import type { Schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { ancestors, openWaits } from "./work";

/**
 * The rest of Review as insight (DESIGN §8.5): when there is time ahead, when the work happens, what holds it up,
 * where more time could come from, how the routine holds, what gets skipped, estimates and pace, and the plan's own
 * upkeep. Pure reads of the log, the plan and its versions, over the dates reviewed, as insights.ts.
 */

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const EPS = 0.01;
const DAY = 24 * 60;
const minutesIn = (xs: Interval[], [a, b]: Interval) => sum(xs, ([x, y]) => Math.max(0, Math.min(y, b) - Math.max(x, a)));
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)] : 0);

export interface MoreAsk {
  input: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  range: ReviewRange;
  now: InsightNow;
  /** Review's other numbers for the same dates: the re-plans, the rooms, the stages */
  x: Insights;
  /** the plan's versions, oldest first */
  versions?: InsightVersion[];
}

export interface MoreInsights {
  ahead: FreeAheadDay[] | null;
  load: Load;
  holding: Holding;
  more: MoreTime[];
  routine: RoutineKept[];
  habits: Habits;
  finished: Finished[];
  forecasts: Forecast[];
  lastMinute: LastMinute | null;
  weekdays: WeekdayHours[];
  upkeep: Upkeep;
}

/** What Habits says, over other dates than Review's: the last 8 weeks (logic/insights-more.ts). */
export type HabitInsights = Pick<MoreInsights, "load" | "routine" | "habits" | "finished" | "lastMinute" | "weekdays" | "upkeep">;
export function habitInsights(o: Omit<MoreAsk, "x">): HabitInsights {
  const v = viewLog(o.log);
  const areaOf = areaLookup(o.input, true);
  return { load: loadOf(o, v, areaOf), routine: routineKept(o), habits: habits(o, v, areaOf), finished: finished(o, v, areaOf), lastMinute: lastMinute(o, v), weekdays: weekdayHours(o, v), upkeep: upkeep(o) };
}

export function moreInsights(o: MoreAsk): MoreInsights {
  const v = viewLog(o.log);
  const areaOf = areaLookup(o.input, true);
  return {
    ahead: freeAhead(o),
    load: loadOf(o, v, areaOf),
    holding: holdingUp(o, v),
    more: moreTime(o, v),
    routine: routineKept(o),
    habits: habits(o, v, areaOf),
    finished: finished(o, v, areaOf),
    forecasts: forecasts(o, v, areaOf),
    lastMinute: lastMinute(o, v),
    weekdays: weekdayHours(o, v),
    upkeep: upkeep(o),
  };
}

// ───────────── the time ahead ─────────────

export const DAY_PARTS = ["morning", "afternoon", "evening"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export interface FreeAheadDay {
  date: ISODate;
  /** hours the plan may use, and those no task has */
  capacity: number;
  free: number;
  /** when they are; null on a List day, which has no clock times */
  parts: Record<DayPart, number> | null;
}

/** Every day from today to the plan's end: the hours no task has, and the part of the day they fall in. */
function freeAhead({ sched, now }: MoreAsk): FreeAheadDay[] | null {
  const days = sched?.days.filter((d) => d.date >= now.date && !d.frozen);
  if (!days?.length) return null;
  return days.map((d) => {
    const from = d.date === now.date ? now.minute : 0;
    const open = subtract(d.windows.map(([a, b]): Interval => [Math.max(a, from), b]).filter(([a, b]) => b > a), d.sessions.map((s): Interval => [Math.round(s.start * 60), Math.round((s.start + s.duration) * 60)]));
    const left = Math.max(0, d.capacity - d.allocated);
    const free = d.list ? left : Math.min(left, total(open) / 60);
    // the windows can hold more than the day's hours: each part has its share
    const k = total(open) > 0 ? free / total(open) : 0;
    const part = (p: DayPart) => k * minutesIn(open, p === "morning" ? [0, TIMES_OF_DAY.morning[1]] : p === "evening" ? [TIMES_OF_DAY.evening[0], 2 * DAY] : TIMES_OF_DAY[p]);
    return { date: d.date, capacity: d.capacity, free, parts: d.list ? null : { morning: part("morning"), afternoon: part("afternoon"), evening: part("evening") } };
  });
}

// ───────────── when the work happens ─────────────

export interface LoadDay {
  date: ISODate;
  done: number;
  /** still planned, from now on */
  planned: number;
}
export interface Load {
  days: LoadDay[];
  /** hours by weekday (Monday first) and hour of the day, done and still planned together, over the range */
  hours: number[][];
  /** the same by day, for a range of up to two weeks */
  byDay: { date: ISODate; hours: number[] }[] | null;
  /** hours logged with no clock time: they are in `days` only */
  untimed: number;
  /** the hour of the day with the most done */
  peak: { hour: number; share: number } | null;
  /** days with work done past 23:00 */
  late: ISODate[];
  /** the longest work without a break of over ten minutes */
  stretch: { date: ISODate; from: number; to: number } | null;
  /** days so far with nothing logged */
  empty: ISODate[];
  most: LoadDay | null;
  /** over the days with work */
  average: number;
  /** what a day with work looks like: its blocks, how many projects, and the average time on one task before another */
  focus: { blocks: number; areas: number; stretch: number } | null;
}

const LATE = 23 * 60;
const BREAK = 10;

type Checkin = LogView["checkins"] extends Map<string, infer C> ? C : never;
/** The clock time a check-in says was worked, when it has one: a block's start, or where the timer began. */
const spanOf = (c: Checkin): Interval | null => {
  const at = /^\d\d:\d\d$/.test(c.block) ? c.block : c.from;
  return at ? [toMinutes(at), toMinutes(at) + Math.round(c.hours * 60)] : null;
};

function loadOf({ sched, range, now, input }: Omit<MoreAsk, "x">, v: LogView, areaOf: (id: string) => Work | undefined): Load {
  const hours = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const doneBy = Array<number>(24).fill(0);
  const byDay = daysBetweenInclusive(range.from, range.to) <= 14 ? new Map(dateRange(range.from, range.to).map((d) => [d, Array<number>(24).fill(0)])) : null;
  const put = (date: ISODate, [a, b]: Interval, done: boolean) => {
    for (let h = Math.floor(a / 60); h * 60 < b; h++) {
      const part = minutesIn([[a, b]], [h * 60, h * 60 + 60]) / 60;
      // past midnight it is the next day's
      const day = h >= 24 ? addDays(date, 1) : date;
      hours[weekdayIndex(day)][h % 24] += part;
      const row = byDay?.get(day);
      if (row) row[h % 24] += part;
      if (done) doneBy[h % 24] += part;
    }
  };
  const mine = [...v.checkins.values()].filter((c) => c.hours > 0 && c.date >= range.from && c.date <= range.to);
  const byDate = new Map<ISODate, { c: Checkin; span: Interval }[]>();
  let untimed = 0;
  for (const c of mine) {
    const span = spanOf(c);
    if (!span) untimed += c.hours;
    else byDate.set(c.date, [...(byDate.get(c.date) ?? []), { c, span }]);
  }
  const late: ISODate[] = [];
  let stretch: Load["stretch"] = null;
  const focus: { blocks: number; areas: number; stretches: number[] }[] = [];
  for (const [date, list] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => a.span[0] - b.span[0] || a.span[1] - b.span[1]);
    // two tasks at once are one hour of the day
    for (const s of merge(list.map((x) => x.span))) put(date, s, true);
    if (list.some((x) => x.span[1] > LATE)) late.push(date);
    let run: Interval | null = null;
    for (const { span } of list) {
      run = run && span[0] - run[1] <= BREAK ? [run[0], Math.max(run[1], span[1])] : [...span];
      if (!stretch || run[1] - run[0] > stretch.to - stretch.from) stretch = { date, from: run[0], to: run[1] };
    }
    const stretches: number[] = [];
    let on = "";
    let until = 0;
    for (const { c, span } of list) {
      const [a, b] = span;
      if (on === c.workId && a - until <= BREAK) stretches[stretches.length - 1] += (b - a) / 60;
      else stretches.push((b - a) / 60);
      on = c.workId;
      until = b;
    }
    focus.push({ blocks: list.length, areas: new Set(list.filter((x) => x.c.workId !== UNSURE).map((x) => areaOf(x.c.workId)?.id ?? x.c.workId)).size, stretches });
  }
  const worked = workedOn(v);
  const ahead = new Map<ISODate, number>();
  for (const d of sched?.days ?? []) {
    if (d.date < now.date || d.date < range.from || d.date > range.to || d.frozen) continue;
    const from = d.date === now.date ? now.minute : 0;
    const spans = d.sessions.filter((s) => !s.done).map((s): Interval => [Math.max(from, Math.round(s.start * 60)), Math.round((s.start + s.duration) * 60)]).filter(([a, b]) => b > a);
    for (const s of spans) put(d.date, s, false);
    ahead.set(d.date, d.list ? Math.max(0, d.allocated - (worked.get(d.date) ?? 0)) : total(spans) / 60);
  }
  const first = range.from > input.horizon.start ? range.from : input.horizon.start;
  const last = [range.to, input.horizon.end].sort()[0];
  const days = (first <= last ? dateRange(first, last) : []).map((date): LoadDay => ({ date, done: worked.get(date) ?? 0, planned: ahead.get(date) ?? 0 }));
  const busy = days.filter((d) => d.done + d.planned >= EPS);
  const doneTotal = sum(doneBy, (h) => h);
  const peak = doneTotal >= 1 ? doneBy.indexOf(Math.max(...doneBy)) : -1;
  const spans = focus.flatMap((f) => f.stretches);
  return {
    days,
    hours,
    byDay: byDay && [...byDay].map(([date, h]) => ({ date, hours: h })),
    untimed,
    peak: peak < 0 ? null : { hour: peak, share: doneBy[peak] / doneTotal },
    late,
    stretch,
    empty: days.filter((d) => d.date < now.date && d.done < EPS).map((d) => d.date),
    most: busy.length ? busy.reduce((m, d) => (d.done + d.planned > m.done + m.planned ? d : m)) : null,
    average: busy.length ? sum(busy, (d) => d.done + d.planned) / busy.length : 0,
    focus: focus.length ? { blocks: sum(focus, (f) => f.blocks) / focus.length, areas: sum(focus, (f) => f.areas) / focus.length, stretch: sum(spans, (h) => h) / spans.length } : null,
  };
}

// ───────────── what holds work up ─────────────

export interface HeldTask {
  workId: string;
  name: string;
}
export interface Holding {
  /** tasks that wait: what for, down the chain, and since when */
  waiting: (HeldTask & { chain: (HeldTask & { skipped: number })[]; others: number; since: ISODate | null })[];
  /** fixed to a day before what they wait for is done */
  early: (HeldTask & { date: ISODate; before: string })[];
  /** short of time before their deadline */
  risk: (HeldTask & { hours: number; due: ISODate })[];
  /** moved to other days again and again by the re-plans of these dates */
  drifting: (HeldTask & { times: number; hours: number })[];
  /** in the inbox, oldest first */
  inbox: (HeldTask & { since: ISODate | null })[];
}

const localDay = (at: number): ISODate => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Since when something holds now: the first version of the last run in which it does (versions are kept oldest first). */
function sinceWhen(versions: InsightVersion[] | undefined, holds: (p: PlanInput) => boolean): ISODate | null {
  let since: number | null = null;
  for (const v of [...(versions ?? [])].reverse()) {
    if (!holds(v.inputs)) return since === null ? null : localDay(since);
    since = v.at;
  }
  // as far back as the versions go: older than that, nobody knows
  return null;
}

/** A task is off the plan when it or a group it is in is finished, dropped or parked. */
function isOpen(input: PlanInput, v: LogView) {
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const out = new Map<string, boolean>();
  return (id: string): boolean => {
    let is = out.get(id);
    if (is === undefined) {
      const w = byId.get(id);
      const line = w ? [w, ...ancestors(input.work, id, byId)] : [];
      is = !!w && !line.some((x) => v.done.has(x.id) || x.status === "dropped" || x.status === "backlog");
      out.set(id, is);
    }
    return is;
  };
}

function skipsOf(v: LogView): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of v.checkins.values()) if (c.outcome === "skipped") out.set(c.workId, (out.get(c.workId) ?? 0) + 1);
  return out;
}

function holdingUp({ input, sched, x, versions }: MoreAsk, v: LogView): Holding {
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const open = isOpen(input, v);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const waits = openWaits(input.work, (id) => !open(id), (id) => logged.get(id) ?? 0);
  const skips = skipsOf(v);
  const task = (id: string): HeldTask => ({ workId: id, name: byId.get(id)?.name ?? "" });
  const waiting = [...waits]
    .filter(([id]) => open(id) && byId.get(id)?.status !== "inbox")
    .map(([id, on]) => {
      const chain: Holding["waiting"][number]["chain"] = [];
      for (let next: string | undefined = on[0]; next && !chain.some((c) => c.workId === next) && chain.length < 5; next = waits.get(next)?.[0]) chain.push({ ...task(next), skipped: skips.get(next) ?? 0 });
      return { ...task(id), chain, others: on.length - 1, since: sinceWhen(versions, (p) => !!p.work.find((w) => w.id === id)?.after?.length) };
    })
    .sort((a, b) => (a.since ?? "0").localeCompare(b.since ?? "0") || b.chain.length - a.chain.length);
  const times = new Map<string, { times: number; hours: number }>();
  for (const r of x.changed.replans)
    for (const t of r.tasks) {
      if (t.moved < 0.25 || !byId.has(t.workId)) continue;
      const was = times.get(t.workId) ?? { times: 0, hours: 0 };
      times.set(t.workId, { times: was.times + 1, hours: was.hours + t.moved });
    }
  return {
    waiting,
    early: (sched?.buckets ?? []).flatMap((b) => b.pinnedEarly.map((p) => ({ workId: b.id, name: byId.get(b.id)?.name ?? b.name, date: p.date, before: byId.get(p.before)?.name ?? "what it waits for" }))),
    risk: (x.short?.tasks ?? []).map((t) => ({ workId: t.workId, name: t.name, hours: t.hours, due: t.dates[0] })),
    drifting: [...times].filter(([id, t]) => t.times >= 2 && open(id)).map(([id, t]) => ({ ...task(id), ...t })).sort((a, b) => b.times - a.times || b.hours - a.hours),
    inbox: input.work
      .filter((w) => w.status === "inbox" && open(w.id))
      .map((w) => ({ workId: w.id, name: w.name, since: sinceWhen(versions, (p) => p.work.some((q) => q.id === w.id && q.status === "inbox")) }))
      .sort((a, b) => (a.since ?? "0").localeCompare(b.since ?? "0")),
  };
}

// ───────────── where more time could come from ─────────────

export interface MoreTime {
  key: "events" | "changes" | "reserve" | "ranges" | "low";
  hours: number;
  behind: { workId?: string; name: string; hours: number; dates?: ISODate[]; skipped?: number }[];
}

/** What would give hours, the most first. Nothing is changed or solved again: each is said on its own. */
function moreTime({ input, sched, x }: MoreAsk, v: LogView): MoreTime[] {
  const out: MoreTime[] = [];
  const add = (m: MoreTime) => void (m.hours >= 0.25 && out.push(m));
  if (x.gives) add({ key: "events", hours: x.gives.total.hours, behind: x.gives.rows.map((r) => ({ name: r.title, hours: r.hours, dates: r.dates })) });
  const step = (k: "changes" | "reserve") => x.stages?.steps.find((s) => s.key === k);
  for (const key of ["changes", "reserve"] as const) {
    const s = step(key);
    const less = s?.parts.filter((p) => p.hours < 0) ?? [];
    add({ key, hours: -sum(less, (p) => p.hours), behind: less.map((p) => ({ name: p.name, hours: -p.hours, dates: p.dates })) });
  }
  if (!sched) return out;
  const named = namer(input);
  const ranges = sched.buckets.filter((b) => b.slack >= 0.25);
  add({ key: "ranges", hours: sum(ranges, (b) => b.slack), behind: ranges.map((b) => ({ workId: b.id, name: named(b.id).name, hours: b.slack })) });
  const skips = skipsOf(v);
  const end = sched.days.at(-1)?.date;
  const low = sched.buckets.flatMap((b, i) => {
    const skipped = skips.get(b.id) ?? 0;
    const left = sum((sched.alloc[i] ?? []).filter((_, d) => !sched.days[d].frozen), (h) => h);
    return b.mode === "fixed" && b.deadline === end && !b.essential && skipped >= 2 && left >= 0.25 ? [{ workId: b.id, name: named(b.id).name, hours: left, skipped }] : [];
  });
  add({ key: "low", hours: sum(low, (l) => l.hours), behind: low });
  return out.sort((a, b) => b.hours - a.hours);
}

// ───────────── how the routine holds ─────────────

export interface RoutineKept {
  eventId: string;
  title: string;
  /** days it was due, so far in the range */
  due: number;
  asSet: number;
  moved: ISODate[];
  shorter: ISODate[];
  longer: ISODate[];
  cancelled: ISODate[];
  during: ISODate[];
  /** minutes its start moved, the middle one of them (later is positive) */
  shift: number;
  /** how many of them were on another day */
  otherDay: number;
  /** times its hours or days were changed in the routine itself, in these dates */
  edited: number;
}

function routineKept({ input, range, now, versions }: Omit<MoreAsk, "x">): RoutineKept[] {
  const from = range.from > input.horizon.start ? range.from : input.horizon.start;
  const to = [range.to, input.horizon.end, addDays(now.date, -1)].sort()[0];
  if (from > to) return [];
  const days = dateRange(from, to);
  const changes = new Map(input.eventChanges.map((c) => [`${c.eventId}|${c.date}`, c]));
  const inRange = (versions ?? []).filter((x) => localDay(x.at) >= range.from && localDay(x.at) <= range.to);
  // the one before them says what the first of them changed
  const before = (versions ?? []).filter((x) => localDay(x.at) < range.from).at(-1);
  const seen = before ? [before, ...inRange] : inRange;
  const edits = new Map<string, number>();
  for (let i = 1; i < seen.length; i++) {
    if (seen[i].inputs.events === seen[i - 1].inputs.events) continue;
    const was = new Map(seen[i - 1].inputs.events.map((e) => [e.id, e]));
    for (const e of seen[i].inputs.events) {
      const p = was.get(e.id);
      if (p && (p.start !== e.start || p.end !== e.end || String(p.weekdays) !== String(e.weekdays))) edits.set(e.id, (edits.get(e.id) ?? 0) + 1);
    }
  }
  return input.events
    .filter((e) => e.date === undefined)
    .flatMap((e): RoutineKept[] => {
      const r: RoutineKept = { eventId: e.id, title: e.title, due: 0, asSet: 0, moved: [], shorter: [], longer: [], cancelled: [], during: [], shift: 0, otherDay: 0, edited: edits.get(e.id) ?? 0 };
      const shifts: number[] = [];
      const length = toMinutes(e.end) - toMinutes(e.start) + (e.endDay ?? 0) * DAY;
      for (const date of days) {
        if (!happensOn(e, date, input.horizon, input) || offOn(input, e, date)) continue;
        r.due++;
        const c = changes.get(`${e.id}|${date}`);
        const start = toMinutes(c?.start ?? e.start);
        const now = toMinutes(c?.end ?? e.end) - start + (c?.endDay ?? e.endDay ?? 0) * DAY;
        // another event in its slot is as good as cancelled
        if (c?.cancel || c?.title) r.cancelled.push(date);
        else if (c?.day && c.day !== date) {
          r.moved.push(date);
          r.otherDay++;
        } else if (c && now < length) r.shorter.push(date);
        else if (c && now > length) r.longer.push(date);
        else if (c && start !== toMinutes(e.start)) {
          r.moved.push(date);
          shifts.push(start - toMinutes(e.start));
        } else if (c?.free) r.during.push(date);
        else r.asSet++;
      }
      return r.due ? [{ ...r, shift: median(shifts) }] : [];
    })
    .sort((a, b) => a.asSet / a.due - b.asSet / b.due || b.due - a.due);
}

// ───────────── what gets done, and what gets skipped ─────────────

export type BlockWent = "done" | "partly" | "moved" | "skipped";
export interface WentRow {
  key: string;
  name: string;
  blocks: number;
  went: Record<BlockWent, number>;
}
export const HABIT_KINDS = ["project", "length", "time", "weekday", "ahead", "fixed"] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];
export interface Finding {
  kind: HabitKind;
  name: string;
  /** skipped, or only partly done */
  what: "skipped" | "partly";
  part: number;
  of: number;
  /** the same among the other blocks */
  restPart: number;
  restOf: number;
}
export interface Habits {
  blocks: number;
  days: number;
  /** enough blocks on enough days to say something of them */
  enough: boolean;
  groups: Record<HabitKind, WentRow[]>;
  findings: Finding[];
  /** when blocks are ticked: minutes after their end (the middle one), how many before they were over, and how many never */
  ticking: { after: number | null; early: number; never: number; of: number };
}

/** Three weeks of days with a plan, about: with fewer, a finding is chance. */
export const HABIT_DAYS = 15;
const HABIT_BLOCKS = 20;
const GROUP_BLOCKS = 8;

const WEEKDAYS = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const lengthName = (h: number) => (h <= 0.25 ? "15m or less" : h <= 0.5 ? "up to 30m" : h <= 1 ? "up to 1h" : h < 2 ? "up to 2h" : "2h or more");
const LENGTHS = ["15m or less", "up to 30m", "up to 1h", "up to 2h", "2h or more"];
const timeName = (m: number) => (m < 12 * 60 ? "before 12:00" : m < 18 * 60 ? "12:00 to 18:00" : m < 21 * 60 ? "18:00 to 21:00" : "after 21:00");
const TIMES = ["before 12:00", "12:00 to 18:00", "18:00 to 21:00", "after 21:00"];
const aheadName = (days: number) => (days <= 2 ? "in the last 2 days before the deadline" : days <= 7 ? "in the week before it" : "more than a week before it");
const AHEADS = ["in the last 2 days before the deadline", "in the week before it", "more than a week before it"];

function habits({ input, log, range, now }: Omit<MoreAsk, "x">, v: LogView, areaOf: (id: string) => Work | undefined): Habits {
  const plans = plansOf(acceptsOf(log), range.from, range.to < now.date ? range.to : now.date);
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const spans = new Map<string, Interval[]>();
  const loggedOn = new Map<string, number>();
  for (const a of v.actuals) loggedOn.set(`${a.workId}|${a.date}`, a.hours);
  for (const c of v.checkins.values()) {
    const s = c.hours > 0 ? spanOf(c) : null;
    if (s) spans.set(`${c.workId}|${c.date}`, [...(spans.get(`${c.workId}|${c.date}`) ?? []), s]);
  }
  const fixed = new Set(input.locks.map((l) => `${l.workId}|${l.date}`));
  const groups = Object.fromEntries(HABIT_KINDS.map((k) => [k, new Map<string, WentRow>()])) as Record<HabitKind, Map<string, WentRow>>;
  const days = new Set<ISODate>();
  let blocks = 0;
  const after: number[] = [];
  let early = 0;
  let never = 0;
  for (const [date, plan] of plans)
    for (const b of plan) {
      if (!b.start) continue;
      const at = toMinutes(b.start);
      const end = at + Math.round(b.hours * 60);
      if (date === now.date && end > now.minute) continue;
      const key = `${b.workId}|${date}`;
      const hours = loggedOn.get(key) ?? 0;
      // finished before: it wasn't needed any more
      if (hours < EPS && (v.done.get(b.workId) ?? "9999") <= date) continue;
      const own = minutesIn(merge(spans.get(key) ?? []), [at, end]) / 60;
      const went: BlockWent = own >= b.hours * 0.75 ? "done" : own >= b.hours * 0.1 ? "partly" : hours >= b.hours * 0.5 ? "moved" : "skipped";
      blocks++;
      days.add(date);
      const c = v.checkins.get(`${b.workId}|${date}|${b.start}`);
      if (!c && hours < EPS) never++;
      if (c?.free) early++;
      else if (c?.outcome === "done" && c.at > 1e12) after.push(Math.round((c.at - new Date(`${date}T00:00:00`).getTime()) / 60_000) - end);
      const area = areaOf(b.workId);
      const due = byId.get(b.workId)?.deadline;
      const add = (kind: HabitKind, k: string, name: string) => {
        const r = groups[kind].get(k) ?? { key: k, name, blocks: 0, went: { done: 0, partly: 0, moved: 0, skipped: 0 } };
        r.blocks++;
        r.went[went]++;
        groups[kind].set(k, r);
      };
      add("project", area?.id ?? "", area?.name ?? "Repeating tasks and what events make");
      add("length", lengthName(b.hours), lengthName(b.hours));
      add("time", timeName(at), timeName(at));
      add("weekday", String(weekdayIndex(date)), WEEKDAYS[weekdayIndex(date)]);
      if (due && due >= date) {
        const n = aheadName(daysBetweenInclusive(date, due) - 1);
        add("ahead", n, n);
      }
      const how = fixed.has(key) ? "fixed by you" : "placed by shed";
      add("fixed", how, how);
    }
  const order: Partial<Record<HabitKind, string[]>> = { length: LENGTHS, time: TIMES, ahead: AHEADS, weekday: WEEKDAYS };
  const rows = Object.fromEntries(HABIT_KINDS.map((k) => [k, [...groups[k].values()].sort((a, b) => (order[k] ? order[k]!.indexOf(a.name) - order[k]!.indexOf(b.name) : b.blocks - a.blocks))])) as Habits["groups"];
  const enough = days.size >= HABIT_DAYS && blocks >= HABIT_BLOCKS;
  const findings: Finding[] = [];
  if (enough)
    for (const kind of HABIT_KINDS) {
      const all = rows[kind];
      for (const r of all)
        for (const what of ["skipped", "partly"] as const) {
          const restOf = sum(all, (q) => q.blocks) - r.blocks;
          const restPart = sum(all, (q) => q.went[what]) - r.went[what];
          const rate = r.went[what] / r.blocks;
          if (r.blocks >= GROUP_BLOCKS && restOf >= GROUP_BLOCKS && rate >= 0.25 && rate >= 2 * (restPart / restOf)) findings.push({ kind, name: r.name, what, part: r.went[what], of: r.blocks, restPart, restOf });
        }
    }
  const gap = (f: Finding) => f.part / f.of - f.restPart / f.restOf;
  return { blocks, days: days.size, enough, groups: rows, findings: findings.sort((a, b) => gap(b) - gap(a)).slice(0, 6), ticking: { after: after.length ? median(after) : null, early, never, of: blocks } };
}

// ───────────── estimates and pace ─────────────

export interface Finished {
  id: string;
  name: string;
  color: string;
  estimate: number;
  logged: number;
  tasks: (HeldTask & { estimate: number; logged: number })[];
}

/** Tasks finished in the range with time logged: what they took against the hours they were given. */
function finished({ input, range }: Omit<MoreAsk, "x">, v: LogView, areaOf: (id: string) => Work | undefined): Finished[] {
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const out = new Map<string, Finished>();
  for (const w of input.work) {
    const on = v.done.get(w.id);
    const took = logged.get(w.id) ?? 0;
    if (!on || on < range.from || on > range.to || w.repeat || w.reminder || w.demand.kind !== "fixed" || w.demand.hours < EPS || took < EPS) continue;
    const area = areaOf(w.id) ?? w;
    const r = out.get(area.id) ?? { id: area.id, name: area.name, color: area.color, estimate: 0, logged: 0, tasks: [] };
    r.estimate += w.demand.hours;
    r.logged += took;
    r.tasks.push({ workId: w.id, name: w.name, estimate: w.demand.hours, logged: took });
    out.set(area.id, r);
  }
  return [...out.values()].sort((a, b) => b.tasks.length - a.tasks.length || b.logged - a.logged);
}

export interface Forecast {
  id: string;
  name: string;
  color: string;
  /** hours left of it in the plan */
  left: number;
  /** hours a week, over the last two (or since the first hour logged, if later) */
  pace: number;
  /** at that pace; null when nothing was logged */
  finishes: ISODate | null;
  /** when the plan finishes it, and its last deadline */
  planned: ISODate | null;
  due: ISODate | null;
}
const PACE_DAYS = 14;

/** At the pace of the last two weeks, when each project would be done. */
function forecasts({ sched, now }: MoreAsk, v: LogView, areaOf: (id: string) => Work | undefined): Forecast[] {
  if (!sched) return [];
  const end = sched.days.at(-1)?.date;
  const by = new Map<string, Forecast>();
  sched.buckets.forEach((b, i) => {
    const area = areaOf(b.id);
    if (!area || b.mode !== "fixed" || b.doneOn) return;
    const ahead = (sched.alloc[i] ?? []).map((h, d) => ({ h, date: sched.days[d].date, frozen: sched.days[d].frozen })).filter((x) => !x.frozen && x.h > EPS && x.date >= now.date);
    const left = sum(ahead, (x) => x.h) + b.shortfall;
    if (left < EPS) return;
    const r = by.get(area.id) ?? { id: area.id, name: area.name, color: area.color, left: 0, pace: 0, finishes: null, planned: null, due: null };
    r.left += left;
    const last = ahead.at(-1)?.date ?? null;
    if (last && (!r.planned || last > r.planned)) r.planned = last;
    if (b.deadline !== end && (!r.due || b.deadline > r.due)) r.due = b.deadline;
    by.set(area.id, r);
  });
  const from = addDays(now.date, -PACE_DAYS);
  const recent = v.actuals.filter((a) => a.date >= from && a.date <= now.date && a.hours > 0);
  const first = v.actuals.reduce<ISODate | null>((m, a) => (a.hours > 0 && (!m || a.date < m) ? a.date : m), null);
  const days = first && first > from ? daysBetweenInclusive(first, now.date) : PACE_DAYS;
  for (const a of recent) {
    const r = by.get(areaOf(a.workId)?.id ?? "");
    if (r) r.pace += (a.hours / days) * 7;
  }
  return [...by.values()]
    .map((r) => ({ ...r, finishes: r.pace >= 0.25 && days >= 3 ? addDays(now.date, Math.min(3650, Math.ceil((r.left / r.pace) * 7))) : null }))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.left - a.left);
}

export interface LastMinute {
  hours: number;
  /** of them, in the last two days before the deadline, that day included */
  last: number;
  tasks: (HeldTask & { hours: number; last: number; due: ISODate })[];
}

/** Work whose deadline was in the range: how much of it was done right before. */
function lastMinute({ input, range, now }: Omit<MoreAsk, "x">, v: LogView): LastMinute | null {
  const tasks = input.work.flatMap((w) => {
    if (!w.deadline || w.repeat || w.deadline < range.from || w.deadline > range.to || w.deadline >= now.date) return [];
    const mine = v.actuals.filter((a) => a.workId === w.id && a.hours > 0 && a.date <= w.deadline!);
    const hours = sum(mine, (a) => a.hours);
    return hours < EPS ? [] : [{ workId: w.id, name: w.name, due: w.deadline, hours, last: sum(mine.filter((a) => a.date > addDays(w.deadline!, -2)), (a) => a.hours) }];
  });
  return tasks.length ? { hours: sum(tasks, (t) => t.hours), last: sum(tasks, (t) => t.last), tasks: tasks.sort((a, b) => b.last - a.last) } : null;
}

export interface WeekdayHours {
  /** Monday first */
  weekday: number;
  days: number;
  /** hours a day the plan could use, and hours worked, on average */
  set: number;
  worked: number;
}

/** The hours the plan counts on each weekday against those really worked on them, over the days gone by. */
function weekdayHours({ input, range, now }: Omit<MoreAsk, "x">, v: LogView): WeekdayHours[] {
  const worked = workedOn(v);
  const first = [...worked.keys()].sort()[0];
  const from = [range.from, input.horizon.start, first ?? "9999"].sort().at(-1)!;
  const to = [range.to, input.horizon.end, addDays(now.date, -1)].sort()[0];
  if (!first || from > to) return [];
  const out = Array.from({ length: 7 }, (_, weekday): WeekdayHours => ({ weekday, days: 0, set: 0, worked: 0 }));
  const dates = dateRange(from, to);
  compileCapacity(input, dates).forEach((d, i) => {
    const r = out[weekdayIndex(dates[i])];
    r.days++;
    r.set += d.expected;
    r.worked += worked.get(dates[i]) ?? 0;
  });
  return out.filter((r) => r.days).map((r) => ({ ...r, set: r.set / r.days, worked: r.worked / r.days }));
}

// ───────────── the plan's own upkeep ─────────────

export interface Upkeep {
  /** times the plan was accepted, and the day with the most */
  accepts: number;
  busiest: { date: ISODate; times: number } | null;
  /** the part of the day most of them were in */
  when: { part: DayPart | "night"; times: number } | null;
  /** hours not done on their day and planned again */
  back: number;
  /** the inbox over the range, from the versions: null without them */
  inbox: { in: number; out: number; days: number | null } | null;
}

const partOf = (hour: number): DayPart | "night" => (hour < 6 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening");

function upkeep({ log, range, x, versions }: Omit<MoreAsk, "x"> & { x?: Insights }): Upkeep {
  const mine = acceptsOf(log).filter((a) => a.at > 1e12 && localDay(a.at) >= range.from && localDay(a.at) <= range.to);
  const most = <K>(keys: K[]) => {
    const n = new Map<K, number>();
    for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0];
  };
  const day = most(mine.map((a) => localDay(a.at)));
  const when = most(mine.map((a) => partOf(new Date(a.at).getHours())));
  let flow: Upkeep["inbox"] = null;
  if (versions?.length) {
    const came = new Map<string, number>();
    const stays: number[] = [];
    let was: PlanInput["work"] | null = null;
    flow = { in: 0, out: 0, days: null };
    for (const n of versions) {
      if (n.inputs.work === was) continue;
      const there = new Set(n.inputs.work.filter((w) => w.status === "inbox").map((w) => w.id));
      const inRange = localDay(n.at) >= range.from && localDay(n.at) <= range.to;
      for (const id of there)
        if (!came.has(id)) {
          came.set(id, n.at);
          // those of the first version were there already
          if (inRange && was) flow.in++;
        }
      for (const [id, at] of came)
        if (!there.has(id)) {
          came.delete(id);
          if (!inRange) continue;
          flow.out++;
          stays.push((n.at - at) / 86_400_000);
        }
      was = n.inputs.work;
    }
    if (stays.length) flow.days = median(stays);
  }
  return { accepts: mine.length, busiest: day && day[1] > 1 ? { date: day[0], times: day[1] } : null, when: when && mine.length >= 3 ? { part: when[0], times: when[1] } : null, back: x ? sum(x.changed.replans, (r) => r.back) : 0, inbox: flow };
}

/** The weeks a list of days falls in, Monday first, each with its seven days (null: not in the list). */
export function byWeeks<T extends { date: ISODate }>(days: T[]): { from: ISODate; days: (T | null)[] }[] {
  const out = new Map<ISODate, (T | null)[]>();
  for (const d of days) {
    const w = weekStart(d.date);
    const row = out.get(w) ?? Array<T | null>(7).fill(null);
    row[weekdayIndex(d.date)] = d;
    out.set(w, row);
  }
  return [...out].map(([from, ds]) => ({ from, days: ds }));
}

export type { TaskHours };
