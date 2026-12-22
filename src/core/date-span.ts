/**
 * Spans of days as typed in a search (task-query.ts, event-query.ts): the same words in both.
 *
 *   today, fri, dec 9, 2026-12-09, yesterday
 *   this week, next week, last week, this weekend, this month, next month, next 7 days
 *   next friday, in 3 days, in 2 weeks          (relative-date.ts, the same as in the date fields and quick add)
 *   january, in january, january 2027, in 2028
 *   week 2 of january, second week of january, second/third week of january, last week of jan
 *   jan 5-20, jan 5 to feb 2, 5-20 jan, from jan 5 to 20
 *   the day before Exam, 2 weeks after Exam, on Exam          (date-ref.ts, expression.ts)
 *   after X, before X, by X, until X, since X, during X, once I return
 *
 * X is a date, a month, a marker, an event, a task (its deadline), or a named period: a routine range (its
 * routine, label or place), a holiday or a dated change with a label.
 *
 * A week of a month is Monday to Sunday, and belongs to the month its Thursday is in: "week 1 of January 2027"
 * is Jan 4–10 (Jan 1 is a Friday). What was read is always said back with its dates.
 */
import { readDay, readMonthDay } from "./capture";
import { addDays, formatShort, weekdayIndex, weekStart, type ISODate } from "./dates";
import { readDateRef, refDate, refText, type RefInput } from "./date-ref";
import { readRelative } from "./relative-date";
import type { PlanInput } from "./schema";

export interface SpanToken {
  neg: boolean;
  quoted: boolean;
  raw: string;
  /** folded */
  k: string;
}

/** What the plan's names are read from; without it only calendar words are. */
export type SpanPlan = Partial<Pick<PlanInput, "events" | "eventChanges" | "markers" | "work" | "horizon" | "routines" | "ranges" | "holidays" | "capacity" | "places">>;

export interface Span {
  from?: ISODate;
  to?: ISODate;
  label: string;
  /** the relational word it came from, when it did */
  rel?: "after" | "before" | "by" | "until" | "since" | "during";
  /** words that are as likely part of a name ("in 2028", "next friday"): a task search also finds what is called that */
  loose?: boolean;
}

export type SpanRead = { span: Span; n: number } | { error: string; n: 0 } | null;

const EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** 3-letter forms that are also words or weekdays ("mar", "may") count only after "in" / "of" (`short`) */
const AMBIGUOUS = new Set(["mar", "may"]);

/** 0-11, or -1. */
function monthIndex(w: string, short = false): number {
  const k = w.toLowerCase();
  const full = EN.indexOf(k);
  if (full >= 0) return k === "may" && !short ? -1 : full;
  const es = ES.indexOf(k);
  if (es >= 0) return es;
  const abbr = k === "sept" ? "sep" : k;
  if (abbr.length !== 3 || (AMBIGUOUS.has(abbr) && !short)) return -1;
  return EN.findIndex((m) => m.startsWith(abbr));
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const monthName = (m: number) => EN[m][0].toUpperCase() + EN[m].slice(1);
const spanText = (from: ISODate, to: ISODate) => (from === to ? formatShort(from) : from.slice(0, 7) === to.slice(0, 7) ? `${formatShort(from)}–${Number(to.slice(8))}` : `${formatShort(from)} – ${formatShort(to)}`);

/** The year a month is meant in: this one while it isn't over, else the next. */
const yearOf = (m: number, today: ISODate) => {
  const y = Number(today.slice(0, 4));
  return iso(y, m + 1, 0) >= today ? y : y + 1;
};

/** The Monday of week `n` (1-based; -1: the last) of a month: weeks belong to the month of their Thursday. */
export function monthWeek(year: number, m: number, n: number): ISODate | null {
  const first = iso(year, m, 1);
  const thu = addDays(first, (3 - weekdayIndex(first) + 7) % 7);
  if (n === -1) {
    let t = thu;
    while (addDays(t, 7).slice(0, 7) === first.slice(0, 7)) t = addDays(t, 7);
    return addDays(t, -3);
  }
  const t = addDays(thu, 7 * (n - 1));
  return t.slice(0, 7) === first.slice(0, 7) ? addDays(t, -3) : null;
}

const WEEK_WORDS: Record<string, number> = { "this week": 0, "esta semana": 0, "last week": -1, "semana pasada": -1, "la semana pasada": -1 };

/** The joined raw words from i, `n` of them (dashes made plain), or null when one is quoted or left out. */
function joined(t: SpanToken[], i: number, n: number): string | null {
  if (i + n > t.length) return null;
  const words = t.slice(i, i + n);
  if (words.some((x) => x.quoted || x.neg)) return null;
  return words.map((x) => x.raw).join(" ").replace(/[–—]/g, "-").toLowerCase();
}

const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, "1st": 1, "2nd": 2, "3rd": 3, "4th": 4, "5th": 5, last: -1, primera: 1, segunda: 2, tercera: 3, cuarta: 4, ultima: -1, "última": -1 };
const ORD_RE = `(?:${Object.keys(ORD).join("|")})`;
const SEP = String.raw`\s*(?:\/|and|&|-|or|,|y)\s*`;
const MONTH_WORD = "([a-záéíóú]+)";

/** "second week of january", "weeks 2-3 of jan", "week 2 january 2027" */
function monthWeeks(t: SpanToken[], i: number, today: ISODate): [Span, number] | null {
  for (let n = Math.min(8, t.length - i); n >= 2; n--) {
    const s = joined(t, i, n);
    if (!s) continue;
    const a = s.match(new RegExp(`^(${ORD_RE}(?:${SEP}${ORD_RE})*) (?:weeks?|semana) (?:(?:of|in|de) )?${MONTH_WORD}(?: (20\\d\\d))?$`));
    const b = a ? null : s.match(new RegExp(`^(?:weeks?|wk|semanas?) (\\d(?:(?:${SEP}| to )\\d)*) (?:(?:of|in|de) )?${MONTH_WORD}(?: (20\\d\\d))?$`));
    const m = a ?? b;
    if (!m) continue;
    const month = monthIndex(m[2], true);
    if (month < 0) continue;
    const nums = a ? [...m[1].matchAll(new RegExp(ORD_RE, "g"))].map((x) => ORD[x[0]]) : [...m[1].matchAll(/\d/g)].map((x) => Number(x[0]));
    const year = m[3] ? Number(m[3]) : yearOf(month, today);
    const starts = nums.map((k) => monthWeek(year, month, k));
    if (!nums.length || starts.some((x) => !x)) continue;
    const sorted = (starts as ISODate[]).sort();
    const [from, to] = [sorted[0], addDays(sorted[sorted.length - 1], 6)];
    const which = nums.map((k) => (k === -1 ? "last" : String(k))).join(" and ");
    return [{ from, to, label: `week ${which} of ${monthName(month)} (${spanText(from, to)})` }, n];
  }
  return null;
}

const DATE_ATOM = String.raw`(?:20\d\d-\d\d-\d\d|[a-z]+ ?\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)? [a-z]+)`;

/** One side of a range: [month, day, year?] */
function side(s: string): { m: number; d: number; y?: number } | null {
  const i = s.match(/^(20\d\d)-(\d\d)-(\d\d)$/);
  if (i) return { y: Number(i[1]), m: Number(i[2]) - 1, d: Number(i[3]) };
  const a = s.match(/^([a-z]+) ?(\d{1,2})(?:st|nd|rd|th)?$/);
  const b = a ? null : s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)$/);
  if (!a && !b) return null;
  const m = monthIndex(a ? a[1] : b![2], true);
  const d = Number(a ? a[2] : b![1]);
  return m < 0 || d < 1 || d > 31 ? null : { m, d };
}

/** "jan 5-20", "from jan 5 to feb 2", "5-20 jan" */
function range(t: SpanToken[], i: number, today: ISODate): [Span, number] | null {
  for (let n = Math.min(7, t.length - i); n >= 2; n--) {
    const s = joined(t, i, n);
    if (!s) continue;
    let a: ReturnType<typeof side> = null;
    let b: ReturnType<typeof side> = null;
    const m = s.match(new RegExp(`^(from |between )?(${DATE_ATOM})\\s*(-|\\.\\.| to | and | until | al )\\s*(${DATE_ATOM}|\\d{1,2}(?:st|nd|rd|th)?)$`));
    if (m && (m[3] !== " and " || m[1] === "between ")) {
      a = side(m[2]);
      b = a && /^\d{1,2}(?:st|nd|rd|th)?$/.test(m[4]) ? { m: a.m, d: parseInt(m[4], 10) } : side(m[4]);
    } else {
      const r = s.match(/^(\d{1,2})\s*(?:-|\.\.| to )\s*(\d{1,2}) ([a-z]+)$/);
      const month = r ? monthIndex(r[3], true) : -1;
      if (r && month >= 0) {
        a = { m: month, d: Number(r[1]) };
        b = { m: month, d: Number(r[2]) };
      }
    }
    if (!a || !b || b.d > 31) continue;
    const later = b.m < a.m || (b.m === a.m && b.d < a.d) ? 1 : 0;
    // the year not yet over
    let y = a.y ?? (b.y !== undefined ? b.y - later : Number(today.slice(0, 4)) - 1);
    if (a.y === undefined && b.y === undefined) while (iso(y + later, b.m, b.d) < today) y++;
    const from = iso(y, a.m, a.d);
    const to = iso(b.y ?? y + later, b.m, b.d);
    if (to < from) continue;
    return [{ from, to, label: spanText(from, to) }, n];
  }
  return null;
}

/** A month by its name, with an optional year. `short`: "mar" and "may" too. */
function month(t: SpanToken[], i: number, today: ISODate, short = false): [Span, number] | null {
  const x = t[i];
  if (!x || x.quoted || x.neg) return null;
  const m = monthIndex(x.k, short);
  if (m < 0) return null;
  const next = t[i + 1];
  // "january 5" is a day, read elsewhere
  if (next && /^\d{1,2}(?:st|nd|rd|th)?$/.test(next.k)) return null;
  const year = next && !next.neg && !next.quoted && /^20\d\d$/.test(next.k) ? Number(next.k) : null;
  const y = year ?? yearOf(m, today);
  return [{ from: iso(y, m, 1), to: iso(y, m + 1, 0), label: year ? `${monthName(m)} ${year}` : monthName(m) }, year ? 2 : 1];
}

/** "2028": that whole year. A bare one is only read where the caller knows it isn't part of a name. */
export function readYear(t: SpanToken | undefined): Span | null {
  if (!t || t.quoted || !/^20\d\d$/.test(t.k)) return null;
  return { from: `${t.k}-01-01`, to: `${t.k}-12-31`, label: t.k, loose: true };
}

/** The calendar words at tokens[i..] (the ones that need no plan): how many tokens it takes. */
function calendar(t: SpanToken[], i: number, today: ISODate, short = false): [Span, number] | null {
  const at = (n: number) => (t[i + n] && !t[i + n].quoted && !t[i + n].neg ? t[i + n].k : null);
  const two = at(0) && at(1) ? `${at(0)} ${at(1)}` : null;
  const three = two && at(2) ? `${two} ${at(2)}` : null;
  const four = three && at(3) ? `${three} ${at(3)}` : null;
  const written = monthWeeks(t, i, today) ?? range(t, i, today);
  if (written) return written;
  // "next friday", "next week", "in 3 days"
  const words = t.slice(i, i + 5);
  const cut = words.findIndex((x, k) => x.quoted || (k > 0 && x.neg));
  const plain = (cut < 0 ? words : words.slice(0, cut)).map((x) => x.raw);
  const rel = readRelative(plain, today);
  if (rel) return [{ from: rel.from, to: rel.to, label: plain.slice(0, rel.n).join(" ").toLowerCase(), loose: true }, rel.n];
  for (const [phrase, n] of [[four, 4], [three, 3], [two, 2]] as const) {
    if (phrase && phrase in WEEK_WORDS) {
      const from = addDays(weekStart(today), 7 * WEEK_WORDS[phrase]);
      return [{ from, to: addDays(from, 6), label: phrase }, n];
    }
  }
  if (two === "this weekend" || two === "este finde" || at(0) === "weekend" || at(0) === "finde") {
    const from = addDays(weekStart(today), 5);
    return [{ from, to: addDays(from, 1), label: "this weekend" }, two === "this weekend" || two === "este finde" ? 2 : 1];
  }
  if (two === "this month" || two === "next month" || two === "este mes") {
    const [y, m] = today.split("-").map(Number);
    const k = two === "next month" ? 1 : 0;
    return [{ from: iso(y, m - 1 + k, 1), to: iso(y, m + k, 0), label: two }, 2];
  }
  const nd = three?.match(/^next (\d{1,3}) days?$/);
  if (nd) return [{ from: today, to: addDays(today, Number(nd[1]) - 1), label: three! }, 3];
  if (at(0) === "yesterday" || at(0) === "ayer") return [{ from: addDays(today, -1), to: addDays(today, -1), label: "yesterday" }, 1];
  const md = at(0) && at(1) ? readMonthDay(t[i].raw, t[i + 1].raw, today) : null;
  if (md) return [{ from: md, to: md, label: `${t[i].raw} ${t[i + 1].raw}` }, 2];
  const d = at(0) ? readDay(t[i].raw, today) : null;
  if (d) return [{ from: d, to: d, label: t[i].raw.toLowerCase() }, 1];
  // after "in", "before", "since"…: a year
  const year = short && !t[i]?.neg ? readYear(t[i]) : null;
  if (year) return [year, 1];
  return month(t, i, today, short);
}

// ───────────── the plan's names ─────────────

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

interface Period {
  names: string[];
  label: string;
  from: ISODate;
  to: ISODate;
  /** away from home: what "once I return" comes back from */
  away: boolean;
}

/** The plan's named stretches of days: routine ranges, holidays, dated changes with a label, trip-like markers. */
export function periods(plan: SpanPlan): Period[] {
  const out: Period[] = [];
  const home = norm(plan.places?.find((p) => p.home)?.name ?? "");
  const trip = /\b(trip|travel|away|viaje|viaxe|vacation|holidays?)\b/i;
  for (const r of plan.ranges ?? []) {
    const routine = plan.routines?.find((x) => x.id === r.routine);
    if (!routine) continue;
    const away = !!(r.arrive || r.leave || routine.tz || (routine.place && norm(routine.place) !== home) || trip.test(`${routine.name} ${r.label ?? ""}`));
    const names = [routine.name, r.label, routine.place].filter((x): x is string => !!x && norm(x) !== home);
    out.push({ names, label: r.label || routine.name, from: r.from, to: r.to, away });
  }
  for (const h of plan.holidays ?? []) if (h.label) out.push({ names: [h.label], label: h.label, from: h.from, to: h.to, away: /\b(trip|travel|away|viaje)\b/i.test(h.label) });
  for (const x of plan.capacity?.exceptions ?? []) if (x.label) out.push({ names: [x.label], label: x.label, from: x.from, to: x.to, away: /\b(trip|travel|away|viaje)\b/i.test(x.label) });
  return out;
}

/** Of several: the next one not over yet, else the latest. */
function soonest(list: Period[], today: ISODate): Period | undefined {
  const ahead = list.filter((p) => p.to >= today).sort((a, b) => (a.to < b.to ? -1 : 1));
  return ahead[0] ?? [...list].sort((a, b) => (a.to < b.to ? 1 : -1))[0];
}

function periodNamed(plan: SpanPlan, name: string, today: ISODate): Period | undefined {
  const n = norm(name).replace(/^(the|my) /, "");
  const all = periods(plan);
  const exact = all.filter((p) => p.names.some((x) => norm(x) === n));
  if (exact.length) return soonest(exact, today);
  if (n.length < 3) return undefined;
  const starts = all.filter((p) => p.names.some((x) => norm(x).startsWith(n)));
  return soonest(starts, today);
}

const RETURN = /^(?:(?:i|we) )?(?:return|returns|get back|am back|'?m back|come back|vuelvo|regreso)(?: home)?(?: from (.+))?$|^i'?m back(?: from (.+))?$/;
const TRIP_WORD = /^(?:(?:the|my) )?(?:trip|return)$/;

function comingBack(plan: SpanPlan, from: string | undefined, today: ISODate): Period | undefined {
  if (from) return periodNamed(plan, from, today);
  const trips = periods(plan).filter((p) => p.away && p.to >= today);
  for (const m of plan.markers ?? []) if (m.date >= today && /\b(return|back home|regreso|vuelta)\b/i.test(m.title)) trips.push({ names: [m.title], label: m.title, from: m.date, to: m.date, away: true });
  return trips.sort((a, b) => (a.to < b.to ? -1 : 1))[0];
}

const refInput = (plan: SpanPlan): RefInput => ({ markers: plan.markers ?? [], work: plan.work ?? [], events: plan.events ?? [], eventChanges: plan.eventChanges ?? [], horizon: plan.horizon });

type Anchor = { from: ISODate; to: ISODate; name: string } | { error: string };

/** What a phrase after "after" / "before" points at. */
function anchor(t: SpanToken[], i: number, n: number, today: ISODate, plan: SpanPlan | undefined): Anchor | null {
  const phrase = joined(t, i, n);
  if (phrase === null) {
    // one quoted word or phrase is a name as it is
    if (n !== 1 || !t[i].quoted) return null;
  }
  const raw = t.slice(i, i + n).map((x) => x.raw).join(" ");
  const k = norm(raw);
  if (plan) {
    const back = k.match(RETURN);
    if (back || TRIP_WORD.test(k)) {
      const p = comingBack(plan, back?.[1] ?? back?.[2], today);
      return p ? { from: p.from, to: p.to, name: p.label } : { error: `No trip found to return from: try "after <its name>".` };
    }
    const p = periodNamed(plan, k, today);
    if (p) return { from: p.from, to: p.to, name: p.label };
  }
  const cal = calendar(t, i, today, true);
  if (cal && cal[1] === n) return { from: cal[0].from!, to: cal[0].to!, name: cal[0].label };
  if (!plan) return null;
  const input = refInput(plan);
  const r = readDateRef(raw.replace(/^the (?!day |week )/i, ""), { input, today });
  if (!r.ok) return { error: r.error === "Not a day yet." ? `Nothing is called "${raw}".` : r.error };
  if (!r.ref) return r.date ? { from: r.date, to: r.date, name: raw } : null;
  const d = refDate(input, r.ref, today);
  return "date" in d ? { from: d.date, to: d.date, name: refText(r.ref, input) } : { error: d.error };
}

/** The name already gives that date ("dec 9"). */
const says = (name: string, d: ISODate) => name.toLowerCase().includes(formatShort(d).toLowerCase());

/** "after X": the longest run of words that names something; the words left over are read on their own. */
function relative(rel: NonNullable<Span["rel"]> | "on", t: SpanToken[], i: number, at: number, today: ISODate, plan: SpanPlan | undefined): SpanRead {
  let error: string | undefined;
  for (let n = Math.min(9, t.length - at); n >= 1; n--) {
    const a = anchor(t, at, n, today, plan);
    if (!a) continue;
    if ("error" in a) {
      // the longest phrase's message: "I return", not the "I" left at the end
      error ??= a.error;
      continue;
    }
    const used = at + n - i;
    const { from, to, name } = a;
    const span: Span =
      rel === "after"
        ? { from: addDays(to, 1), label: `after ${name} (from ${formatShort(addDays(to, 1))})`, rel }
        : rel === "before"
          ? { to: addDays(from, -1), label: `before ${name} (to ${formatShort(addDays(from, -1))})`, rel }
          : rel === "until" || rel === "by"
            ? { to, label: `${rel} ${name}${says(name, to) ? "" : ` (${formatShort(to)})`}`, rel }
            : rel === "since"
              ? { from, label: `since ${name} (${formatShort(from)})`, rel }
              : { from, to, label: `${name}${says(name, from) ? "" : ` (${spanText(from, to)})`}`, rel: "during" };
    return { span, n: used };
  }
  return error && rel !== "on" ? { error, n: 0 } : null;
}

const RELATIONS: Record<string, NonNullable<Span["rel"]> | "on"> = {
  after: "after", once: "after", when: "after", tras: "after", despues: "after",
  before: "before", antes: "before",
  by: "by",
  until: "until", hasta: "until",
  since: "since", desde: "since",
  during: "during", durante: "during",
  on: "on",
};
const OFFSET = /^(?:(?:the|a|an) (?:day|week)|\d+ (?:days?|weeks?)|\d+[dw]) (?:before|after) /;

/** A span at tokens[i..], or null when the word isn't one. An error: a form of ours that names nothing (yet). */
export function readSpan(t: SpanToken[], i: number, today: ISODate, plan?: SpanPlan): SpanRead {
  const tok = t[i];
  if (!tok || tok.quoted) return null;
  const k = tok.k;
  // "the day before Exam", "2 weeks after Exam": that day
  if (plan && /^(the|a|an|\d+[dw]?)$/.test(k)) {
    for (let n = Math.min(10, t.length - i); n >= 3; n--) {
      const s = joined(t, i, n);
      if (!s || !OFFSET.test(s)) continue;
      const input = refInput(plan);
      const r = readDateRef(s, { input, today });
      if (!r.ok) continue;
      const d = r.ref ? refDate(input, r.ref, today) : r.date ? { date: r.date } : { error: "" };
      if (!("date" in d)) continue;
      const name = r.ref ? refText(r.ref, input) : s;
      return { span: { from: d.date, to: d.date, label: `${name} (${formatShort(d.date)})` }, n };
    }
  }
  // "in january", "the second week of january", "during march"
  if (/^(in|on|en|the|during)$/.test(k)) {
    const cal = calendar(t, i + 1, today, k !== "the");
    if (cal) return { span: cal[0], n: cal[1] + 1 };
    const further = k === "in" && t[i + 1]?.k === "the" ? calendar(t, i + 2, today, true) : null;
    if (further) return { span: further[0], n: further[1] + 2 };
  }
  const cal = calendar(t, i, today);
  if (cal) return { span: cal[0], n: cal[1] };
  const rel = tok.neg ? undefined : RELATIONS[k];
  if (rel && t[i + 1]) {
    // "despues de X", "antes del X"
    const skip = /^(tras|despues|antes|hasta|desde)$/.test(k) && /^(de|del)$/.test(t[i + 1].k) ? 2 : 1;
    return relative(rel, t, i, i + skip, today, plan);
  }
  return null;
}
