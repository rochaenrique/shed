import { compileCapacity } from "./compile";
import { addDays, dateRange, weekStart, type ISODate } from "./dates";
import { dueMinute } from "./due-time";
import { toMinutes } from "./events";
import { isExamCategory } from "./project-link";
import { reminderMinutes } from "./reminders";
import type { CalendarEvent, PlanInput } from "./schema";

/**
 * Time events can give (DESIGN §8.8): how much more there would be to take off if repeating events were shorter or
 * skipped. Only a number: nothing here changes the plan. What each may give is the user's (`CalendarEvent.give`);
 * until any is set, every repeating event that isn't a class is counted whole, one by one.
 */
export type Give = NonNullable<CalendarEvent["give"]>;
/** unset: not decided; never: said so, or a class, an exam, a trip nobody decided on */
export type GiveHow = Give["how"] | "unset";

const SET = /^(?:class(?:es)?|lectures?|labs?|seminars?|tutorials?|meetings?|travel|trips?|flights?|commutes?)$/i;
export const canGive = (e: CalendarEvent) => e.date === undefined;
export const giveHow = (e: CalendarEvent): GiveHow => e.give?.how ?? (SET.test(e.category.trim()) || isExamCategory(e.category) ? "never" : "unset");
const gives = (e: CalendarEvent) => e.give?.how === "shorter" || e.give?.how === "skip";
export const lengthOf = (e: Pick<CalendarEvent, "start" | "end">) => Math.max(0, toMinutes(e.end) - toMinutes(e.start));

/** The events that give, first the one that gives first: by the user's order, then skipped ones before shorter ones. */
export function givingOrder(events: CalendarEvent[]): CalendarEvent[] {
  const at = (e: CalendarEvent) => [e.give!.rank ?? Infinity, e.give!.how === "skip" ? 0 : 1];
  return events.filter((e) => canGive(e) && gives(e)).sort((a, b) => {
    const [[r, k], [s, l]] = [at(a), at(b)];
    return r === s ? k - l : r - s;
  });
}

// ───────────── editing (on a draft of the plan) ─────────────

/** What a new setting starts from: half an hour (or half of a short one), or one time fewer a week, two at most. */
export function defaultGive(e: CalendarEvent, how: Give["how"]): Give {
  if (how === "never") return { how };
  if (how === "shorter") return { how, min: lengthOf(e) > 30 ? 30 : Math.max(5, Math.round(lengthOf(e) / 10) * 5) };
  const times = e.everyDays ? Math.floor(7 / e.everyDays) : (e.weekdays?.length ?? 1);
  return { how, min: Math.max(0, Math.min(2, times - 1)) };
}
export function setGive(d: PlanInput, id: string, how: GiveHow, min?: number) {
  const e = d.events.find((x) => x.id === id);
  if (!e || !canGive(e)) return;
  if (how === "unset") return void delete e.give;
  const rank = how === "never" ? undefined : e.give?.rank;
  e.give = { ...(e.give?.how === how ? e.give : defaultGive(e, how)), ...(min !== undefined && { min }), ...(rank !== undefined && { rank }) };
}
/** Gives sooner (-1) or later (1) than now; the order is written down from then on. */
export function moveGive(d: PlanInput, id: string, by: -1 | 1) {
  const list = givingOrder(d.events);
  const i = list.findIndex((e) => e.id === id);
  if (i < 0 || !list[i + by]) return;
  [list[i], list[i + by]] = [list[i + by], list[i]];
  list.forEach((e, n) => (e.give!.rank = n + 1));
}
/** The repeating events of its category, itself left out. */
export const sameCategory = (events: CalendarEvent[], e: CalendarEvent) => events.filter((x) => x.id !== e.id && canGive(x) && !!e.category.trim() && x.category.trim().toLowerCase() === e.category.trim().toLowerCase());
export function giveToCategory(d: PlanInput, id: string) {
  const e = d.events.find((x) => x.id === id);
  if (!e) return;
  for (const x of sameCategory(d.events, e)) setGive(d, x.id, e.give?.how ?? "unset", e.give?.min);
}

// ───────────── the numbers ─────────────

export interface GiveRow {
  eventId: string;
  title: string;
  how: "shorter" | "skip" | "unset";
  /** hours of work time it gives today, from now on, and up to `until` (today's included) */
  today: number;
  hours: number;
  /** skipped on these days; for shorter ones, the days it is shorter */
  dates: ISODate[];
}
export interface EventGives {
  until: ISODate;
  time?: string;
  /** in the order they give; each one's hours are on top of the ones before it */
  rows: GiveRow[];
  /** what the rows that count come to: those that are set, or all of them while none is */
  total: { today: number; hours: number };
  /** any event is set to give */
  configured: boolean;
}

type Cap = ReturnType<typeof compileCapacity>[number];
const EPS = 0.01;

export function eventGives(input: PlanInput, now: { date: ISODate; minute: number }, until: { date: ISODate; time?: string }, ticks?: Set<string>): EventGives {
  const first = now.date > input.horizon.start ? now.date : input.horizon.start;
  const last = until.date < input.horizon.end ? until.date : input.horizon.end;
  const none: EventGives = { until: until.date, ...(until.time && { time: until.time }), rows: [], total: { today: 0, hours: 0 }, configured: givingOrder(input.events).length > 0 };
  if (last < first) return none;
  // whole weeks: "at least 2 a week" counts the ones that were, and the ones after the deadline
  const days = dateRange(weekStart(first), addDays(weekStart(last), 6)).filter((d) => d >= input.horizon.start && d <= input.horizon.end);
  // approximate rules need every day of the plan and are the same with or without an event
  // reminders' minutes don't depend on events: worked out once, they are the slow part of a day
  const reminded = new Map(days.map((d) => [d, reminderMinutes(input.work, d, input.horizon.start, ticks, now.date)]));
  const caps = (p: PlanInput, on = days) => compileCapacity({ ...p, capacity: { ...p.capacity, stats: [] }, ticks, reminded, now: { date: now.date, minute: 0 } }, on);
  const inside = (d: ISODate) => d >= first && d <= last;
  const open = (c: Cap, from: number, to: number) => c.windows.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0) / 60;
  /** hours to work `b` has over `a`, from now on and before the deadline */
  const gain = (a: Cap, b: Cap) => {
    const from = a.date === now.date ? now.minute : 0;
    const to = until.time && a.date === until.date ? dueMinute(until.time) : 24 * 60;
    const more = b.capacity - a.capacity;
    return Math.max(0, from > 0 || to < 24 * 60 ? Math.min(more, open(b, from, to) - open(a, from, to)) : more);
  };

  let plan = input;
  let base = caps(plan);
  const rows: GiveRow[] = [];
  const total = { today: 0, hours: 0 };
  const unset = input.events.filter((e) => canGive(e) && giveHow(e) === "unset");
  for (const e of [...givingOrder(input.events), ...unset]) {
    // it changes only the days it is on
    const at = base.map((c) => c.events.filter((o) => o.eventId === e.id));
    const changed = (p: PlanInput, which: boolean[]) => {
      const got = new Map(caps(p, days.filter((_, i) => which[i])).map((c) => [c.date, c]));
      return base.map((c) => got.get(c.date) ?? c);
    };
    let next: PlanInput;
    let after: Cap[];
    let on: boolean[];
    if (e.give?.how === "shorter") {
      const min = e.give.min ?? 5;
      if (lengthOf(e) <= min) continue;
      const end = toMinutes(e.start) + min;
      next = { ...plan, events: plan.events.map((x) => (x.id === e.id ? { ...x, end: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` } : x)) };
      on = base.map((c, i) => inside(c.date) && at[i].length > 0);
      after = changed(next, on);
    } else {
      // an occurrence changed by hand is the user's word on that day: it stays
      const cancel = (ds: ISODate[]): PlanInput => ({ ...plan, eventChanges: [...plan.eventChanges, ...ds.map((date) => ({ id: `give|${e.id}|${date}`, eventId: e.id, date, cancel: true }))] });
      const could = at.map((os, i) => os.length > 0 && inside(base[i].date) && os.every((o) => !o.change && (base[i].date !== now.date || o.start >= now.minute)));
      const off = changed(cancel(days.filter((_, i) => could[i])), could);
      on = base.map(() => false);
      for (const week of new Set(days.map(weekStart))) {
        const mine = days.flatMap((d, i) => (weekStart(d) === week && at[i].length ? [i] : []));
        const best = mine.filter((i) => could[i] && gain(base[i], off[i]) > EPS).sort((a, b) => gain(base[b], off[b]) - gain(base[a], off[a]) || a - b);
        for (const i of best.slice(0, Math.max(0, mine.length - (e.give?.min ?? 0)))) on[i] = true;
      }
      after = base.map((c, i) => (on[i] ? off[i] : c));
      next = cancel(days.filter((_, i) => on[i]));
    }
    const got = base.map((c, i) => (on[i] ? gain(c, after[i]) : 0));
    const hours = got.reduce((a, h) => a + h, 0);
    if (hours <= EPS) continue;
    const today = got[days.indexOf(now.date)] ?? 0;
    rows.push({ eventId: e.id, title: e.title, how: e.give ? (e.give.how as "shorter" | "skip") : "unset", today, hours, dates: days.filter((_, i) => got[i] > EPS) });
    if (e.give || !none.configured) {
      total.today += today;
      total.hours += hours;
    }
    [plan, base] = [next, after];
  }
  return { ...none, rows, total };
}
