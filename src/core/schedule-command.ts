import { addDays, dateRange, weekdayIndex, type ISODate } from "./dates";
import { parseDuration } from "./duration";
import { tripNamed, tripProblem, tripTime } from "./day-trips";
import { originOf, placesOn, toClock } from "./events";
import { homePlace } from "./places";
import { eventOn, type ScheduleEdit } from "./schedule-edits";
import type { CalendarEvent, Marker, PlanInput } from "./schema";
import { readRelative, weekdayOf } from "./relative-date";

/**
 * The Schedule command box: one line, typed like you'd say it, becomes
 * schedule edits (core/schedule-edits.ts). Several lines (or ";") at once.
 *
 *   no class Dec 8                      no class, commute Dec 22 - Jan 7: Christmas
 *   away Dec 24 - Dec 26                3h Dec 9-12          only 2h30 Fri
 *   cancel IRM Dec 15                   no IRM Dec 15
 *   SO Dec 18 is a 1h test              SO Dec 18 exam 1h: SO midterm
 *   IRM Dec 15 10:00-12:00              IRM from Jan 12 11:00-13:00
 *   IRM room TIT41 from Jan 10          IRM Dec 15 room TIT41 (that day only)
 *   marker Jan 20 SO final   exam Jan 20 SO final
 *   Dec 12 19:00-23:00 Dinner           plan ends Jan 31     plan starts Dec 1
 *   move Big ride Sat to Sun            move IRM Dec 15 to Dec 16 10:00-12:00
 *   leave uni at 18:00 Fri              leave home at 9:30 Fri      (that day's trips; today when no day is said)
 *
 * Dates: "Dec 8", "8 dic", "2026-12-08", "today", "tomorrow", a weekday (the
 * next one; Spanish too), "next friday", "in 3 days", "next week", and ranges "Dec 22 - Jan 7", "Dec 9-12",
 * "9-12 dic", "Dec 22..Jan 7".
 */
export type CommandResult = { ok: true; edits: ScheduleEdit[] } | { ok: false; error: string };

const MONTHS: [RegExp, number][] = [
  [/^jan|^ene/, 1],
  [/^feb/, 2],
  [/^mar/, 3],
  [/^apr|^abr/, 4],
  [/^may/, 5],
  [/^jun/, 6],
  [/^jul/, 7],
  [/^aug|^ago/, 8],
  [/^sep|^set/, 9],
  [/^oct/, 10],
  [/^nov/, 11],
  [/^dec|^dic/, 12],
];
const month = (w: string) => (/^[a-z]{3,}\.?$/.test(w) ? (MONTHS.find(([re]) => re.test(w))?.[1] ?? null) : null);

/** A date in the year that keeps it within ~6 months before today and after. */
function dated(m: number, d: number, today: ISODate): ISODate | null {
  if (d < 1 || d > 31) return null;
  const y = Number(today.slice(0, 4));
  const mk = (yy: number) => `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  let s = mk(y);
  if (Number.isNaN(Date.parse(s)) || new Date(s).getUTCDate() !== d) return null;
  if (s < addDays(today, -183)) s = mk(y + 1);
  return s;
}

function single(words: string[], today: ISODate): ISODate | null {
  const t = words.join(" ").toLowerCase().replace(/,$/, "");
  if (t === "today" || t === "hoy") return today;
  if (t === "tomorrow" || t === "mañana" || t === "manana") return addDays(today, 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return Number.isNaN(Date.parse(t)) ? null : t;
  if (words.length === 1) {
    const wd = weekdayOf(t);
    if (wd !== null) return addDays(today, (wd - weekdayIndex(today) + 7) % 7);
  }
  if (words.length === 2) {
    const [a, b] = t.split(" ");
    if (month(a) && /^\d{1,2}$/.test(b)) return dated(month(a)!, Number(b), today);
    if (month(b) && /^\d{1,2}$/.test(a)) return dated(month(b)!, Number(a), today);
  }
  if (words.length === 3 && /^(de)$/.test(words[1].toLowerCase())) return single([words[0], words[2]], today);
  return null;
}

/** A date or range written in `words` (all of them), or null. */
export function readDates(words: string[], today: ISODate): { from: ISODate; to: ISODate } | null {
  const t = words.join(" ").toLowerCase();
  // "Dec 9-12" / "9-12 dic"
  let m = t.match(/^([a-z]+)\.? (\d{1,2})\s*-\s*(\d{1,2})$/) ?? null;
  if (m && month(m[1])) {
    const a = dated(month(m[1])!, Number(m[2]), today);
    const b = dated(month(m[1])!, Number(m[3]), today);
    return a && b && a <= b ? { from: a, to: b } : null;
  }
  m = t.match(/^(\d{1,2})\s*-\s*(\d{1,2}) (?:de )?([a-z]+)\.?$/);
  if (m && month(m[3])) {
    const a = dated(month(m[3])!, Number(m[1]), today);
    const b = dated(month(m[3])!, Number(m[2]), today);
    return a && b && a <= b ? { from: a, to: b } : null;
  }
  // "X - Y", "X..Y", "X to Y", "X al Y"
  const parts = t.split(/\s*(?:\s-\s|\.\.|\s+to\s+|\s+al\s+|\s+until\s+|\s+hasta\s+)\s*/);
  if (parts.length === 2) {
    const a = single(parts[0].split(" "), today);
    let b = single(parts[1].split(" "), today);
    // "Dec 22 - 7" is unusual; "Dec 30 - Jan 2" crosses the year
    if (a && b && b < a) b = `${Number(b.slice(0, 4)) + 1}${b.slice(4)}`;
    return a && b ? { from: a, to: b } : null;
  }
  // "next friday", "in 3 days", "next week" (all of it), as everywhere a date is typed
  const rel = readRelative(t.split(" "), today);
  if (rel && rel.n === words.length) return { from: rel.from, to: rel.to };
  const one = single(words, today);
  return one ? { from: one, to: one } : null;
}

/** Finds the longest run of words that reads as dates; returns what is before and after it. */
function findDates(words: string[], today: ISODate): { before: string[]; dates: { from: ISODate; to: ISODate }; after: string[] } | null {
  for (let i = 0; i < words.length; i++)
    for (let k = Math.min(7, words.length - i); k >= 1; k--) {
      const d = readDates(words.slice(i, i + k), today);
      if (d) return { before: words.slice(0, i), dates: d, after: words.slice(i + k) };
    }
  return null;
}

const norm = (s: string) => s.trim().toLowerCase();

/** Events a name means: by title, then by project. */
function named(input: PlanInput, name: string): CalendarEvent[] {
  const n = norm(name);
  const t = input.events.filter((e) => norm(e.title) === n);
  return t.length ? t : input.events.filter((e) => e.project && norm(e.project) === n);
}

const TIME = /^(\d{1,2})(?::(\d{2}))?$/;
const hhmm = (s: string) => {
  const m = s.match(TIME);
  if (!m || Number(m[1]) > 24 || Number(m[2] ?? 0) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`;
};
function timeRange(s: string): { start: string; end: string } | null {
  const m = s.trim().match(/^(?:at\s+|a las\s+)?(\d{1,2}(?::\d{2})?)\s*-\s*(\d{1,2}(?::\d{2})?)$/i);
  if (!m) return null;
  const a = hhmm(m[1]);
  const b = hhmm(m[2]);
  return a && b && b > a ? { start: a, end: b } : null;
}
/** A one-off's time: "19:00-23:00", or "22:00-05:00" ("+1" said or not), which ends the next day. */
function eventTimes(s: string): { start: string; end: string; endDay?: number } | null {
  const m = s.trim().match(/^(.*?)(?:\s*\+(\d{1,2}))?$/)!;
  const same = m[2] ? null : timeRange(m[1]);
  if (same) return same;
  const r = m[1].match(/^(\d{1,2}(?::\d{2})?)\s*-\s*(\d{1,2}(?::\d{2})?)$/);
  const [a, b] = [r && hhmm(r[1]), r && hhmm(r[2])];
  const endDay = m[2] ? Number(m[2]) : 1;
  // without "+1", "10-9" is a slip, not 23 hours
  if (a && b && !m[2] && Number(b.slice(0, 2)) + 24 - Number(a.slice(0, 2)) > 16) return null;
  return a && b && endDay >= 1 && endDay <= 14 ? { start: a, end: b, endDay } : null;
}
/** A new time for an occurrence: past midnight only for an event across days. */
const newTimes = (ev: CalendarEvent, s: string) => timeRange(s) ?? (ev.endDay ? eventTimes(s.replace(/\s*\+\d+$/, "")) : null);
const plus = (t: string, minutes: number) => {
  const m = Math.min(24 * 60, Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + minutes);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

const TESTS = /^(test|exam|quiz|midterm|final|examen|parcial|prueba)$/i;
const CANCEL = /^(no|sin|cancel|cancelar|skip|cancelled)$/i;

/** Is `date` one of the later days of an event across days? */
const laterDay = (input: PlanInput, e: CalendarEvent, date: ISODate) => e.endDay !== undefined && originOf(input, e.id, date) !== date;

/** The one occurrence of `name` on a date (picking by "@HH:MM" when there are several). */
function oneOn(input: PlanInput, name: string, date: ISODate, at?: string): CalendarEvent | string {
  const evs = named(input, name).filter((e) => eventOn(e, date) || laterDay(input, e, date));
  if (!named(input, name).length) return `No event or project called "${name}".`;
  const pick = at ? evs.filter((e) => e.start === at) : evs;
  if (pick.length === 1) return pick[0];
  if (!evs.length) return `${name} doesn't happen on ${date}.`;
  return `${name} happens ${evs.length} times on ${date}; add the time, like "${name} @${evs[0].start}".`;
}

/**
 * "work during Lunch at 50%", "work 30m during Lunch", "work during SO tomorrow": an event you work
 * during, today unless "tomorrow" (or a date) is said; all of it when no amount is. Null when the line
 * isn't one (so quick add can try it before a task).
 */
export function parseWorkDuring(line: string, input: PlanInput, today: ISODate): CommandResult | null {
  let t = line.trim().replace(/\s+/g, " ");
  if (!/^work\b.*\bduring\b/i.test(t)) return null;
  // the date at the end: today (unsaid), tomorrow, or a date like "Dec 18"
  let date = today;
  const tm = t.match(/ (today|tomorrow)$/i);
  if (tm) {
    if (/tomorrow/i.test(tm[1])) date = addDays(today, 1);
    t = t.slice(0, tm.index);
  } else {
    const w = t.split(" ");
    for (const k of [3, 2, 1]) {
      if (w.length <= k + 2) continue;
      const d = readDates(w.slice(-k), today);
      if (d && d.from === d.to) {
        date = d.from;
        t = w.slice(0, -k).join(" ");
        break;
      }
    }
  }
  const AMT = "(\\d+)\\s*(%|m|min|h)";
  const before = t.match(new RegExp(`^work ${AMT} during (?:it )?(.+)$`, "i"));
  const after = t.match(new RegExp(`^work during (.+?)(?: (?:at|for) ${AMT})?$`, "i"));
  const [name, num, unit] = before ? [before[3], before[1], before[2]] : after ? [after[1], after[2], after[3]] : [];
  if (!name) return null;
  const ev = oneOn(input, name.trim(), date);
  if (typeof ev === "string") return { ok: false, error: ev };
  const k = num !== undefined ? Number(num) : undefined;
  if (k !== undefined && unit === "%" && (k < 5 || k > 100)) return { ok: false, error: "Say a share between 5% and 100%." };
  const amount = k === undefined ? {} : unit === "%" ? (k < 100 ? { share: k / 100 } : {}) : { minutes: Math.max(5, unit === "h" ? k * 60 : k) };
  return { ok: true, edits: [{ kind: "free", eventId: ev.id, date, ...amount }] };
}

export function parseScheduleCommand(text: string, input: PlanInput, today: ISODate): CommandResult {
  const edits: ScheduleEdit[] = [];
  for (const raw of text.split(/\n|;/).map((x) => x.trim()).filter(Boolean)) {
    const r = parseLine(raw, input, today);
    if (!r.ok) return r;
    edits.push(...r.edits);
  }
  return edits.length ? { ok: true, edits } : { ok: false, error: "Type a change, like “no class Dec 8”." };
}

/**
 * "move Big ride Sat to Sun", "move IRM Dec 15 to Dec 16 10:00-12:00": one occurrence on another day, at its
 * time unless one is given. Null when the line isn't one.
 */
function parseMoveDay(line: string, input: PlanInput, today: ISODate): CommandResult | null {
  const words = line.trim().split(/\s+/);
  if (!/^(move|mover|mueve)$/i.test(words[0] ?? "")) return null;
  // the last "to" splits where it is from where it goes ("move Ride Sat to Sun")
  const lower = words.map((w) => w.toLowerCase());
  const k = Math.max(lower.lastIndexOf("to"), lower.lastIndexOf("al"), lower.lastIndexOf("→"), lower.lastIndexOf("->"));
  if (k < 2) return { ok: false, error: "Say where it goes, like “move Big ride Sat to Sun”." };
  let target = words.slice(k + 1);
  const last = target.length > 1 ? target[target.length - 1] : "";
  const timed = !!eventTimes(last);
  if (timed) target = target.slice(0, -1);
  const to = readDates(target, today);
  if (!to || to.from !== to.to) return { ok: false, error: `Can't read the day “${target.join(" ")}”: try “Sun”, “tomorrow” or “Dec 14”.` };
  const f = findDates(words.slice(1, k), today);
  if (!f || !f.before.length || f.dates.from !== f.dates.to) return { ok: false, error: "Say which one and its day, like “move Big ride Sat to Sun”." };
  let name = f.before.join(" ");
  let at = f.after[0]?.startsWith("@") ? (hhmm(f.after[0].slice(1)) ?? undefined) : undefined;
  const am = name.match(/^(.*?)\s*@(\d{1,2}:\d{2})$/);
  if (am) [name, at] = [am[1], hhmm(am[2]) ?? undefined];
  // the day it's on now, which may be one it was moved to already
  const from = f.dates.from;
  const movedHere = named(input, name).filter((e) => input.eventChanges.some((c) => c.eventId === e.id && c.day === from && c.date !== from && !c.cancel) && (!at || e.start === at));
  const ev = movedHere.length === 1 ? movedHere[0] : oneOn(input, name, from, at);
  if (typeof ev === "string") return { ok: false, error: ev };
  const tr = timed ? newTimes(ev, last) : null;
  if (timed && !tr) return { ok: false, error: `${ev.title} can't end before it starts.` };
  // a weekday alone is the closest one to the day it's on ("Sat to Sun": the next day; "Sun to Sat": the day before)
  const wd = target.length === 1 ? weekdayOf(target[0]) : null;
  const ahead = wd === null ? 0 : (wd - weekdayIndex(from) + 7) % 7;
  const date = wd === null ? to.from : addDays(from, ahead > 3 ? ahead - 7 : ahead);
  return { ok: true, edits: [{ kind: "day", eventId: ev.id, date: from, to: date, ...(tr && { start: tr.start, end: tr.end }) }] };
}

/** "leave uni at 18:00 Fri", "leave at 18", "leave home at 9:30 tomorrow", "set off at 9:30": when that day's trip is. */
function parseTripTime(line: string, input: PlanInput, today: ISODate): CommandResult | null {
  const m = line.trim().match(/^(?:(leave|leaving)(?:\s+(?!at\s)(.+?))?|set(?:ting)?\s+off)\s+at\s+(\d{1,2}(?::?\d{2})?)(?:\s+(?:on\s+)?(.+))?$/i);
  if (!m) return null;
  const minute = tripTime(m[3]);
  if (minute === null) return { ok: false, error: `Can't read the time “${m[3]}”: try “leave uni at 18:00”.` };
  const dates = m[4] ? readDates(m[4].split(/\s+/), today) : { from: today, to: today };
  if (!dates || dates.from !== dates.to) return { ok: false, error: `Can't read the day “${m[4]}”: try “Fri”, “tomorrow” or “Dec 14”.` };
  const t = tripNamed(input, dates.from, m[1] ? m[2] : homePlace(placesOn(input, dates.from)));
  if (typeof t === "string") return { ok: false, error: t };
  const problem = tripProblem(input, dates.from, t, minute);
  if (problem) return { ok: false, error: problem };
  return { ok: true, edits: [{ kind: "trip", eventId: t.eventId, date: dates.from, [t.field]: minute === t.usual ? null : toClock(minute) }] };
}

function parseLine(line: string, input: PlanInput, today: ISODate): CommandResult {
  const trip = parseTripTime(line, input, today);
  if (trip) return trip;
  const wd = parseWorkDuring(line, input, today);
  if (wd) return wd;
  const mv = parseMoveDay(line, input, today);
  if (mv) return mv;
  // "hours on Fri: 3h", "change today's hours 2h30", "Fri's hours 3h" → "3h Fri"
  const hm = line.trim().match(/^(?:change\s+|set\s+)?(?:(?:the\s+)?hours\s+(?:on\s+|for\s+)?(.+?)|(.+?)['’]s\s+hours)\s*:?\s+(?:to\s+)?(\d[\dhm.:]*)$/i);
  if (hm) return parseLine(`${hm[3]} ${hm[1] ?? hm[2]}`, input, today);
  // a label after ": " (not a time)
  let label = "";
  let body = line;
  const lm = line.match(/^(.*?):\s+([^\d\s].*)$/);
  if (lm) [body, label] = [lm[1], lm[2].trim()];
  const words = body.split(/\s+/).filter(Boolean);
  const lower = words.map((w) => w.toLowerCase());

  // plan range
  const pm = body.match(/^plan\s+(starts?|ends?|from|until|to)\s+(.+)$/i);
  if (pm) {
    const d = readDates(pm[2].split(/\s+/), today);
    if (!d) return { ok: false, error: `Can't read the date "${pm[2]}".` };
    return { ok: true, edits: [/^(start|from)/i.test(pm[1]) ? { kind: "horizon", start: d.from } : { kind: "horizon", end: d.to }] };
  }

  // marker: "marker Jan 20 SO final", "exam Jan 20 SO final", "deadline Jan 31 Thesis"
  const mk = lower[0]?.match(/^(marker|hito|exam|examen|deadline|entrega|holiday)$/);
  if (mk) {
    const f = findDates(words.slice(1), today);
    if (f) {
      const title = [...f.before, ...f.after].join(" ") || label;
      if (!title) return { ok: false, error: "Give the marker a name, like “marker Jan 20 SO final”." };
      const kind: Marker["kind"] = /exam/.test(mk[1]) ? "exam" : /deadline|entrega/.test(mk[1]) ? "deadline" : mk[1] === "holiday" ? "holiday" : "other";
      return { ok: true, edits: [{ kind: "marker", date: f.dates.from, title, markerKind: kind }] };
    }
  }

  const f = findDates(words, today);
  if (!f) return { ok: false, error: `Can't find a date in “${line}”. Try “Dec 8”, “Dec 22 - Jan 7” or a weekday.` };
  const { dates, after } = f;
  // "no class on Friday", "el viernes"
  const before = f.before.length > 1 && /^(on|el)$/i.test(f.before.at(-1)!) ? f.before.slice(0, -1) : f.before;
  const rest = after.join(" ");

  // "away Dec 24 - 26", "off Fri"
  if (before.length === 1 && /^(away|off|libre|fuera|vacation|vacaciones)$/i.test(before[0]) && !rest)
    return { ok: true, edits: [{ kind: "hours", from: dates.from, to: dates.to, hours: 0, label }] };
  // "3h Dec 9-12", "only 2h30 Fri"
  const hb = before.filter((w) => !/^(only|solo|just|on)$/i.test(w));
  if (hb.length === 1 && !rest) {
    const d = parseDuration(hb[0], "h", ["m", "h"]);
    if (d.ok && /\d/.test(hb[0])) return { ok: true, edits: [{ kind: "hours", from: dates.from, to: dates.to, hours: d.minutes / 60, label }] };
  }

  // "no class, commute Dec 22 - Jan 7", "no IRM Dec 15", "cancel IRM Dec 15"
  if (before.length >= 2 && CANCEL.test(before[0]) && !rest) {
    const what = before.slice(1).join(" ");
    const cats = what.split(/\s*,\s*|\s+and\s+|\s+y\s+/).map(norm).filter(Boolean);
    const known = new Set(input.events.map((e) => norm(e.category)).filter(Boolean));
    if (cats.every((c) => known.has(c)) && !named(input, what).length) return { ok: true, edits: [{ kind: "holiday", from: dates.from, to: dates.to, categories: cats, label }] };
    const evs = named(input, what);
    if (!evs.length) return { ok: false, error: `No category, event or project called “${what}”.` };
    const edits: ScheduleEdit[] = [];
    for (const date of dateRange(dates.from, dates.to)) for (const e of evs) if (eventOn(e, date) || (laterDay(input, e, date) && !edits.some((x) => "eventId" in x && x.eventId === e.id))) edits.push({ kind: "cancel", eventId: e.id, date, scope: "one" });
    if (!edits.length) return { ok: false, error: `${what} doesn't happen then.` };
    return { ok: true, edits };
  }

  // "IRM from Jan 12 11:00-13:00", "IRM room TIT41 from Jan 10"
  const fromIdx = before.findIndex((w) => /^(from|desde)$/i.test(w));
  if (fromIdx > 0 && fromIdx === before.length - 1) {
    const head = before.slice(0, fromIdx);
    const roomAt = head.findIndex((w) => /^(at|room|aula|in|en|place)$/i.test(w));
    const name = (roomAt > 0 ? head.slice(0, roomAt) : head).join(" ");
    const evs = named(input, name).filter((e) => e.date === undefined);
    if (!evs.length) return { ok: false, error: `No repeating event or project called “${name}”.` };
    const tr = timeRange(rest);
    const room = roomAt > 0 ? head.slice(roomAt + 1).join(" ") : "";
    if (!tr && !room) return { ok: false, error: `Say what changes from then on: a time (“${name} from Jan 12 11:00-13:00”) or a place (“${name} at home from Jan 12”).` };
    const edits: ScheduleEdit[] = [];
    for (const e of evs)
      for (const wd of e.weekdays ?? []) {
        // the first such weekday on or after the date
        const first = addDays(dates.from, (wd - weekdayIndex(dates.from) + 7) % 7);
        if (tr) edits.push({ kind: "time", eventId: e.id, date: first, start: tr.start, end: tr.end, scope: "following" });
        if (room) edits.push({ kind: "place", eventId: e.id, date: first, place: room });
      }
    return { ok: true, edits };
  }

  // "Dec 12 19:00-23:00 Dinner": a one-off event
  if (!before.length && after.length >= 2) {
    // "22:00-05:00 +2 Flight"
    if (/^\+\d+$/.test(after[1]) && !timeRange(after[0]) && eventTimes(after[0] + after[1])) after.splice(0, 2, after[0] + after[1]);
    const tr = eventTimes(after[0]) ?? eventTimes(after.slice(0, 3).join(" "));
    if (tr) {
      const titleWords = eventTimes(after[0]) ? after.slice(1) : after.slice(3);
      const t = titleWords.join(" ");
      const cm = t.match(/^([^:]{1,30}):\s*(.+)$/);
      return { ok: true, edits: [{ kind: "event", date: dates.from, ...tr, title: cm ? cm[2] : t || label || "Event", category: cm ? cm[1].trim() : "" }] };
    }
  }

  // "<name> <date> …": one occurrence
  if (before.length) {
    if (dates.from !== dates.to) return { ok: false, error: "Changing one class takes one date." };
    let name = before.join(" ");
    let at: string | undefined;
    const am = name.match(/^(.*?)\s*@(\d{1,2}:\d{2})$/);
    if (am) [name, at] = [am[1], hhmm(am[2]) ?? undefined];
    let tail = after.map((w) => w.toLowerCase());
    if (tail[0]?.startsWith("@")) {
      at = hhmm(tail[0].slice(1)) ?? undefined;
      tail = tail.slice(1);
    }
    const ev = oneOn(input, name, dates.from, at);
    if (typeof ev === "string") return { ok: false, error: ev };
    const tw = tail.filter((w) => !/^(is|es|a|an|un|una|will|be|becomes|now)$/.test(w));
    if (!tw.length) return { ok: false, error: `Say what happens to ${ev.title} that day: “is a 1h test”, “cancel”, or a time like 10:00-12:00.` };
    // "work 50%", "work during it 30m", "work from 13:30 at 50%"
    const wk = tw.join(" ").match(/^work(?:\s+during(?:\s+it)?)?(?:\s+from\s+(\d{1,2}:\d{2}))?(?:\s+(?:at\s+)?(\d+)\s*(%|m|min))?$/);
    if (wk) {
      const from = wk[1] ? (hhmm(wk[1]) ?? undefined) : undefined;
      const n = wk[2] ? Number(wk[2]) : undefined;
      if (n !== undefined && wk[3] === "%" && (n < 5 || n > 100)) return { ok: false, error: "Say a share between 5% and 100%." };
      return { ok: true, edits: [{ kind: "free", eventId: ev.id, date: dates.from, from, ...(n !== undefined && (wk[3] === "%" ? { share: n / 100 } : { minutes: Math.max(5, n) })) }] };
    }
    if (tw.length === 1 && CANCEL.test(tw[0])) return { ok: true, edits: [{ kind: "cancel", eventId: ev.id, date: dates.from, scope: "one" }] };
    // "at TIT41", "room TIT41": there that day only
    const there = after.slice(after.length - tail.length).filter((w, i) => i > 0 || !/^is$/i.test(w)).join(" ").match(/^(?:at|room|aula|in|en|place)\s+(\D.*)$/i);
    if (there) return { ok: true, edits: [{ kind: "place", eventId: ev.id, date: dates.from, place: there[1], scope: "one" }] };
    const testWord = tw.find((w) => TESTS.test(w));
    if (testWord) {
      const durWord = tw.find((w) => w !== testWord && /\d/.test(w) && !/:/.test(w));
      const startWord = tw.find((w) => /^\d{1,2}:\d{2}$/.test(w));
      const start = (startWord && hhmm(startWord)) || ev.start;
      let end = ev.end;
      if (durWord) {
        const d = parseDuration(durWord, "h", ["m", "h"]);
        if (!d.ok) return { ok: false, error: d.error };
        end = plus(start, d.minutes);
      }
      const word = testWord.toLowerCase();
      return { ok: true, edits: [{ kind: "replace", eventId: ev.id, date: dates.from, title: label || `${ev.title} ${word}`, category: "exam", start, end }] };
    }
    const tr = newTimes(ev, tw.join(" "));
    if (tr) return { ok: true, edits: [{ kind: "time", eventId: ev.id, date: dates.from, start: tr.start, end: tr.end, scope: "one" }] };
    const replaced = tail.join(" ").match(/^(?:replaced? with|becomes|is)\s+(.+)$/i);
    if (replaced) return { ok: true, edits: [{ kind: "replace", eventId: ev.id, date: dates.from, title: replaced[1], category: "", start: ev.start, end: ev.end }] };
    return { ok: false, error: `Can't tell what happens to ${ev.title}: try “is a 1h test”, “cancel” or 10:00-12:00.` };
  }
  return { ok: false, error: `Can't read “${line}”. Examples: “no class Dec 8”, “away Dec 24 - 26”, “SO Dec 18 is a 1h test”.` };
}
