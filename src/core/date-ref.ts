/**
 * Dates written relative to other dated things (DESIGN §3.8): one reference model for a task's deadline and
 * start. A `DateRef` points at a marker, an event (an occurrence) or a task by id, with an offset in days; the
 * date it gives is read when the plan is compiled (`resolveDateRefs`), so it follows the target when that moves.
 * The solver sees only the resolved `deadline` / `start`, as it always did.
 *
 * Text, English, any case (the expression reader, expression.ts, adds `+ 1 week`, `- 2 days`, parentheses):
 *
 *   Exam                      the date of the marker / event called Exam (a task: its deadline)
 *   the day before Exam       also "the day after", "2 days before", "a week after", "3 weeks before"
 *   Exam + 1 week             Exam - 2 days
 *   Exam's deadline           also "Exam due", "end of Exam", "last day of Exam" (the end of a task)
 *   start of Essay            also "Essay's start", "first day of Essay" (the start of a task)
 *   Lab on 2026-12-15         one occurrence of a repeating event (else: the next one from today)
 *   this event                the event a field is opened from (only where one is open)
 *
 *   the day before the trip   a stretch of days (a routine's dates, a holiday, a labelled change; trips.ts): before it
 *   after the Lisbon trip     from its first day, after it from its last; "end of Lisbon", "start of Lisbon"
 *   I return, the return      the marker that says so ("Return home"), else the trip's last day
 *
 *   before Exam, after Exam   the day before, the day after
 *   next Lab                  the same as Lab: the next one from today
 *   Fri 18:00, 2027-01-12 6pm for a deadline: that day, by that time (due-time.ts)
 *
 * A deadline that is the day of an event is at that occurrence's start, one that is a marker's day at the marker's
 * time if it has one, one that is a task's deadline at that one's time. Shifted ("the day before Lab", "Lab + 1
 * week") it is a whole day.
 *
 * Names: exactly, then by a unique start ("calc" for "Calculus exam"); more than one match is an error that
 * names them, never a guess. "marker Exam", "event Exam" and "task Exam" name the kind; a task may be written
 * with its path ("Calculus/Midterm"); `marker@id` is the last resort for two with the same name.
 */
import { addDays, formatShort, isDate, todayISO, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "./dates";
import { evaluate, type Atom, type Val } from "./expression";
import { happensOn, offOn } from "./events";
import { parseDuration } from "./duration";
import type { CalendarEvent, DateRef, PlanInput, Work } from "./schema";
import { periodNamed, periods, periodText, readPeriodText, theReturn, theTrip, tripPhrase, type Period, type TripPlan } from "./trips";
import { splitTime } from "./due-time";
import { readDateText } from "./quick-time";

export type RefInput = Pick<PlanInput, "markers" | "work"> & Partial<Pick<PlanInput, "events" | "eventChanges" | "horizon" | "holidays" | "routines" | "ranges" | "overlaps" | "places" | "capacity">> & Pick<TripPlan, "exceptions">;
type Field = "deadline" | "start";

// ───────────── what a reference can point at ─────────────

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const KIND_WORD = { marker: "marker", event: "event", task: "task" } as const;
type EntKind = keyof typeof KIND_WORD;

export interface Ent {
  kind: EntKind;
  id: string;
  name: string;
  /** what it answers to (lower case): its name, and a task's path */
  keys: string[];
  /** a task's path as written ("Calculus/Midterm") when it is inside something */
  path?: string;
}

export function entities(input: RefInput): Ent[] {
  const out: Ent[] = input.markers.map((m) => ({ kind: "marker", id: m.id, name: m.title, keys: [norm(m.title)] }));
  for (const e of input.events ?? []) out.push({ kind: "event", id: e.id, name: e.title, keys: [norm(e.title)] });
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const path = (w: Work) => {
    const names: string[] = [];
    for (let x: Work | undefined = w, n = 0; x && n <= input.work.length; x = x.parent !== undefined ? byId.get(x.parent) : undefined, n++) names.unshift(x.name);
    return names;
  };
  for (const w of input.work) {
    const p = path(w);
    out.push({ kind: "task", id: w.id, name: w.name, keys: p.length > 1 ? [norm(w.name), norm(p.join("/"))] : [norm(w.name)], ...(p.length > 1 && { path: p.join("/") }) });
  }
  return out;
}

/** Does it start like this? Its name does; a task's path only when the typed text has a "/". */
const startsWith = (e: Ent, typed: string) => (typed.includes("/") ? e.keys : e.keys.slice(0, 1)).some((k) => k.startsWith(typed));
const kindsOf = (es: Ent[]) => [...new Set(es.map((e) => KIND_WORD[e.kind]))];
const MIN_PREFIX = 2;

/** `exact`: by the whole name (one thing, or several with the same) */
type Found = { ok: true; ent: Ent; exact?: boolean } | { ok: false; error: string; none?: boolean; exact?: boolean };

/** A name to the one thing it means: exact first, then a unique start. Never a guess. */
function find(ents: Ent[], raw: string, only?: EntKind): Found {
  let name = norm(raw);
  if (!name) return { ok: false, error: "Name something.", none: true };
  const pool = (k?: EntKind) => (k ? ents.filter((e) => e.kind === k) : ents);
  const id = name.match(/^(marker|event|task)@(.+)$/);
  if (id) {
    const hit = ents.find((e) => e.kind === id[1] && e.id.toLowerCase() === id[2]);
    return hit ? { ok: true, ent: hit, exact: true } : { ok: false, error: `No ${id[1]} with the id "${id[2]}".`, none: true };
  }
  let among = pool(only);
  let exact = among.filter((e) => e.keys.includes(name));
  // "event Exam": a kind in front, when the whole text isn't a name
  const q = name.match(/^(marker|event|task)\s+(.+)$/);
  if (!exact.length && q && !only) {
    among = pool(q[1] as EntKind);
    name = q[2];
    exact = among.filter((e) => e.keys.includes(name));
  }
  if (exact.length === 1) return { ok: true, ent: exact[0], exact: true };
  const label = (e: Ent) => `${KIND_WORD[e.kind]} "${e.name}"`;
  if (exact.length > 1) {
    const ks = kindsOf(exact);
    return {
      ok: false,
      exact: true,
      error: ks.length > 1 ? `"${raw.trim()}" is a ${ks.join(" and a ")}: write "${ks[0]} ${name}" to say which.` : `${exact.length} ${ks[0]}s are called "${raw.trim()}" (${exact.slice(0, 4).map((e) => e.keys[e.keys.length - 1]).join(", ")}): write one's path, or ${ks[0]}@its id.`,
    };
  }
  if (name.length >= MIN_PREFIX) {
    const starts = among.filter((e) => startsWith(e, name));
    if (starts.length === 1) return { ok: true, ent: starts[0] };
    if (starts.length > 1) return { ok: false, error: `"${raw.trim()}" could be ${starts.slice(0, 4).map(label).join(", ")}${starts.length > 4 ? " …" : ""}: type more of the name.` };
  }
  return { ok: false, error: `Nothing is called "${raw.trim()}": not a marker, an event or a task.`, none: true };
}

// ───────────── resolving a reference to a date ─────────────

/** A day, and the time on it when what gave it has one (an event's start). */
type Dated = { date: ISODate; time?: string };

/** The marker, event or task date of a reference; tasks go through `Resolver` (their own dates may be references). */
class Resolver {
  readonly warnings: string[] = [];
  /** the same, by task and field, for callers that report them where they were typed */
  readonly problems: { id: string; field: Field; error: string }[] = [];
  private byId: Map<string, Work>;
  constructor(readonly input: RefInput, readonly today: ISODate, private legacy = true) {
    this.byId = new Map(input.work.map((w) => [w.id, w]));
  }

  private ownRef(w: Work, f: Field): DateRef | undefined {
    return storedRef(w, f) ?? (f === "deadline" && this.legacy && w.deadlineMarker ? { kind: "marker", id: w.deadlineMarker } : undefined);
  }

  /** A task's deadline or start: its own (a reference, else its date), else its parent's. */
  effective(id: string, f: Field, stack: string[]): Dated | { error: string } | undefined {
    const key = `${id}:${f}`;
    if (stack.includes(key)) {
      const names = [...stack.slice(stack.indexOf(key)), key].map((k) => `"${this.byId.get(k.slice(0, k.lastIndexOf(":")))?.name ?? k}"`);
      return { error: `Circular: ${names.join(" → ")}.` };
    }
    const w = this.byId.get(id);
    if (!w) return undefined;
    const ref = this.ownRef(w, f);
    const own = (x: Work): Dated => {
      const time = f === "deadline" && !x.repeat ? (x.deadlineTime ?? (x.deadlineMarker && this.input.markers.find((m) => m.id === x.deadlineMarker)?.time)) : undefined;
      return { date: x[f]!, ...(time && { time }) };
    };
    if (ref) {
      const r = this.ref(ref, [...stack, key]);
      if ("date" in r) return r;
      // an unresolved reference keeps the date it last gave; a circle is never hidden
      return w[f] && !r.error.startsWith("Circular") ? own(w) : r;
    }
    if (w[f]) return own(w);
    return w.parent !== undefined ? this.effective(w.parent, f, [...stack, key]) : undefined;
  }

  /** A reference's date, `stack` being the task dates being worked out (a reference to one of them is a cycle). */
  ref(ref: DateRef, stack: string[] = []): (Dated & { note?: string }) | { error: string } {
    const off = ref.days ?? 0;
    // the time is only its own on that very day: "the day before Lab" is a whole day
    const shift = (d: ISODate, time?: string, note?: string) => ({ date: off ? addDays(d, off) : d, ...(time && !off && { time }), ...(note && { note }) });
    if (ref.kind === "marker") {
      const m = this.input.markers.find((x) => x.id === ref.id);
      return m ? shift(m.date, m.time) : { error: "That marker is gone." };
    }
    if (ref.kind === "event") {
      const e = this.input.events?.find((x) => x.id === ref.id);
      if (!e) return { error: "That event is gone." };
      const d = eventDate(this.input, e, ref.on, this.today);
      return "error" in d ? d : shift(d.date, d.time, d.note);
    }
    if (ref.kind === "period") {
      const p = periods(this.input).find((x) => x.id === ref.id);
      return p ? shift(ref.edge === "end" ? p.to : p.from) : { error: "Those dates are gone." };
    }
    const f: Field = ref.edge === "start" ? "start" : "deadline";
    const w = this.byId.get(ref.id);
    if (!w) return { error: "That task is gone." };
    const t = this.effective(ref.id, f, stack);
    if (!t) return { error: `"${w.name}" has no ${f === "start" ? "start" : "deadline"}.` };
    return "date" in t ? shift(t.date, f === "deadline" ? t.time : undefined) : t;
  }

  /** Every task with a reference: its dates, with what went wrong. */
  all(): { work: Work[]; changed: boolean } {
    let changed = false;
    const work = this.input.work.map((w) => {
      let next = w;
      for (const f of ["deadline", "start"] as const) {
        const ref = this.ownRef(w, f);
        if (!ref) continue;
        const key = `${w.id}:${f}`;
        const r = this.ref(ref, [key]);
        const legacy = f === "deadline" && !storedRef(w, f) && !!w.deadlineMarker;
        if ("date" in r) {
          if (r.note) this.warnings.push(`"${w.name}": ${r.note}`);
          if (next[f] !== r.date || (legacy && !("deadline" in next))) next = { ...next, [f]: r.date };
          // a repeating task's deadline is where it stops: a day
          const time = w.repeat ? undefined : r.time;
          if (f === "deadline" && next.deadlineTime !== time) {
            const { deadlineTime: _, ...rest } = next;
            void _;
            next = time ? { ...rest, deadlineTime: time } : rest;
          }
        } else if (!legacy) {
          // the target is gone, has no date or points back: the task keeps its last date
          this.problems.push({ id: w.id, field: f, error: r.error });
          this.warnings.push(`"${w.name}": its ${f} can't follow "${refText(ref, this.input)}": ${r.error.charAt(0).toLowerCase()}${r.error.slice(1)} ${w[f] ? `It keeps ${formatShort(w[f]!)}.` : "It has no date until that is fixed."}`);
        }
      }
      if (next !== w) changed = true;
      return next;
    });
    return { work, changed };
  }
}

/** The date of an event's occurrence, and when it starts: `on` (that one), else a one-off's day, else the next one from `today`. A moved one is where it moved to; a cancelled one gives the next, as does one on a holiday or a day its routine doesn't cover. */
function eventDate(input: RefInput, e: CalendarEvent, on: ISODate | undefined, today: ISODate): (Dated & { note?: string }) | { error: string } {
  const changes = input.eventChanges ?? [];
  const change = (origin: ISODate) => changes.find((c) => c.eventId === e.id && c.date === origin);
  const starts = (origin: ISODate) => change(origin)?.start ?? e.start;
  const horizon = input.horizon ?? { start: today, end: addDays(today, 800) };
  const next = (from: ISODate, note?: string) => {
    // Turbopack leaves an imported call unrewritten in the update of a `for (let a, b; …)` loop ("addDays is not defined"
    // in the built app only), so this is a while loop
    let d = from;
    let n = 0;
    while (d <= addDays(horizon.end, 400) && n++ < 800) {
      const at = d;
      d = addDays(at, 1);
      if (!happensOn(e, at, horizon, input)) continue;
      const c = change(at);
      if (c?.cancel) continue;
      // a holiday doesn't cancel what was replaced or moved to another day (events.ts layEvent)
      if (c?.title === undefined && c?.category === undefined && offOn(input, e, c?.day ?? at)) continue;
      return { date: c?.day ?? at, time: starts(at), ...(note && { note }) };
    }
    return { error: `"${e.title}" has no occurrence from ${formatShort(from)} on.` };
  };
  if (on !== undefined && e.date === undefined) {
    // (a one-off has one day: it is followed wherever it goes, below)
    const c = change(on);
    if (!c && !happensOn(e, on, horizon, input)) return { error: `"${e.title}" doesn't happen on ${formatShort(on)}.` };
    return c?.cancel ? next(addDays(on, 1), `"${e.title}" on ${formatShort(on)} is cancelled, so it follows the next one`) : { date: c?.day ?? on, time: starts(on) };
  }
  if (e.date !== undefined) {
    const c = change(e.date);
    return c?.cancel ? { error: `"${e.title}" is cancelled.` } : { date: c?.day ?? e.date, time: starts(e.date) };
  }
  return next(today);
}

/**
 * The plan with every task's references read into its `deadline` and `start`, and what is wrong with them.
 * The same object back when there are none. `legacy`: also the old `deadlineMarker` (compile does; an edit
 * only keeps the new references in step).
 */
export function resolveDateRefs<T extends RefInput>(input: T, today: ISODate, legacy = true): { input: T; warnings: string[]; problems: { id: string; field: Field; error: string }[] } {
  if (!input.work.some((w) => w.deadlineRef || w.startRef || w.deadlinePeriod || w.startPeriod || (legacy && w.deadlineMarker))) return { input, warnings: [], problems: [] };
  const r = new Resolver(input, today, legacy);
  const { work, changed } = r.all();
  return { input: changed ? { ...input, work } : input, warnings: r.warnings, problems: r.problems };
}

/** One reference's date now (a field showing "= Jan 13"), with its time of day if it has one, or why not. */
export function refDate(input: RefInput, ref: DateRef, today: ISODate): { date: ISODate; time?: string } | { error: string } {
  const r = new Resolver(input, today).ref(ref);
  return "date" in r ? { date: r.date, ...(r.time && { time: r.time }) } : r;
}

/** Would this field of the task, following `ref`, come back to itself? */
export function circles(input: RefInput, ref: DateRef, id: string, field: Field, today: ISODate): boolean {
  const as: RefInput = { ...input, work: input.work.map((w) => (w.id === id ? withRef(w, field, ref) : w)) };
  const r = new Resolver(as, today).ref(ref, [`${id}:${field}`]);
  return "error" in r;
}

type Refs = Pick<Work, "deadlineRef" | "startRef" | "deadlinePeriod" | "startPeriod">;
const storedRef = (w: Refs, f: Field): DateRef | undefined => (f === "deadline" ? (w.deadlineRef ?? w.deadlinePeriod) : (w.startRef ?? w.startPeriod));

/** Stores what a field follows (nothing: it follows nothing), in the one place its kind is kept. */
export function putRef(w: Refs, f: Field, ref: DateRef | undefined) {
  const [own, period] = f === "deadline" ? (["deadlineRef", "deadlinePeriod"] as const) : (["startRef", "startPeriod"] as const);
  delete w[own];
  delete w[period];
  if (!ref) return;
  const { kind, ...rest } = ref;
  if (kind === "period") w[period] = { kind, id: ref.id, ...(ref.edge && { edge: ref.edge }), ...(ref.days && { days: ref.days }) };
  else w[own] = { kind, ...rest };
}
function withRef(w: Work, f: Field, ref: DateRef): Work {
  const next = { ...w };
  putRef(next, f, ref);
  return next;
}

/** A reference as it is read (own or the older marker one). */
export const refOf = (w: Refs & Pick<Work, "deadlineMarker">, f: Field): DateRef | undefined =>
  storedRef(w, f) ?? (f === "deadline" && w.deadlineMarker ? { kind: "marker", id: w.deadlineMarker } : undefined);

/**
 * Sets a task's deadline or start to a plain date (dropping any reference) or to a reference and the date it
 * gives. A deadline that is just a marker's date is stored as `deadlineMarker`, as it always was. `time`: the
 * deadline's time of day; without one it is the whole day.
 */
export function setDay(w: Work, f: Field, date: ISODate | undefined, ref?: DateRef, time?: string) {
  if (f === "deadline") {
    // a marker's own time is read from it (`deadlineTimeOf`, compile), like its date: one place that says it
    if (date && time && !(ref?.kind === "marker" && !ref.days)) w.deadlineTime = time;
    else delete w.deadlineTime;
    delete w.deadlineMarker;
    const plain = ref?.kind === "marker" && !ref.days;
    putRef(w, f, plain ? undefined : ref);
    if (plain) w.deadlineMarker = ref.id;
  } else putRef(w, f, ref);
  if (date) w[f] = date;
  else delete w[f];
}

// ───────────── text: reading ─────────────

type Base = { lit: ISODate } | { ref: DateRef };
export interface RefContext {
  input: RefInput;
  /** the day "today" is: date words ("tomorrow", "fri", "dec 20") are read; unset (plan text): only YYYY-MM-DD */
  today?: ISODate;
  /** the event "this event" means (the one a field is opened from), on `on` when it is one occurrence */
  self?: { id: string; on?: ISODate };
  /** it's typed as a deadline: "next week" is its Sunday, not its Monday (relative-date.ts) */
  due?: boolean;
}

/** `time`: a deadline's time of day, typed or that of what it follows. */
export type DateRead = { ok: true; date: ISODate | null; time?: string; ref?: DateRef; text: string } | { ok: false; error: string };

const OFFSET_WORDS = String.raw`(?:the\s+|a\s+|an\s+)?(day|week)`;

/** The words of an offset ("the day", "a week", "3 days", "2w") in days, or null. */
export function offsetDays(raw: string): number | null {
  const w = raw.trim().toLowerCase().match(new RegExp(`^${OFFSET_WORDS}$`));
  if (w) return w[1] === "day" ? 1 : 7;
  const d = parseDuration(raw, "d", ["d", "w"]);
  return d.ok && Number.isInteger(d.minutes / 1440) && d.minutes > 0 ? d.minutes / 1440 : null;
}

interface Target {
  ref: DateRef;
}
type TargetRead = ({ ok: true } & Target) | { ok: false; error: string; none?: boolean; /** the words around the name were a form of ours: a name that fails there is worth saying */ form?: boolean };

/** The other names a phrase for a trip could be: "the trip" for an event called "Trip". */
const bare = (raw: string) => norm(raw).replace(/^(?:the|my) /, "");

/**
 * What a phrase about a stretch of days points at (trips.ts): the stretch, the marker for the return, or an event, a
 * marker or a task that is really called that ("Trip"), which comes first. A stretch has no `edge` yet: "before" and
 * "after" say which end. `none`: a phrase for a trip, but the plan has none. Null: not one of these. `whole`: by its
 * whole name only.
 */
export function readTrip(input: RefInput, raw: string, today: ISODate, whole = false, ents = entities(input)): DateRef | "none" | null {
  const of = (p: Period): DateRef => ({ kind: "period", id: p.id });
  const written = readPeriodText(input, raw, today);
  if (written !== null) return written ? of(written) : "none";
  const said = tripPhrase(raw);
  if (said?.what === "trip") {
    const own = [raw, bare(raw)].map((x) => find(ents, x)).find((f) => f.ok && f.exact);
    if (own?.ok) return { kind: own.ent.kind, id: own.ent.id };
  }
  // a stretch called "Ski trip" is that one, not a trip to "Ski"
  const named = periodNamed(input, raw, today, "whole");
  if (said?.what !== "return" && named && (!said || said.of)) return of(named);
  if (said?.what === "return") {
    const back = theReturn(input, today, said.of);
    return !back ? "none" : "marker" in back ? { kind: "marker", id: back.marker.id } : { ...of(back.period), edge: "end" };
  }
  if (said) {
    const p = said.of ? periodNamed(input, said.of, today) : theTrip(input, today);
    // "Boat trip" with nothing called that is any other name
    return p ? of(p) : said.of ? null : "none";
  }
  const p = whole ? undefined : periodNamed(input, raw, today);
  return p ? of(p) : null;
}

/** The end of a stretch that "before" (its first day) or "after" (its last) counts from, when the words didn't say. */
const edged = (ref: DateRef, after: boolean): DateRef => (ref.kind === "period" && !ref.edge ? { ...ref, edge: after ? "end" : "start" } : ref);

function readTarget(ctx: RefContext, ents: Ent[], phrase: string): TargetRead {
  const p = phrase.trim();
  const own = (r: DateRef): TargetRead => ({ ok: true, ref: r });
  if (/^this\s+event$/i.test(p)) {
    if (!ctx.self) return { ok: false, error: `"this event" works where an event is open.` };
    return own({ kind: "event", id: ctx.self.id, ...(ctx.self.on && { on: ctx.self.on }) });
  }
  const hit = (name: string, edge?: "start" | "end", form = true): TargetRead => {
    // "Lab on 2026-12-15": one occurrence of an event
    let nm = name;
    let on: ISODate | undefined;
    const o = name.match(/^(.+?)\s+on\s+(\S+(?:\s+\S+)?)$/i);
    if (o && !find(ents, name).ok) {
      const day = isDate(o[2]) ? o[2] : ctx.today ? readDateText(o[2], ctx.today) : null;
      if (day) [nm, on] = [o[1], day];
    }
    const f = find(ents, nm, on ? "event" : undefined);
    // a trip, a holiday: after what is called exactly that, before what only starts like it
    if (!on && !f.exact) {
      const t = readTrip(ctx.input, nm, ctx.today ?? todayISO(), f.ok || !f.none, ents);
      if (t === "none" && !f.ok) return { ok: false, error: /^period\b/i.test(nm.trim()) ? `No dates are called "${nm.trim().replace(/^period[@\s]\s*/i, "")}".` : `No trip ahead for "${nm.trim()}".`, form: true };
      if (t && t !== "none") return own(t.kind === "period" ? { ...t, ...(edge && { edge }) } : t);
    }
    if (!f.ok) return { ...f, form: form || !f.none };
    const ref: DateRef = { kind: f.ent.kind, id: f.ent.id };
    if (f.ent.kind === "task" && edge === "start") ref.edge = "start";
    if (f.ent.kind === "event" && on) ref.on = on;
    return own(ref);
  };
  // the whole phrase as a name first ("Last day of school" may be a marker)
  const whole = find(ents, p);
  if (whole.ok) return hit(p);
  let m: RegExpMatchArray | null;
  if ((m = p.match(/^(?:the\s+)?(?:end|last day|deadline|due date|finish)\s+of\s+(.+)$/i))) return hit(m[1], "end");
  if ((m = p.match(/^(?:the\s+)?(?:start|first day|beginning)\s+of\s+(.+)$/i))) return hit(m[1], "start");
  if ((m = p.match(/^(?:the\s+)?day\s+of\s+(.+)$/i))) return hit(m[1], "end");
  if ((m = p.match(/^(.+?)(?:['’]s)?\s+(?:deadline|due(?:\s+date)?|ends?|finish|last day)$/i))) return hit(m[1], "end");
  if ((m = p.match(/^(.+?)(?:['’]s)?\s+(?:start|starts|first day)$/i))) return hit(m[1], "start");
  if ((m = p.match(/^(.+?)['’]s\s+(?:date|day)$/i))) return hit(m[1], "end");
  // "next Lab": the next one from today, as "Lab" alone
  if ((m = p.match(/^(?:the\s+)?next\s+(.+)$/i)) && find(ents, m[1], "event").ok) return hit(`event ${m[1]}`);
  return hit(p, undefined, false);
}

function dateAtom(ctx: RefContext, whole: string, ents: Ent[]) {
  return (s: string): Atom<Base> => {
    const t = s.trim().replace(/\s+/g, " ");
    const day = (d: Base, days = 0): Atom<Base> => ({ ok: true, v: { t: "day", d, days } });
    const top = t === whole;
    // a bare number is days beside a date ("Exam + 2"); alone it may be a day of the month, so the whole input tries a date first
    const number = (): Atom<Base> => (/^\d+$/.test(t) ? { ok: true, v: { t: "num", n: Number(t), bare: true } } : null);
    if (!top) {
      const n = number();
      if (n) return n;
    }
    if (isDate(t)) return day({ lit: t });
    if (ctx.today) {
      const lit = readDateText(t, ctx.today, ctx.due);
      if (lit) return day({ lit });
    }
    if (top) {
      const n = number();
      if (n) return n;
    }
    // a length: "1 week", "2 days", "3d"
    if (/\d/.test(t) || /^(?:a|an)\s+(?:day|week)$/i.test(t)) {
      const d = offsetDays(t);
      if (d !== null && !/\s(?:before|after)\s/i.test(t)) return { ok: true, v: { t: "len", m: d * 1440 } };
    }
    // "the day before X", "2 days after X"; "before X" is the day before
    const rel = t.match(/^(?:(.+?)\s+)?(before|after)\s+(.+)$/i);
    if (rel && (rel[1] || !find(ents, t).ok)) {
      const days = rel[1] ? offsetDays(rel[1]) : 1;
      if (days !== null) {
        const tg = readTarget(ctx, ents, rel[3]);
        if (!tg.ok) return !rel[1] && tg.none && !tg.form ? null : { ok: false, error: tg.error };
        const after = rel[2].toLowerCase() === "after";
        return day({ ref: edged(tg.ref, after) }, after ? days : -days);
      }
    }
    const tg = readTarget(ctx, ents, t);
    if (tg.ok) return day({ ref: tg.ref });
    // a name nothing answers to is just not a date; one that is ambiguous, or a form that fails, says why
    return tg.none && !tg.form ? null : { ok: false, error: tg.error };
  };
}

/**
 * Reads a typed date: a date as the date fields read it, or a reference to another dated thing, with `+ 1 week` and
 * the like. A deadline (`ctx.due`) may end in a time of day: "Fri 18:00"; "6pm" alone is today's.
 */
export function readDateRef(text: string, ctx: RefContext): DateRead {
  const whole = readDayRef(text, ctx);
  const at = whole.ok || !ctx.due ? null : splitTime(text);
  if (!at) return whole;
  if (!at.time) return { ok: false, error: `"${at.raw}" isn't a time.` };
  if (!at.day) return ctx.today ? { ok: true, date: ctx.today, time: at.time, text: text.trim() } : whole;
  const day = readDayRef(at.day, ctx);
  if (!day.ok) return day;
  if (day.ref) return { ok: false, error: "A time goes with a plain day. A deadline that follows something is at its start." };
  return { ...day, time: at.time, text: text.trim().replace(/\s+/g, " ") };
}

function readDayRef(text: string, ctx: RefContext): DateRead {
  const whole = text.trim().replace(/\s+/g, " ");
  if (!whole) return { ok: false, error: "Type a day." };
  const r = evaluate<Base>(whole, { atom: dateAtom(ctx, whole, entities(ctx.input)), bareDays: true });
  if (!r.ok) return { ok: false, error: r.error ?? "Not a day yet." };
  const v: Val<Base> = r.v;
  if (v.t !== "day") return { ok: false, error: v.t === "len" ? "That is a length, not a day." : "Not a day yet." };
  if ("lit" in v.d) {
    const date = addDays(v.d.lit, v.days);
    return { ok: true, date, text: whole };
  }
  // "the trip + 2 days" is after it, "the trip - 2 days" (and "the trip" alone) from its first day
  const ref: DateRef = { ...edged(v.d.ref, v.days > 0), ...(v.days && { days: v.days }) };
  return { ok: true, date: null, ref, text: whole };
}

/**
 * A reference read for a task's field: its date, and an error if it can't be one (nothing to point at, a task
 * pointing at itself or back, or a date to land on that doesn't exist).
 */
export function readFieldRef(text: string, ctx: RefContext & { today: ISODate }, work?: { id: string; field: Field }): DateRead {
  const r = readDateRef(text, ctx);
  if (!r.ok || !r.ref) return r;
  let input = ctx.input;
  // as if it were set: a cycle through this task is found now
  if (work) input = { ...input, work: input.work.map((w) => (w.id === work.id ? withRef(w, work.field, r.ref!) : w)) };
  const res = new Resolver(input, ctx.today);
  const d = res.ref(r.ref, work ? [`${work.id}:${work.field}`] : []);
  if ("error" in d) return { ok: false, error: d.error };
  return { ...r, date: d.date, ...(d.time && (ctx.due || work?.field === "deadline") && { time: d.time }) };
}

// ───────────── text: writing ─────────────

/** Writes references as text: builds the names once, then `text(ref)` is cheap. */
export function refWriter(input: RefInput) {
  const ents = entities(input);
  const byKey = new Map<string, Ent>();
  const count = new Map<string, number>();
  for (const e of ents) {
    byKey.set(`${e.kind}:${e.id}`, e);
    count.set(e.keys[0], (count.get(e.keys[0]) ?? 0) + 1);
  }
  const countKind = new Map<string, number>();
  for (const e of ents) countKind.set(`${e.kind}:${e.keys[0]}`, (countKind.get(`${e.kind}:${e.keys[0]}`) ?? 0) + 1);
  const days = (n: number, how: "before" | "after") => `${n === 1 ? "the day" : n === 7 ? "a week" : n % 7 === 0 ? `${n / 7} weeks` : `${n} days`} ${how}`;
  const shifted = (ref: DateRef, base: string) => (ref.days ? `${days(Math.abs(ref.days), ref.days < 0 ? "before" : "after")} ${base}` : base);
  return (ref: DateRef): string => {
    if (ref.kind === "period") {
      const p = periods(input).find((x) => x.id === ref.id);
      const name = p ? periodText(input, p, (n) => ents.some((e) => e.keys.includes(norm(n)))) : "deleted dates";
      // "the day after Lisbon" is from its last day, "the day before" it from its first (`edged`)
      return shifted(ref, ref.days && ref.days > 0 === (ref.edge === "end") ? name : `${ref.edge === "end" ? "end" : "start"} of ${name}`);
    }
    const e = byKey.get(`${ref.kind}:${ref.id}`);
    // the name, as itself when only one thing answers to it, else with its kind, else (twins) by id
    let name = e?.name ?? `a deleted ${ref.kind}`;
    // no name, or one that reads as a comment in the plan's text
    if (e && (!e.keys[0] || /(^|\s)#(?=\s|$)/.test(e.name))) name = `${ref.kind}@${ref.id}`;
    else if (e) {
      if ((countKind.get(`${e.kind}:${e.keys[0]}`) ?? 0) > 1) name = e.path && (count.get(norm(e.path)) ?? 0) === 0 && ents.filter((x) => x.keys.includes(norm(e.path!))).length === 1 ? e.path : `${ref.kind}@${ref.id}`;
      else if ((count.get(e.keys[0]) ?? 0) > 1) name = `${ref.kind} ${e.name}`;
    }
    if (e && ref.kind === "event" && ref.on) name = `${name} on ${ref.on}`;
    let base = name;
    if (e && ref.kind === "task") base = ref.edge === "start" ? `start of ${name}` : `end of ${name}`;
    return shifted(ref, base);
  };
}

/** One reference as text (see `refWriter` for many). */
export const refText = (ref: DateRef, input: RefInput): string => refWriter(input)(ref);

/**
 * When a task is due at a time, and why: "at Lab's start, Tue Jan 12 14:00" when its deadline (or the one it inherits)
 * follows an event, "Tue Jan 12 18:00" when it was typed.
 */
export function dueWords(input: RefInput, id: string, date: ISODate, time: string): string {
  const when = `${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)} ${time}`;
  const byId = new Map(input.work.map((w) => [w.id, w]));
  for (let w = byId.get(id), n = 0; w && n++ < 100; w = w.parent !== undefined ? byId.get(w.parent) : undefined) {
    if (w.deadline !== date || (w.deadlineTime ?? time) !== time) continue;
    const ref = refOf(w, "deadline");
    if (!ref) return when;
    const name = ref.kind === "event" ? ((ref.on && input.eventChanges?.find((c) => c.eventId === ref.id && c.date === ref.on && !c.cancel)?.title) || input.events?.find((e) => e.id === ref.id)?.title) : ref.kind === "marker" ? input.markers.find((m) => m.id === ref.id)?.title : byId.get(ref.id)?.name;
    return !name ? when : ref.kind === "event" ? `at ${name}'s start, ${when}` : ref.kind === "marker" ? `at ${name}, ${when}` : `with ${name}, ${when}`;
  }
  return when;
}
