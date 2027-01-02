import { addDays, addMonths, fromUTC, monthStart, toUTC, weekdayIndex, type ISODate } from "./dates";
import { toClock } from "./events";
import type { IcsEvent, IcsFile, IcsProblem, IcsRule } from "./ics-read";
import { inZone, type Wall } from "./ics-zones";
import type { CalendarEvent, EventChange } from "./schema";

/**
 * What a calendar file (ics-read.ts) is in a plan: weekly events stay one event that repeats, with its changed and
 * cancelled dates; what repeats in a way the plan has no event for (every month) becomes its dates inside the plan; whole days
 * and moments with no length are no events, so they come as days and as a date with a time.
 *
 * Ids come from the file's own (`ics-` and a short form of the UID), so the same file read again gives the same ids:
 * an event id is any text, so the plan's shape doesn't change for it.
 */
export interface IcsFound {
  /** what its ids start with */
  key: string;
  title: string;
  where?: string;
  category?: string;
  /** `weekly`: repeats in the plan too; `dates`: one or several dates of their own; `day`: whole days; `moment`: a time with no length */
  kind: "weekly" | "dates" | "day" | "moment";
  events: CalendarEvent[];
  changes: EventChange[];
  /** where a changed date is, by the change's id */
  changedWhere: Record<string, string>;
  days: { id: string; from: ISODate; to: ISODate }[];
  moments: { id: string; date: ISODate; time: string }[];
  /** how it repeats in the calendar, when the plan only gets its dates */
  every?: string;
  first: ISODate;
  /** none: it goes on */
  last?: ISODate;
  cancelled?: true;
  free?: true;
  /** shed wrote it: a planned block, an event or a marker, by its id as written in the file */
  shed?: { kind: "block" | "event" | "marker"; id: string };
  /** single dates read as one weekly event: what they'd be called each on its own */
  instead?: string[];
}

export interface IcsPlace {
  horizon: { start: ISODate; end: ISODate };
  /** the zone you live in; null: unknown, times stay as written */
  zone: string | null;
  /** the zone of one day, when it is lived in another */
  zoneOn?: (date: ISODate) => string | undefined;
}

/** A short, steady name for a text (53 bits: enough for every event of a life). */
export function shortHash(s: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const DAY = 24 * 60;
/** One rule gives at most this many single dates. */
const MOST_DATES = 400;

/** The dates a rule gives, from the event's own on, up to `end` (and its COUNT or UNTIL). In the event's own zone. */
export function ruleDates(rule: IcsRule, start: Wall & { zone: string | null }, end: ISODate, home: string | null = null): ISODate[] {
  const u = rule.until && (rule.until.day ? { date: rule.until.date, minute: DAY } : inZone(rule.until, rule.until.zone, start.zone ?? home));
  const last = u && u.date < end ? u.date : end;
  const out: ISODate[] = [];
  const wanted = (d: ISODate) => !rule.byMonth.length || rule.byMonth.includes(Number(d.slice(5, 7)));
  const weekdays = rule.byDay.length ? rule.byDay.map((x) => x.day) : [weekdayIndex(start.date)];
  const inMonth = (first: ISODate): ISODate[] => {
    const n = Math.round((toUTC(addMonths(first, 1)) - toUTC(first)) / 86_400_000);
    const all = Array.from({ length: n }, (_, i) => addDays(first, i));
    let set = all;
    if (rule.byMonthDay.length) set = set.filter((_, i) => rule.byMonthDay.includes(i + 1) || rule.byMonthDay.includes(i - n));
    if (rule.byDay.length)
      set = set.filter((d) => {
        const same = all.filter((x) => weekdayIndex(x) === weekdayIndex(d));
        const i = same.indexOf(d);
        return rule.byDay.some((x) => x.day === weekdayIndex(d) && (!x.n || x.n === i + 1 || x.n === i - same.length));
      });
    if (!rule.byMonthDay.length && !rule.byDay.length) set = all.filter((d) => d.slice(8) === start.date.slice(8));
    return set;
  };
  const pick = (set: ISODate[]) => (rule.bySetPos.length ? set.filter((_, i) => rule.bySetPos.includes(i + 1) || rule.bySetPos.includes(i - set.length)) : set);
  const week = addDays(start.date, -((weekdayIndex(start.date) - rule.weekStart + 7) % 7));
  const month = monthStart(start.date);
  for (let k = 0; k < 20_000; k++) {
    const n = k * rule.interval;
    let set: ISODate[];
    let from: ISODate;
    if (rule.freq === "DAILY") {
      from = addDays(start.date, n);
      set = (!rule.byDay.length || weekdays.includes(weekdayIndex(from))) && wanted(from) ? [from] : [];
    } else if (rule.freq === "WEEKLY") {
      from = addDays(week, 7 * n);
      set = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter((d) => weekdays.includes(weekdayIndex(d)) && wanted(d));
    } else if (rule.freq === "MONTHLY") {
      from = addMonths(month, n);
      set = wanted(from) ? pick(inMonth(from)) : [];
    } else {
      from = `${String(Number(start.date.slice(0, 4)) + n).padStart(4, "0")}-01-01`;
      set = pick((rule.byMonth.length ? [...rule.byMonth].sort((a, b) => a - b) : [Number(start.date.slice(5, 7))]).flatMap((m) => inMonth(`${from.slice(0, 4)}-${String(m).padStart(2, "0")}-01`)));
    }
    if (from > last) return out;
    for (const d of set) {
      if (d < start.date) continue;
      if (d > last || (u && d === u.date && start.minute > u.minute)) return out;
      out.push(d);
      if (rule.count !== undefined && out.length >= rule.count) return out;
    }
  }
  return out;
}

const plural = (n: number, unit: string) => (n === 1 ? `every ${unit}` : `every ${n} ${unit}s`);
const UNIT = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" };

/** A time of the file on your clock, in the zone that day is lived in. One with no zone is that time wherever you are. */
function onYourClock(w: Wall, from: string | null, { zone, zoneOn }: IcsPlace): Wall {
  const h = inZone(w, from, zone);
  const there = from ? zoneOn?.(h.date) : undefined;
  return there ? inZone(w, from, there) : h;
}

/** Whole days, also when written as midnight to midnight (Outlook does). */
const wholeDays = (e: IcsEvent) => (e.start.day ? e.days : e.start.minute === 0 && e.minutes > 0 && e.minutes % DAY === 0 ? e.minutes / DAY : 0);

export function icsInPlan(file: IcsFile, at: IcsPlace): { found: IcsFound[]; problems: IcsProblem[] } {
  const problems = [...file.problems];
  const masters = new Map<string, IcsEvent>();
  const changed = new Map<string, IcsEvent[]>();
  const twice = new Map<string, number>();
  const seen = new Set<string>();
  for (const e of file.events) {
    if (e.instead) {
      changed.set(e.uid, [...(changed.get(e.uid) ?? []), e]);
      continue;
    }
    // the same event under another id (a calendar merged into itself), or the same id again (the later one is the newer)
    const same = JSON.stringify([e.title, e.where, e.start, e.minutes, e.days, e.rule, e.ruleProblem, e.extra, e.except]);
    if (seen.has(same) || masters.has(e.uid)) twice.set(e.title, (twice.get(e.title) ?? 0) + 1);
    if (seen.has(same) && !masters.has(e.uid)) continue;
    seen.add(same);
    masters.set(e.uid, e);
  }
  for (const [what, n] of twice) problems.push({ what, why: `it is in the file ${n === 1 ? "twice" : `${n + 1} times`}; read once` });

  const found: IcsFound[] = [];
  for (const uid of new Set([...masters.keys(), ...changed.keys()])) {
    const f = oneEvent(uid, masters.get(uid), changed.get(uid) ?? [], at, problems);
    if (f) found.push(f);
  }
  return { found: asWeekly(found).sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.title.localeCompare(b.title))), problems };
}

function shedOwn(uid: string): IcsFound["shed"] {
  const m = uid.match(/^(block|event|marker)-(.+)@shed$/);
  if (!m) return undefined;
  const kind = m[1] as "block" | "event" | "marker";
  return { kind, id: kind === "marker" ? m[2] : m[2].replace(kind === "block" ? /-\d{4}-\d{2}-\d{2}-\d+$/ : /-\d{4}-\d{2}-\d{2}$/, "") };
}

function oneEvent(uid: string, master: IcsEvent | undefined, changed: IcsEvent[], at: IcsPlace, problems: IcsProblem[]): IcsFound | null {
  const e = master ?? changed.find((c) => !c.cancelled);
  if (!e) return null;
  const { horizon, zone } = at;
  const key = `ics-${shortHash(uid)}`;
  const shed = shedOwn(uid);
  const f: IcsFound = { key, title: e.title, kind: "dates", events: [], changes: [], changedWhere: {}, days: [], moments: [], first: e.start.date, ...(e.where && { where: e.where }), ...(e.category && { category: e.category }), ...(e.free && { free: true as const }), ...(e.cancelled && { cancelled: true as const }), ...(shed && { shed }) };
  const here = (w: Wall, from: string | null) => onYourClock(w, from, at);
  /** one date of it, as an event, whole days or a moment */
  const single = (x: IcsEvent, date: ISODate, id: string) => {
    const days = wholeDays(x);
    if (days) return void f.days.push({ id, from: date, to: addDays(date, days - 1) });
    const s = here({ date, minute: x.start.minute }, x.start.zone);
    if (x.minutes === 0) return void f.moments.push({ id, date: s.date, time: toClock(s.minute) });
    const end = s.minute + x.minutes;
    const over = Math.ceil(end / DAY) - 1;
    // an event goes on for two weeks at most; longer ones are stretches of days
    if (over > 14) return void f.days.push({ id, from: s.date, to: addDays(s.date, over) });
    f.events.push({ id, title: x.title, category: "", date: s.date, start: toClock(s.minute), end: toClock(end - over * DAY), ...(over > 0 && { endDay: over }) });
  };
  const close = (): IcsFound | null => {
    const starts = [...f.events.map((x) => x.date ?? x.from!), ...f.days.map((d) => d.from), ...f.moments.map((m) => m.date)].sort();
    if (!starts.length) {
      if (!f.cancelled) problems.push({ what: e.title, why: "every date of it is cancelled" });
      return null;
    }
    f.first = starts[0];
    if (f.kind !== "weekly") {
      f.kind = f.events.length ? "dates" : f.days.length ? "day" : "moment";
      f.last = [...f.events.map((x) => addDays(x.date!, x.endDay ?? 0)), ...f.days.map((d) => d.to), ...f.moments.map((m) => m.date)].sort().at(-1);
    }
    return f;
  };
  const dated = (d: ISODate) => `${key}-${d.replaceAll("-", "")}`;
  const onSource = (w: { date: ISODate; minute: number; day?: true; zone: string | null }) => (w.day || !master ? w.date : inZone(w, w.zone, master.start.zone ?? zone).date);

  if (!master) {
    for (const c of changed) if (!c.cancelled) single(c, c.start.date, dated(c.instead!.date));
    return close();
  }
  if (master.ruleProblem) {
    problems.push({ what: master.title, why: `${master.ruleProblem}; only its first date was read` });
  }
  const rule = master.rule;
  const gone = new Set(master.except.map(onSource));
  const moved = new Map(changed.map((c) => [onSource(c.instead!), c] as const));
  if (!rule) {
    single(moved.get(master.start.date) ?? master, (moved.get(master.start.date) ?? master).start.date, key);
  } else {
    const series = repeating(f, master, rule, at);
    if (series) {
      f.kind = "weekly";
      f.first = series.first;
      if (series.last) f.last = series.last;
      for (const d of [...new Set([...gone, ...moved.keys()])].sort()) {
        const on = series.on(d);
        const c = moved.get(d);
        // (dates from before the plan change nothing in it)
        if (!on.length || on.every((x) => x.date < horizon.start)) continue;
        if (c && !c.cancelled && !gone.has(d)) {
          const s = here(c.start, c.start.zone);
          const end = s.minute + c.minutes;
          const [one] = on;
          if (on.length === 1 && !wholeDays(c) && c.minutes > 0 && end <= DAY) {
            const id = `${one.event.id}-${one.date}`;
            const times = toClock(s.minute) !== one.event.start || toClock(end) !== one.event.end;
            const ch: EventChange = { id, eventId: one.event.id, date: one.date, ...(s.date !== one.date && { day: s.date }), ...(times && { start: toClock(s.minute), end: toClock(end) }), ...(c.title !== master.title && { title: c.title }) };
            const elsewhere = c.where && c.where !== master.where;
            if (elsewhere) f.changedWhere[id] = c.where!;
            if (Object.keys(ch).length > 3 || elsewhere) f.changes.push(ch);
            continue;
          }
          single(c, c.start.date, dated(d));
        }
        for (const x of on) f.changes.push({ id: `${x.event.id}-${x.date}`, eventId: x.event.id, date: x.date, cancel: true });
      }
    } else {
      const all = ruleDates(rule, master.start, horizon.end, zone);
      const dates = all.filter((d) => d >= horizon.start && !gone.has(d));
      f.every = plural(rule.interval, UNIT[rule.freq]);
      if (dates.length > MOST_DATES) problems.push({ what: master.title, why: `${dates.length} dates; the first ${MOST_DATES} were read` });
      for (const d of dates.slice(0, MOST_DATES)) {
        const c = moved.get(d);
        if (c?.cancelled) continue;
        single(c ?? master, c ? c.start.date : d, dated(d));
      }
      // none in the plan: said as what it was last, or will be first
      if (!dates.length) {
        const first = all.at(-1) ?? master.start.date;
        single(master, first, dated(first));
      }
    }
  }
  for (const d of master.extra) single({ ...master, start: { ...master.start, minute: d.day ? master.start.minute : d.minute, zone: d.day ? master.start.zone : d.zone } }, d.date, dated(d.date));
  return close();
}

/**
 * A daily or weekly rule as events that repeat in the plan. Every second week is one event for each of its weekdays,
 * every 14 days; one past midnight is two, before and after it; and in a zone whose clock changes on other dates than
 * yours (or for the days you live in another), a part for each stretch with one time. Null: the plan has no such event, so it gets the dates.
 */
function repeating(f: IcsFound, e: IcsEvent, rule: IcsRule, at: IcsPlace) {
  const { horizon, zone } = at;
  const daily = rule.freq === "DAILY";
  if ((!daily && rule.freq !== "WEEKLY") || rule.byMonth.length || wholeDays(e) || e.minutes <= 0 || e.minutes > DAY) return null;
  const n = rule.interval * (daily ? 1 : 7);
  if (n > 365 || (daily && rule.interval > 1 && rule.byDay.length)) return null;
  const weekdays = [...new Set(rule.byDay.length ? rule.byDay.map((d) => d.day) : daily ? [0, 1, 2, 3, 4, 5, 6] : [weekdayIndex(e.start.date)])].sort();
  const ends = rule.count !== undefined || !!rule.until;
  const far = [horizon.end, addDays(e.start.date, 400)].sort()[1];
  const all = ruleDates(rule, e.start, ends ? "2200-01-01" : far, zone);
  if (!all.length) return null;
  const every = rule.interval > 1;
  const lanes = every && !daily ? weekdays.map((w) => all.filter((d) => weekdayIndex(d) === w)).filter((l) => l.length) : [all];
  const made: { event: CalendarEvent; of: Set<ISODate>; off: number }[] = [];
  lanes.forEach((dates, lane) => {
    // where its clock time lands on yours, for the dates in the plan
    const near = dates.filter((d) => d >= horizon.start && d <= horizon.end);
    const parts: { from: ISODate; to?: ISODate; off: number; minute: number }[] = [];
    for (const d of near.length ? near : dates.slice(-1)) {
      const w = onYourClock({ date: d, minute: e.start.minute }, e.start.zone, at);
      const off = Math.round((toUTC(w.date) - toUTC(d)) / 86_400_000);
      const was = parts.at(-1);
      if (was && was.off === off && was.minute === w.minute) was.to = d;
      else parts.push({ from: d, to: d, off, minute: w.minute });
    }
    parts[0].from = dates[0];
    parts.at(-1)!.to = ends ? dates.at(-1) : undefined;
    parts.forEach((p, i) => {
      const id = `${f.key}${lanes.length > 1 ? `-${lane + 1}` : ""}${i ? `-s${i + 1}` : ""}`;
      const of = new Set(dates.filter((d) => d >= p.from && (!p.to || d <= p.to)));
      const end = p.minute + e.minutes;
      const piece = (pid: string, off: number, start: number, stop: number) => {
        const from = addDays(p.from, off);
        const event: CalendarEvent = {
          id: pid,
          title: e.title,
          category: "",
          start: toClock(start),
          end: toClock(stop),
          ...(every ? { everyDays: n, anchor: from } : { weekdays: weekdays.map((w) => (w + off + 7) % 7).sort() }),
          from,
          ...(p.to && { to: addDays(p.to, off) }),
        };
        f.events.push(event);
        made.push({ event, of, off });
      };
      piece(id, p.off, p.minute, Math.min(end, DAY));
      if (end > DAY) piece(`${id}-n`, p.off + 1, 0, end - DAY);
    });
  });
  const firsts = f.events.map((x) => x.from!).sort();
  return {
    first: firsts[0],
    last: ends ? f.events.map((x) => x.to!).sort().at(-1) : undefined,
    /** what the plan has for a date of the series */
    on: (d: ISODate) => made.filter((m) => m.of.has(d)).map((m) => ({ event: m.event, date: addDays(d, m.off) })),
  };
}

/** Universities write a term as one event for each week. Three or more of the same, a whole number of weeks apart, are one weekly event, the weeks without it cancelled. */
function asWeekly(found: IcsFound[]): IcsFound[] {
  const groups = new Map<string, IcsFound[]>();
  const out: IcsFound[] = [];
  for (const f of found) {
    const [e] = f.events;
    if (f.kind !== "dates" || f.events.length !== 1 || f.cancelled || f.every || e.endDay || f.shed?.kind === "block") out.push(f);
    else {
      const k = JSON.stringify([f.title, f.where, f.category, !!f.free, f.shed?.id, weekdayIndex(e.date!), e.start, e.end]);
      groups.set(k, [...(groups.get(k) ?? []), f]);
    }
  }
  for (const all of groups.values()) {
    const list = all.sort((a, b) => (a.first < b.first ? -1 : 1));
    // a pause of more than a month begins another run
    const runs: IcsFound[][] = [];
    for (const f of list) {
      const was = runs.at(-1)?.at(-1);
      if (was && toUTC(f.first) - toUTC(was.first) <= 35 * 86_400_000) runs.at(-1)!.push(f);
      else runs.push([f]);
    }
    runs.forEach((run, i) => {
      const dates = new Set(run.map((f) => f.first));
      const [from, to] = [run[0].first, run.at(-1)!.first];
      const weeks = Math.round((toUTC(to) - toUTC(from)) / (7 * 86_400_000)) + 1;
      if (dates.size < 3 || weeks > dates.size * 2) return void out.push(...run);
      const e = run[0].events[0];
      const key = `ics-w${shortHash(JSON.stringify([run[0].title, weekdayIndex(from), e.start, e.end]))}${i ? `_${i + 1}` : ""}`;
      const event: CalendarEvent = { id: key, title: e.title, category: "", weekdays: [weekdayIndex(from)], start: e.start, end: e.end, from, to };
      const without = Array.from({ length: weeks }, (_, k) => fromUTC(toUTC(from) + k * 7 * 86_400_000)).filter((d) => !dates.has(d));
      out.push({ ...run[0], key, kind: "weekly", events: [event], changes: without.map((date) => ({ id: `${key}-${date}`, eventId: key, date, cancel: true })), first: from, last: to, instead: run.map((f) => f.key) });
    });
  }
  return out;
}
