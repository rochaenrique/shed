/**
 * Searching events (their occurrences) and markers, in the task search's language (task-query.ts):
 *
 *   exam, exams           a category (an event's, or a marker's kind); "events", "markers"
 *   first exam            also last, next, second, 3rd: one of what matches, in date order
 *   january, week 2 of january, jan 5-20, this week, next month, next friday, in 2028,
 *   after Exam, before the trip, once I return        the dates (date-span.ts)
 *   #SO  p:SO             of a project
 *   lab, "room 4", -lab   words in the title, category or project
 *
 * A year alone ("exam 2028") counts right after a category, "events" or "markers", unless something has that in its
 * title; after any other word it is a word ("Report 2028").
 *
 * With no date the search looks from today on. Words that only mean something for a task (overdue, done, due,
 * <1h…) match no event. Occurrences are made day by day as the Routine calendar and compile make them
 * (events.ts `layDay`: changes, moves, holidays, flexible times), only inside the dates asked, only on days one
 * of the events the words can match happens, and no further than the picker needs.
 */
import { addDays, formatShort, type ISODate } from "./dates";
import { readSpan, readYear, type SpanPlan } from "./date-span";
import { happensOn, isTail, layDay, wholeEnd, type Occurrence } from "./events";
import { countdownText, daysUntil, eventProject, markerProject } from "./project-link";
import { type Lit, litTerms } from "./lit";
import { fold, hay, taskOnly, tokenize, wordIn, type QueryChip, type Tok } from "./task-query";
import type { CalendarEvent, DateRef, Marker, PlanInput, Work } from "./schema";

export type EventPlan = SpanPlan &
  Pick<PlanInput, "events" | "eventChanges" | "markers" | "work" | "horizon"> &
  Partial<Pick<PlanInput, "holidays" | "places" | "travel" | "series" | "locks" | "commuteWork" | "overlaps">>;

export interface Hit {
  key: string;
  kind: "event" | "marker";
  /** the event's or marker's id */
  id: string;
  date: ISODate;
  /** an event: the date the occurrence is kept under (its usual day when moved here) */
  on: ISODate;
  /** minutes since midnight (`end` past 24:00 for an event across days) */
  start?: number;
  end?: number;
  title: string;
  category: string;
  project?: Work;
  /** not happening on this date */
  off: boolean;
  /** what differs from usual: "cancelled", "moved from Jan 5"… */
  note?: string;
}

export interface EventQuery {
  /** false: the query asks something only a task has */
  applies: boolean;
  /** it names a date, a place in the order, a category or a project: an event search, not just a name */
  structured: boolean;
  words: Tok[];
  categories: string[];
  notCategories: string[];
  projects: { q: string; neg: boolean }[];
  /** "events" or "markers" alone */
  only?: "event" | "marker";
  from?: ISODate;
  to?: ISODate;
  not: { from?: ISODate; to?: ISODate }[];
  /** the nth match, from the start or the end */
  order?: { n: number; end: boolean };
  chips: QueryChip[];
  error?: string;
}

const ORDER: Record<string, { n: number; end: boolean }> = {};
(
  [
    [1, false, "first next primer primero primera proximo proxima siguiente"],
    [1, true, "last latest ultimo ultima"],
    [2, false, "second segundo segunda"],
    [3, false, "third tercer tercero tercera"],
    [4, false, "fourth cuarto cuarta"],
    [5, false, "fifth quinto"],
    [6, false, "sixth"],
    [7, false, "seventh"],
    [8, false, "eighth"],
    [9, false, "ninth"],
    [10, false, "tenth"],
  ] as const
).forEach(([n, end, words]) => words.split(" ").forEach((w) => (ORDER[w] = { n, end })));

const FILLER = new Set(["the", "a", "an", "all", "my", "in", "of", "on", "de", "del", "el", "la", "los", "las", "mi", "mis"]);
const ALIAS: Record<string, string> = { examen: "exam", examenes: "exam", clase: "class", clases: "class" };

/** The categories the plan uses (and its markers' kinds), lower case. */
export function eventCategories(plan: Pick<EventPlan, "events" | "eventChanges" | "markers">): string[] {
  const all = [...plan.events.map((e) => e.category), ...plan.eventChanges.map((c) => c.category ?? ""), ...plan.markers.map((m) => (m.kind === "other" ? "" : m.kind))];
  return [...new Set(all.map((c) => c.trim().toLowerCase()).filter(Boolean))].sort();
}

/** "exams" is the category "exam"; "classes" is "class". */
function categoryOf(word: string, categories: string[]): string | undefined {
  const k = ALIAS[word] ?? word;
  return categories.find((c) => [c, `${c}s`, `${c}es`].includes(k) || c === `${k}s`);
}

const ONLY = /^(events?|eventos?|markers?)$/;

/** Something's title says it ("exam 2028"). */
const titled = (plan: EventPlan, text: string) => [...plan.events, ...plan.eventChanges, ...plan.markers].some((x) => fold(x.title ?? "").includes(text));

export function parseEventQuery(q: string, plan: EventPlan, today: ISODate): EventQuery {
  const t = tokenize(q);
  const categories = eventCategories(plan);
  const out: EventQuery = { applies: true, structured: false, words: [], categories: [], notCategories: [], projects: [], not: [], chips: [] };
  const projectChips: QueryChip[] = [];
  const textChips: QueryChip[] = [];
  const addSpan = (from: ISODate | undefined, to: ISODate | undefined, neg: boolean) => {
    if (neg) return void out.not.push({ from, to });
    if (from && (!out.from || from > out.from)) out.from = from;
    if (to && (!out.to || to < out.to)) out.to = to;
  };
  for (let i = 0; i < t.length; i++) {
    const tok = t[i];
    if (tok.quoted) {
      out.words.push(tok);
      textChips.push({ label: `"${tok.raw}"`, neg: tok.neg, text: true });
      continue;
    }
    const k = tok.k;
    const project = k.match(/^(?:#|(?:p|project|in):)(.+)$/);
    if (project) {
      out.projects.push({ q: project[1], neg: tok.neg });
      projectChips.push({ label: `#${tok.raw.replace(/^#|^\w+:/, "")}`, neg: tok.neg });
      out.structured = true;
      continue;
    }
    const before = t[i - 1];
    const kind = before && !before.quoted && (ONLY.test(before.k) || !!categoryOf(before.k, categories));
    const year = kind && !titled(plan, `${before.k} ${k}`) ? readYear(tok) : null;
    const read = year ? { span: year, n: 1 } : readSpan(t, i, today, plan);
    if (read && "span" in read) {
      const { from, to, label } = read.span;
      addSpan(from, to, tok.neg);
      out.chips.push({ label, neg: tok.neg });
      out.structured = true;
      i += read.n - 1;
      continue;
    }
    if (read) out.error ??= read.error;
    if (taskOnly(k) || k.startsWith("is:") || (k === "no" && t[i + 1]?.k === "due")) {
      out.applies = false;
      continue;
    }
    const nth = k.match(/^(\d+)(?:st|nd|rd|th)$/);
    const order = ORDER[k] ?? (nth && Number(nth[1]) > 0 ? { n: Number(nth[1]), end: false } : undefined);
    if (order && !tok.neg) {
      out.order = order;
      out.chips.push({ label: k });
      out.structured = true;
      continue;
    }
    if (ONLY.test(k)) {
      out.only = k.startsWith("m") ? "marker" : "event";
      out.structured = true;
      continue;
    }
    const category = categoryOf(k, categories);
    if (category) {
      (tok.neg ? out.notCategories : out.categories).push(category);
      out.chips.push({ label: category, neg: tok.neg });
      out.structured = true;
      continue;
    }
    if (FILLER.has(k) && !tok.neg) continue;
    out.words.push(tok);
    textChips.push({ label: tok.raw, neg: tok.neg, text: true });
  }
  out.chips.push(...projectChips, ...textChips);
  return out;
}

/** The letters of a title or a category it matched: its words, the kinds it names and the projects. */
export const eventLit = (q: EventQuery): Lit => litTerms([...q.words.filter((w) => !w.neg).map((w) => ({ text: w.k, exact: w.quoted })), ...q.categories.map((text) => ({ text })), ...q.projects.filter((p) => !p.neg).map((p) => ({ text: p.q }))]);

export interface EventFilter {
  category?: string;
  projectId?: string;
  from?: ISODate;
  to?: ISODate;
}

/** "Sun Dec 13" is the list's business; here the plain date is enough. */
const short = formatShort;

export function runEventQuery(q: EventQuery, plan: EventPlan, today: ISODate, opts: { limit?: number; filter?: EventFilter } = {}): { hits: Hit[]; more: boolean } {
  const none = { hits: [], more: false };
  if (!q.applies || q.error) return none;
  const limit = opts.limit ?? 200;
  const f = opts.filter ?? {};
  const projectIn = (p: Work | undefined, want: string) => {
    if (!p) return false;
    const n = fold(p.name);
    const c = want.replace(/[^a-z0-9]/g, "");
    return n.startsWith(want) || (c.length > 0 && n.replace(/[^a-z0-9]/g, "").startsWith(c)) || n.split(/[^a-z0-9]+/).some((w) => w.startsWith(want));
  };
  const matches = (title: string, category: string, project: Work | undefined) => {
    const cat = category.trim().toLowerCase();
    // a category word also finds what says it in its title and has no category of its own
    const says = (c: string) => cat === c || (!cat && fold(title).split(/[^a-z0-9]+/).includes(c));
    if (q.categories.length && !q.categories.some(says)) return false;
    if (q.notCategories.some(says)) return false;
    if (f.category && cat !== f.category) return false;
    if (f.projectId && project?.id !== f.projectId) return false;
    const yes = q.projects.filter((p) => !p.neg);
    if (yes.length && !yes.some((p) => projectIn(project, p.q))) return false;
    if (q.projects.some((p) => p.neg && projectIn(project, p.q))) return false;
    if (!q.words.length) return true;
    const h = hay([title, category, project?.name ?? ""].join(" \u0001 "));
    return q.words.every((w) => (w.quoted || w.neg ? h.text.includes(w.k) : wordIn(w.k, h)) !== w.neg);
  };

  const markers = new Map<ISODate, Marker[]>();
  if (q.only !== "event")
    for (const m of plan.markers) if (matches(m.title, m.kind === "other" ? "" : m.kind, markerProject(plan, m))) markers.set(m.date, [...(markers.get(m.date) ?? []), m]);

  // the events that can match at all, as usual or as some change leaves them
  const changes = new Map<string, typeof plan.eventChanges>();
  for (const c of plan.eventChanges) changes.set(c.eventId, [...(changes.get(c.eventId) ?? []), c]);
  const projects = new Map<string, Work | undefined>(plan.events.map((e) => [e.id, e.projectId || e.project ? eventProject(plan, e) : undefined]));
  const events = new Map<string, CalendarEvent>();
  if (q.only !== "marker")
    for (const e of plan.events) {
      const p = projects.get(e.id);
      if (matches(e.title, e.category, p) || changes.get(e.id)?.some((c) => (c.title !== undefined || c.category !== undefined) && matches(c.title ?? e.title, c.category ?? e.category, p))) events.set(e.id, e);
    }
  if (!events.size && !markers.size) return none;
  const movedTo = new Set(plan.eventChanges.filter((c) => c.day && !c.cancel && events.has(c.eventId)).map((c) => c.day!));

  // the dates to look at: everything dated, whether inside the plan's own days or not
  const dated = [...plan.markers.map((m) => m.date), ...plan.events.flatMap((e) => (e.date ? [e.date] : [])), ...plan.eventChanges.flatMap((c) => (c.day ? [c.day] : []))];
  const first = dated.reduce((a, d) => (d < a ? d : a), plan.horizon.start);
  const last = dated.reduce((a, d) => (d > a ? d : a), plan.horizon.end);
  const max = (a: ISODate, b: ISODate) => (a > b ? a : b);
  const min = (a: ISODate, b: ISODate) => (a < b ? a : b);
  const asked = f.from ?? q.from;
  const until = [q.to, f.to].reduce<ISODate | undefined>((a, b) => (a && b ? min(a, b) : (a ?? b)), undefined);
  // no start asked: from today, unless what was asked ends before it
  let from = asked && q.from ? max(asked, q.from) : (asked ?? (until && until < today ? first : today));
  from = max(from, first);
  const to = min(until ?? last, last);

  const day = { ...plan, holidays: plan.holidays ?? [], places: plan.places ?? [], travel: plan.travel ?? [], series: plan.series ?? [] };
  const occurrences = (d: ISODate): Hit[] => {
    const out: Hit[] = (markers.get(d) ?? []).map((m) => {
      const time = m.time ? Number(m.time.slice(0, 2)) * 60 + Number(m.time.slice(3, 5)) : undefined;
      return { key: `mk:${m.id}`, kind: "marker", id: m.id, date: d, on: d, ...(time !== undefined && { start: time }), title: m.title, category: m.kind === "other" ? "" : m.kind, project: markerProject(plan, m), off: false };
    });
    const happens = movedTo.has(d) || [...events.values()].some((e) => happensOn(e, d, plan.horizon, plan) || (d === from && !!e.endDay));
    if (!happens) return out;
    for (const o of layDay(day, d).all) {
      if (!events.has(o.eventId) || !matches(o.title, o.category, projects.get(o.eventId))) continue;
      // an event across days: once, on the day it starts; one already going when the dates asked begin is there too
      // ("next" and "last" ask for one that starts)
      if (isTail(o) && (d !== from || q.order)) continue;
      // moved within what is shown: only where it is now
      if (o.movedTo && o.movedTo >= from && o.movedTo <= to) continue;
      out.push(hitOf(o, projects.get(o.eventId), day));
    }
    return out.sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
  };

  const excluded = (d: ISODate) => q.not.some((r) => (!r.from || d >= r.from) && (!r.to || d <= r.to));
  const step = q.order?.end ? -1 : 1;
  const hits: Hit[] = [];
  let seen = 0;
  for (let d = step > 0 ? from : to; d >= from && d <= to; d = addDays(d, step)) {
    if (excluded(d)) continue;
    const here = occurrences(d);
    if (q.order) {
      for (const h of step > 0 ? here : here.reverse()) if (!h.off && ++seen === q.order.n) return { hits: [h], more: false };
    } else {
      hits.push(...here);
      if (hits.length > limit) return { hits: hits.slice(0, limit), more: true };
    }
  }
  return { hits, more: false };
}

function hitOf(o: Occurrence & { cancelled?: "change" | "holiday" }, project: Work | undefined, plan: EventPlan): Hit {
  const e = plan.events.find((x) => x.id === o.eventId)!;
  const holiday = o.cancelled === "holiday" ? plan.holidays?.find((h) => o.date >= h.from && o.date <= h.to)?.label : undefined;
  const note = o.movedTo
    ? `moved to ${short(o.movedTo)}`
    : o.cancelled === "change"
      ? "cancelled"
      : o.cancelled === "holiday"
        ? `off${holiday ? `: ${holiday}` : " (holiday)"}`
        : o.movedFrom
          ? `moved from ${short(o.movedFrom)}`
          : o.change === "replaced"
            ? `replaces ${e.title}`
            : o.change === "moved"
              ? "new time"
              : undefined;
  return {
    key: `${o.eventId}@${o.span?.on ?? o.movedFrom ?? o.date}`,
    kind: "event",
    id: o.eventId,
    date: o.span?.date ?? o.date,
    on: o.span?.on ?? o.movedFrom ?? o.date,
    start: o.span?.start ?? o.start,
    end: wholeEnd(o.span ? { ...o, date: o.span.date } : o),
    title: o.title,
    category: o.category,
    project,
    off: !!o.cancelled,
    ...(note && { note }),
  };
}

/** A query, read and run. */
export function findEvents(q: string, plan: EventPlan, today: ISODate, opts: { limit?: number; filter?: EventFilter } = {}) {
  const query = parseEventQuery(q, plan, today);
  return { query, ...runEventQuery(query, plan, today, opts) };
}

/** What a date field keeps to follow a hit (date-ref.ts): the marker, or that occurrence of the event. */
export function hitRef(h: Hit, plan: Pick<EventPlan, "events">): DateRef {
  if (h.kind === "marker") return { kind: "marker", id: h.id };
  const oneOff = plan.events.find((e) => e.id === h.id)?.date !== undefined;
  return { kind: "event", id: h.id, ...(!oneOff && { on: h.on }) };
}

/** "today", "tomorrow", "in 22 days", "3 days ago" */
export function inDays(date: ISODate, today: ISODate): string {
  const n = daysUntil(date, today);
  return n > 1 ? `in ${n} days` : countdownText(date, today);
}
