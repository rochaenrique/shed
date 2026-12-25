import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "./dates";
import { refOf, setDay } from "./date-ref";
import { countsFromDone } from "./reminders";
import { occurrences } from "./repeat";
import type { PlanInput, Work } from "./schema";

/**
 * Where a repeating task stops. It is stored as the template's `deadline` (repeat.ts: the last day an occurrence
 * can start), so every build reads it. Here it is said by its occurrences instead: the 5th, 5 more, the one on
 * Jan 14, two after that one. The deadline set is the last day of the last occurrence's own time, so that one
 * keeps its whole window and the next never starts.
 */
export interface RepeatStop {
  /** the last occurrence's day, and which one it is (1 = the first; 0: a reminder counted from when it's done, by its last day alone) */
  last: ISODate;
  n: number;
  /** what the task's deadline becomes */
  deadline: ISODate;
  /** the day asked for had no occurrence: this is the last one before it */
  moved?: boolean;
}

type Template = Pick<Work, "repeat" | "start" | "deadline" | "reminder">;
const FAR = 10 * 366;
export const MAX_TIMES = 1000;

/** The occurrences from the first, as if it never stopped, up to `until`. */
function days(w: Template, planStart: ISODate, until: ISODate): ISODate[] {
  return w.repeat ? occurrences(w.repeat, w.start ?? planStart, until) : [];
}

/** The nth occurrence's day (1 = the first), and the one after it. */
function nth(w: Template, planStart: ISODate, n: number): [ISODate, ISODate] | null {
  if (!w.repeat || !Number.isInteger(n) || n < 1 || n > MAX_TIMES) return null;
  const first = w.start ?? planStart;
  // weekdays every k weeks: at least one in each k weeks
  const all = occurrences(w.repeat, first, addDays(first, (n + 1) * Math.max(w.repeat.every, 7) + 7));
  return all.length > n ? [all[n - 1], all[n]] : null;
}

/** Stops with the nth occurrence (none for a reminder counted from when it's done: its days aren't known ahead). */
export function stopAfter(w: Template, planStart: ISODate, n: number): RepeatStop | null {
  if (countsFromDone(w)) return null;
  const at = nth(w, planStart, n);
  if (!at) return null;
  const [last, next] = at;
  const r = w.repeat!;
  const due = addDays(last, r.window ?? (r.weekdays?.length ? 0 : r.every - 1));
  return { last, n, deadline: due < next ? due : addDays(next, -1) };
}

/** Stops with the occurrence on `day` (or the last one before it), or `plus` after that one. */
export function stopAt(w: Template, planStart: ISODate, day: ISODate, plus = 0): RepeatStop | null {
  if (countsFromDone(w)) return plus || day < (w.start ?? planStart) ? null : { last: day, n: 0, deadline: day };
  const before = days(w, planStart, day);
  if (!before.length) return null;
  const s = stopAfter(w, planStart, before.length + plus);
  return s && { ...s, ...(before[before.length - 1] !== day && { moved: true }) };
}

/** Where it stops now; null when it goes on (or doesn't repeat). */
export function stopOf(w: Template, planStart: ISODate): { last: ISODate; n: number } | { last: null; n: 0 } | null {
  if (!w.repeat || !w.deadline) return null;
  if (countsFromDone(w)) return { last: w.deadline, n: 0 };
  const all = days(w, planStart, w.deadline);
  return all.length ? { last: all[all.length - 1], n: all.length } : { last: null, n: 0 };
}

/** Its next occurrences from `from`, with which one each is: what "the one on…" is picked from. */
export function upcoming(w: Template, planStart: ISODate, from: ISODate, count: number): { date: ISODate; n: number }[] {
  if (!w.repeat || countsFromDone(w)) return [];
  const first = w.start ?? planStart;
  const start = from > first ? from : first;
  const all = days(w, planStart, addDays(start, Math.min(FAR, (count + 1) * Math.max(w.repeat.every, 7))));
  return all.map((date, i) => ({ date, n: i + 1 })).filter((o) => o.date >= start).slice(0, count);
}

export type StopRead = { ok: true; stop: RepeatStop | null } | { ok: false; error: string };

const HOW = 'Say "after 5", "5 more", "at Jan 14", "2 after Jan 14", "before Jan 14" or "never".';
const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };

/**
 * Reads where to stop: "after 5", "5 times", "the 5th" (counted from its first one); "5 more" (from today);
 * "at Jan 14", "with the one on Jan 14", "Jan 14"; "2 after Jan 14", "2 after the one on Jan 14"; "before Jan
 * 14"; "never". A day can be anything `readDay` takes ("fri", "the day before Exam"). `here`: the occurrence
 * meant by "this one" ("2 after this").
 */
export function readStop(raw: string, w: Template, ctx: { planStart: ISODate; today: ISODate; readDay: (t: string) => ISODate | null; here?: ISODate }): StopRead {
  const t = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^(?:the )?(?:repeat )?(?:stops?|ends?|until|till)\s+(?:it\s+|repeating\s+)?/, "");
  if (!t) return { ok: false, error: HOW };
  if (!w.repeat) return { ok: false, error: "It doesn't repeat." };
  if (/^(never|no end|no stop|forever|go on|goes on)$/.test(t)) return { ok: true, stop: null };
  const byDay = countsFromDone(w) ? 'It counts from when it\'s done, so say its last day: "at Jan 14", "before Jan 14" or "never".' : null;
  const done = (s: RepeatStop | null, why: string): StopRead => (s ? { ok: true, stop: s } : { ok: false, error: byDay ?? why });
  const times = (n: number) => done(stopAfter(w, ctx.planStart, n), `Between 1 and ${MAX_TIMES} times.`);

  const more = t.match(/^(?:after |in )?(\d+) more(?: times?| occurrences?)?$/);
  if (more) {
    if (Number(more[1]) < 1) return { ok: false, error: `Between 1 and ${MAX_TIMES} times.` };
    const past = days(w, ctx.planStart, addDays(ctx.today, -1)).length;
    return times(past + Number(more[1]));
  }
  const count = t.match(/^(?:after |at |with |on )?(?:the )?(\d+)(?:st|nd|rd|th|x| times?| occurrences?| iterations?)?(?: (?:one|time|occurrence|iteration))?$/);
  if (count) return times(Number(count[1]));
  const ord = t.match(/^(?:after |at |with |on )?the (\w+)(?: (?:one|time|occurrence|iteration))?$/) ?? t.match(/^(\w+)(?: (?:one|time|occurrence|iteration))$/);
  if (ord && ORD[ord[1]]) return times(ORD[ord[1]]);

  // a day: the occurrence on it
  const dayOf = (x: string): ISODate | null => {
    const s = x.replace(/^(?:the )?(?:one|time|occurrence|iteration)(?: that)?(?: starts?| starting)? (?:on|at|of) /, "").replace(/^(?:on|at) /, "");
    if (/^(this|this one|here)$/.test(s)) return ctx.here ?? null;
    return ctx.readDay(s);
  };
  const first = w.start ?? ctx.planStart;
  const at = (x: string, plus: number, strict = false): StopRead => {
    const d = dayOf(x);
    if (!d) return { ok: false, error: /this|here/.test(x) && !ctx.here ? "“This one” is for one occurrence: open one first, or say its date." : `Can't read “${x}” as a day. ${HOW}` };
    return done(stopAt(w, ctx.planStart, strict ? addDays(d, -1) : d, plus), `Its first one is ${dayName(first)}: that leaves none. Delete the task instead.`);
  };
  const plus = t.match(/^(\d+) (?:times? |occurrences? |iterations? |more )?after (.+)$/);
  if (plus) return at(plus[2], Number(plus[1]));
  const before = t.match(/^before (.+)$/);
  if (before) return at(before[1], 0, true);
  return at(t.replace(/^(?:at|on|with|after) /, ""), 0);
}

const dayName = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;

/** "the last one is Thu Jan 14 (5 times)", for people. */
export function stopText(s: { last: ISODate | null; n: number; moved?: boolean } | null): string {
  if (!s) return "never stops";
  if (!s.last) return "ends before its first one";
  // counted from when it's done (reminders.ts): the last day it can be due, not how many
  if (!s.n) return `none due after ${dayName(s.last)}`;
  return `last one ${dayName(s.last)} (${s.n === 1 ? "once" : `${s.n} times`})`;
}

/**
 * Sets where the repeating task `id` stops (null: it goes on). What was fixed or removed on occurrences after
 * that goes too: they no longer happen.
 */
export function setStop(d: PlanInput, id: string, stop: RepeatStop | null): void {
  const w = d.work.find((x) => x.id === id);
  if (!w?.repeat) return;
  setDay(w, "deadline", stop?.deadline);
  if (!stop) return;
  // a reminder that ends the day it starts reads as one with no end (migrate.ts): it's a reminder for once
  if (w.reminder && w.deadline === w.start) {
    delete w.repeat;
    setDay(w, "deadline", undefined);
  }
  const mine = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const x of d.work) if (x.parent && mine.has(x.parent) && !mine.has(x.id)) grew = !!mine.add(x.id);
  }
  const gone = (occ: string) => {
    const at = occ.lastIndexOf("@");
    return at > 0 && mine.has(occ.slice(0, at)) && occ.slice(at + 1) > stop.last;
  };
  d.locks = d.locks.filter((l) => !gone(l.workId));
  if (d.dismissed) d.dismissed = d.dismissed.filter((x) => !gone(x));
}

/** The repeating task an occurrence comes from, and the occurrence's day: "id@2026-12-14", or a part's copy. */
export function seriesOf(work: Work[], id: string): { template: Work; date: ISODate } | null {
  const at = id.lastIndexOf("@");
  const date = id.slice(at + 1);
  if (at < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const byId = new Map(work.map((w) => [w.id, w]));
  for (let w = byId.get(id.slice(0, at)); w; w = w.parent ? byId.get(w.parent) : undefined) if (w.repeat) return { template: w, date };
  return null;
}

/** Does its end follow something else (a marker, "the day before Exam")? */
export const stopFollows = (w: Work) => !!refOf(w, "deadline");
