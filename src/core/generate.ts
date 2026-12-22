import { addDays, dateRange, weekdayIndex, weekStart, type ISODate } from "./dates";
import { findProject } from "./projects";
import { commutesOn, isTail, occurrencesOn, toClock, type Occurrence } from "./events";
import { asTemplates, repeatedWork } from "./repeat";
import { genName } from "./gen-name";
import { addToCell, aggregateName, type Lazy } from "./lazy";
import type { CalendarEvent, PlanInput, Series, Work } from "./schema";

/**
 * Work generated from events (TODO 8, 12, A, B, E). Each occurrence of an
 * event gets small tasks with a window relative to it: from the event's own
 * `generates` ("prep 15m the day before"), and from its project's series
 * rules for occurrences of a kind ("theory: review 1h until next theory").
 * Cancelled and replaced occurrences generate nothing, so holidays clean up
 * on their own.
 *
 * Occurrences carry labels: the project, a kind (the event's default, by
 * position in the week, changes from a date, or the series' sequence) and a
 * topic (from the sequence). Windows can end at the next occurrence.
 *
 * The tasks are not stored: compile adds them, with ids `eventId@date#n` so
 * pins and logged hours stick to an occurrence.
 */
export type Generator = NonNullable<CalendarEvent["generates"]>[number];

/** Generated work gets its own colour, so it doesn't look like the event it came from. */
export const GENERATED_COLOR = "#fb923c";

/**
 * The name an event's generator gives its tasks' ids: its own `id`, else its position (plans from before
 * generators had ids), so a logged hour stays on "Pack" when the row above it is removed.
 */
export const genTag = (g: { id?: string }, position: number) => g.id ?? String(position);

/**
 * Gives every generator an id (a legacy one keeps the position it had, which is what its tasks are called), so
 * removing or reordering rows afterwards doesn't hand one's logged time and pins to another.
 */
export function withGenIds<T extends { id?: string }>(gens: T[] | undefined): (T & { id: string })[] {
  return (gens ?? []).map((g, k) => ({ ...g, id: genTag(g, k) }));
}

export const generatedId = (eventId: string, date: ISODate, i: number | string) => `${eventId}@${date}#${i}`;
export const groupId = (eventId: string) => `gen:${eventId}`;
export const projectGroupId = (name: string) => `proj:${name}`;

/** One occurrence with its labels. */
export interface Labeled {
  event: CalendarEvent;
  date: ISODate;
  /** moved here from its usual day (EventChange.day): that date, which its generated tasks' ids keep */
  movedFrom?: ISODate;
  start: number;
  /** when it ends (minutes), after a one-off time change */
  end: number;
  /** the day it ends on, when that's a later one (an event across days) */
  endDate?: ISODate;
  /** the project's name (the event's `project`), or null */
  project: string | null;
  kind: string | null;
  topic: string | null;
  /** 1-based position among the project's occurrences in its calendar week */
  nth: number;
  /** cancelled or replaced: counts for the week position only */
  gone?: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/**
 * Every occurrence from `from` to `to`, grouped by project (or by event when
 * it has none), in time order, with kinds and topics resolved. Cancelled and
 * replaced occurrences (a holiday, an exam in a class slot) are left out, but
 * still count for the position in their week, so a cancelled Tuesday doesn't
 * turn Friday's lab into the week's first (theory) class. The sequence skips
 * them: the next topic goes to the next class that happens.
 */
export function labeledOccurrences(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon" | "series">, from: ISODate, to: ISODate): Map<string, Labeled[]> {
  // the calendar is laid out day by day here (most of the cost of generated tasks). Views ask
  // again on every edit; an edit keeps unchanged parts of the plan as the same objects
  // (use-planner's shareEqual), so a task edit finds the result for the same calendar here.
  // Callers only read the result.
  const key = [input.events, input.eventChanges, input.holidays, input.horizon, input.series, from, to];
  const hit = labeledCache.find((c) => c.key.every((k, i) => k === key[i]));
  if (hit) return hit.out;
  const out = labeledOccurrencesFresh(input, from, to);
  labeledCache.unshift({ key, out });
  labeledCache.length = Math.min(labeledCache.length, 4);
  return out;
}
const labeledCache: { key: unknown[]; out: Map<string, Labeled[]> }[] = [];
const NO_SERIES: NonNullable<PlanInput["series"]> = [];

function labeledOccurrencesFresh(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon" | "series">, from: ISODate, to: ISODate): Map<string, Labeled[]> {
  const groups = new Map<string, Labeled[]>();
  const byId = new Map(input.events.map((e) => [e.id, e]));
  for (const date of dateRange(from, to))
    for (const o of occurrencesOn(input, date, true)) {
      // moved to another day: it counts there, once
      // (and an event across days once, on the day it starts)
      if (o.movedTo || isTail(o)) continue;
      const e = byId.get(o.eventId)!;
      const key = e.project ? `p:${norm(e.project)}` : `e:${e.id}`;
      const list = groups.get(key) ?? [];
      const gone = !!o.cancelled || o.change === "replaced";
      list.push({ event: e, date, ...(o.movedFrom && { movedFrom: o.movedFrom }), start: o.start, end: o.span?.end ?? o.end, ...(o.span && { endDate: o.span.endDate }), project: e.project ?? null, kind: e.kind ?? null, topic: null, nth: 0, ...(gone && { gone: true }) });
      groups.set(key, list);
    }
  for (const [key, list] of groups) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start));
    const s = key.startsWith("p:") ? input.series.find((x) => `p:${norm(x.project)}` === key) : undefined;
    let week = "";
    let n = 0;
    let i = -1;
    list.forEach((o) => {
      const w = weekStart(o.date);
      n = w === week ? n + 1 : 1;
      week = w;
      o.nth = n;
      if (o.gone) return;
      i++;
      if (!s) return;
      if (s.byPosition?.length) o.kind = s.byPosition[Math.min(n, s.byPosition.length) - 1] ?? o.kind;
      const seq = s.sequence?.[i];
      if (seq?.kind) o.kind = seq.kind;
      if (seq?.topic) o.topic = seq.topic;
      for (const c of s.changes ?? []) if (o.date >= c.from && (!c.to || o.date <= c.to) && (c.weekday === undefined || c.weekday === weekdayIndex(o.date))) o.kind = c.kind;
    });
    groups.set(
      key,
      list.filter((o) => !o.gone),
    );
  }
  return groups;
}

/**
 * With `lazy` (compile's lazy pass, lazy.ts), occurrences from `lazy.from` on without state of their
 * own are summed into one task per series and far cell instead (listed in `lazy.made`, and returned).
 */
export function generatedWork(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon" | "work" | "series" | "generatedNames" | "dismissed" | "lengths" | "places" | "travel">, lazy?: Lazy): Work[] {
  const list = made(input, lazy);
  return withLengths(withoutDismissed(lazy?.made.size ? [...list, ...[...lazy.made.values()].map((a) => a.work)] : list, input.dismissed), input.lengths);
}

/** The occurrences given a length of their own (block-length.ts). */
function withLengths(list: Work[], lengths: PlanInput["lengths"]): Work[] {
  if (!lengths?.length) return list;
  const own = new Map(lengths.map((l) => [l.workId, l.hours]));
  return list.map((w) => (own.has(w.id) && w.demand.kind === "fixed" ? { ...w, demand: { kind: "fixed", hours: own.get(w.id)! } } : w));
}

/** Generated tasks minus those removed one by one (and the parts of a removed group). */
function withoutDismissed(list: Work[], dismissed: string[] | undefined): Work[] {
  if (!dismissed?.length) return list;
  const gone = new Set(dismissed);
  for (let grew = true; grew; ) {
    grew = false;
    for (const w of list)
      if (!gone.has(w.id) && w.parent !== undefined && gone.has(w.parent)) {
        gone.add(w.id);
        grew = true;
      }
  }
  return list.filter((w) => !gone.has(w.id));
}

function made(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon" | "work" | "series" | "generatedNames" | "places" | "travel">, lazy?: Lazy): Work[] {
  const series = input.series ?? NO_SERIES;
  // the time a class (with its buffer) is over, including the commute that leaves right after it
  const tripsOn = new Map<string, Occurrence[]>();
  const doneBy = (date: string, end: number): number => {
    if (!input.places?.length) return Math.min(24 * 60, end);
    if (!tripsOn.has(date)) tripsOn.set(date, commutesOn(input, date));
    const trip = tripsOn.get(date)!.find((c) => c.start === end);
    return Math.min(24 * 60, trip ? trip.end : end);
  };
  const repeats = repeatedWork(input, lazy);
  if (!input.events.some((e) => e.generates?.length) && !series.some((s) => s.rules.length)) return repeats;
  const out: Work[] = [];
  const projectGroups = new Map<string, Work>();
  const eventGroups = new Set<string>();
  // look back far enough for windows that end inside the plan, and for the sequence to count from its start
  const earliest = [addDays(input.horizon.start, -60), ...input.events.flatMap((e) => (e.from ? [e.from] : []))].sort()[0];
  const groups = labeledOccurrences({ ...input, series }, earliest, addDays(input.horizon.end, 60));

  for (const [key, list] of groups) {
    const s = key.startsWith("p:") ? series.find((x) => `p:${norm(x.project)}` === key) : undefined;
    list.forEach((o, i) => {
      const gens: { g: Generator; tag: string }[] = [
        ...(o.event.generates ?? []).map((g, k) => ({ g, tag: genTag(g, k) })),
        ...(s?.rules ?? []).flatMap((r, k) => (r.kind === undefined || norm(r.kind) === norm(o.kind ?? "") ? [{ g: r.generates, tag: `s${k}` }] : [])),
      ];
      for (const { g, tag } of gens) {
        // "after" counts from the day it ends
        const ends = o.endDate ?? o.date;
        const start = addDays(g.from >= 0 && g.edge !== "start" ? ends : o.date, g.from);
        let end = addDays(g.to >= 0 && g.edge !== "start" ? ends : o.date, g.to);
        if (g.until) {
          // the next occurrence of that kind (any kind without one), in this project or of this event
          const next = list.slice(i + 1).find((x) => (g.until!.kind ? norm(x.kind ?? "") === norm(g.until!.kind) : true) && (o.project ? true : x.event.id === o.event.id));
          if (next) end = g.until.on ? next.date : addDays(next.date, -1);
          if (end < start) end = start;
        }
        if (end < input.horizon.start || start > input.horizon.end) continue;
        const label = `${capital(g.name)}${g.topic !== false && o.topic ? `: ${o.topic}` : ""}`;
        for (const p of g.projects?.length ? g.projects : o.project ? [o.project] : [null]) {
          const found = p === null ? undefined : findProject(input.work, p);
          const parent = p === null ? groupId(o.event.id) : (found?.id ?? projectGroupId(p));
          if (p !== null && !found && !projectGroups.has(p)) projectGroups.set(p, { id: parent, name: p, color: GENERATED_COLOR, demand: { kind: "fixed", hours: 0 } });
          if (p === null) eventGroups.add(o.event.id);
          // a moved occurrence's tasks keep their ids (and what was logged on them); their dates follow it
          const id = generatedId(o.event.id, o.movedFrom ?? o.date, tag) + (p === null ? "" : `:${p}`);
          const [from, to] = [start < input.horizon.start ? input.horizon.start : start, end > input.horizon.end ? input.horizon.end : end];
          // "before start", the same day: ahead of the event (a preference, like `when`); "after end" waits for it (below)
          const beforeIt = g.edge === "start" && g.from === 0 && g.to === 0 && !g.until && !g.when && o.start - (o.event.before ?? 0) > 0 ? { when: `00:00-${toClock(o.start - (o.event.before ?? 0))}` } : undefined;
          // far out and nothing of its own: summed with the series' other occurrences in its cell (lazy.ts)
          if (lazy && from >= lazy.from && !lazy.keep.has(id)) {
            addToCell(lazy, {
              series: o.event.id,
              suffix: `#${tag}${p === null ? "" : `:${p}`}`,
              id,
              base: { parent, color: found?.color ?? GENERATED_COLOR, ...(g.when && { when: g.when }), ...beforeIt },
              name: (n, cell) => aggregateName(`${capital(g.name)} · ${p === null ? o.event.title : p}`, n, cell),
              start: from,
              deadline: to,
              unit: [{ kind: "fixed", hours: g.hours, ...(g.min !== undefined && { min: g.min }), ...(g.max !== undefined && { max: g.max }) }],
            });
            continue;
          }
          out.push({
            id,
            parent,
            name: genName(p === null ? `${label} · ${o.event.title}` : label, o.date, s?.generatedNames ?? input.generatedNames),
            color: found?.color ?? GENERATED_COLOR,
            start: from,
            deadline: to,
            // made after the class: on the class's day, only once it (and its buffer) is over
            ...(start === ends && start >= input.horizon.start && g.edge !== "start" && { notBefore: { date: ends, minute: doneBy(ends, o.end + (o.event.after ?? 0)) } }),
            demand: { kind: "fixed", hours: g.hours, ...(g.min !== undefined && { min: g.min }), ...(g.max !== undefined && { max: g.max }) },
            ...(g.when && { when: g.when }),
            ...beforeIt,
          });
        }
      }
    });
  }
  const groupsOut = [...eventGroups].map((id) => ({ id: groupId(id), name: `${input.events.find((e) => e.id === id)!.title} (from events)`, color: GENERATED_COLOR, demand: { kind: "fixed" as const, hours: 0 } }));
  // projects named by generated work that the plan doesn't have yet
  return [...projectGroups.values(), ...groupsOut, ...out, ...repeats];
}

export type { Series };

/** The plan with generated work added (lazy: see generatedWork). */
export function withGenerated<T extends PlanInput>(input: T, lazy?: Lazy): T {
  const gen = generatedWork(input, lazy);
  // a repeating task is the template of its occurrences: no time of its own
  return gen.length ? { ...input, work: [...asTemplates(input.work), ...gen] } : input;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "day before" · "same day" · "within 2 days after" · "1-3 days before" */
export function windowToText(from: number, to: number): string {
  const n = (k: number) => (Math.abs(k) === 1 ? "1 day" : `${Math.abs(k)} days`);
  if (from === to) return from === 0 ? "same day" : from === -1 ? "day before" : from === 1 ? "day after" : `${n(from)} ${from < 0 ? "before" : "after"}`;
  if (from === 0 && to > 0) return `within ${n(to)} after`;
  if (to === -1 && from < -1) return `within ${n(from)} before`;
  if (from < 0 && to < 0) return `${-to}-${-from} days before`;
  if (from > 0 && to > 0) return `${from}-${to} days after`;
  return `${from}..${to} days`;
}

export function parseWindow(raw: string): { from: number; to: number } | null {
  const t = raw.trim().toLowerCase();
  if (t === "same day" || t === "on the day") return { from: 0, to: 0 };
  if (t === "day before" || t === "the day before") return { from: -1, to: -1 };
  if (t === "day after" || t === "the day after") return { from: 1, to: 1 };
  let m = t.match(/^within\s+(\d+)\s+days?\s+(before|after)$/);
  if (m) return m[2] === "after" ? { from: 0, to: Number(m[1]) } : { from: -Number(m[1]), to: -1 };
  m = t.match(/^(\d+)(?:\s*-\s*(\d+))?\s+days?\s+(before|after)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    return m[3] === "after" ? { from: Math.min(a, b), to: Math.max(a, b) } : { from: -Math.max(a, b), to: -Math.min(a, b) };
  }
  m = t.match(/^(-?\d+)\.\.(-?\d+)\s+days$/);
  if (m && Number(m[1]) <= Number(m[2])) return { from: Number(m[1]), to: Number(m[2]) };
  return null;
}
