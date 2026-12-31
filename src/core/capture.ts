import { compileCapacity } from "./compile";
import { daysWords, keepFor, setNoLength, setWorkDays, workDaysHours } from "./rough-length";
import { addDays, isDate, weekdayIndex, type ISODate } from "./dates";
import { parseClockTime } from "./events-text";
import { offsetDays, readFieldRef, readTrip, refDate, refOf, refText, setDay, type RefInput } from "./date-ref";
import { isTail, occurrencesOn, originOf, toClock } from "./events";
import { eventProject, isExamCategory, markerProject } from "./project-link";
import type { DateRef, PlanInput, Work } from "./schema";
import { dueMinute, readClock, withTime } from "./due-time";
import { FROM_DONE_WORDS, onItsDates, parseRepeat, repeatText, type Repeat } from "./repeat";
import { ensureProject } from "./projects";
import { readRelative, relativeDay, weekdayOf, type RelativeDate } from "./relative-date";
import { parseHours } from "./text-format";
import { tripPhrase } from "./trips";

/**
 * Quick capture (TODO R4.2): one line becomes a task.
 *
 *   Ir al super 1h15 Wed 20:00     → 1h15 on Wednesday at 20:00 (a set time)
 *   Get the package 1h at 3        → today at 15:00 (re-plans the rest of today)
 *   Meeting 1h Fri at office       → Friday at the office place, done once it's over
 *   Tutoring 1h Fri time later     → Friday, the time picked later
 *   Ir al super 1h15 Wed           → 1h15 due Wednesday
 *   Essay 3h due next friday       → due the Friday of next week (also "due in 3 days", "by next week": its Sunday)
 *   Call the bank 30m by 19:00     → today, done by 19:00 (re-plans from now)
 *   Report 3h due Fri 18:00        → due Friday, done by 18:00 (also "due fri 6pm", "by fri at 18:00")
 *   Report 3h due next Lab         → due at the start of the event "Lab" (its next one), and moves with it
 *   Outline 1h before Essay        → must be done before the task "Essay"
 *   Polish 45m after Essay         → only once "Essay" is done
 *   Flashcards 3h before Exam      → due the day before the event or marker "Exam", and moves with it
 *   Pack 1h before the trip        → due the day before the next trip, and moves with it (also "due before the trip")
 *   Laundry 1h after the trip      → from the day after its last day (also "when I return", "after the Lisbon trip")
 *   Llamar al banco                → the inbox (no time, no day)
 *   Report 3h fri ! #Work          → essential, inside "Work"
 *   Change aligners every 10 days reminder → a reminder (never planned) every 10 days from today
 *   Change aligners every 10 days from done → a reminder whose next one counts from when this one is ticked
 *                                      (also "from when it's done", "cada 10 días desde que lo hago")
 *   Call mum this evening           → today, in the evening (also "esta tarde", "tonight")
 *   Antibiotics 5m for 3 days       → every day, today to the day after tomorrow (after a length, a repeat or "reminder")
 *   Clean the garage about 1h-2h    → planned at 1h30, and 1h is enough when time is short
 *   Buy milk 15m after class        → today, after the last class (an event's category or title)
 *   Floss 2m every mon, thu reminder → a reminder on those weekdays, 2 minutes off each
 *
 * "by / until / before HH:MM" sets a time it must be done by (today unless a
 * day is given). "before / after <task>" links it to an existing task by
 * name. Then words are read from the end: a time, a day (weekday, today,
 * tomorrow or a date), a duration; `!` (essential) and `#Project` can be
 * anywhere. The rest is the name. A weekday means the next one from `today`
 * (today included). "Next week" and "in 3 days" (relative-date.ts) are dates only after due / by / on: "Plan next
 * week" is a name. "Meeting" in the name (also "reunión") makes it done
 * once its time is over (core/done-when-over.ts).
 */
export interface Capture {
  name: string;
  hours?: number;
  date?: ISODate;
  /** at this time on `date` (today when no day is given): a set time */
  time?: string;
  /** "time later", "tbd": you'll pick the time (and day) later */
  later?: boolean;
  /** "at office", "at home or office": where it happens (places the plan knows) */
  places?: string[];
  /** must be done by this time on `date` (the deadline's time) */
  by?: string;
  essential: boolean;
  /** `#word`, matched against work names (case and spaces ignored); with several, one task per project */
  parentRef?: string;
  /** every `#word`, in order: one task in each; a project that doesn't exist yet is made */
  projects?: string[];
  /** an existing task this one must be done before / may only start after */
  before?: { id: string; name: string };
  after?: { id: string; name: string };
  /** "before Exam", an event or a marker: due the day before it (`date`); "due Lab": at its start (`time`). It follows it. A `date` of its own wins. */
  due?: { ref: DateRef; date: ISODate; time?: string; name: string; /** a task has the name too; the exam was taken */ alsoTask?: boolean; /** what it follows, in full, when "the day before" isn't it: "2 days before Lisbon" */ words?: string };
  /** "after the trip", "when I return": nothing of it before this day, which follows the trip (trips.ts) */
  from?: { ref: DateRef; date: ISODate; name: string };
  /** "every 10 days": a repeating task (the date, if any, is its first day) */
  repeat?: Repeat;
  /** "about 1h-2h": the least and the most; `hours` is halfway */
  range?: { min: number; max: number };
  /** "for 3 days", of what repeats: the last day of it */
  until?: ISODate;
  /** "at night", "in the morning", "after class" (from its end): the time of day it goes in */
  when?: string;
  /** "after class": what `when` starts after */
  whenAfter?: string;
  /** "no length", "2 work days", "keep 5 days" (core/rough-length.ts) */
  rough?: { noLength?: true; workDays?: number; keep?: number };
  /** "reminder", "remind me to…": seen and ticked in Today, never planned (core/reminders.ts); a length is its minutes */
  reminder?: boolean;
  /** "meeting" in the name: done once its time is over */
  meeting?: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/** The task named at the start of `text` (exact name first, then the longest name it starts with). */
function matchTask(work: Work[], text: string): Work | undefined {
  const k = norm(text);
  if (!k) return undefined;
  const leaves = work.filter((w) => !work.some((x) => x.parent === w.id) || w.demand.kind !== "fixed" || w.demand.hours > 0);
  return leaves.find((w) => norm(w.name) === k) ?? leaves.filter((w) => norm(w.name).startsWith(k)).sort((a, b) => a.name.length - b.name.length)[0];
}

/**
 * The event or marker `text` names, for "before Exam": any marker, a one-off event, or an exam (a repeating class
 * or meal stays part of the name: "Call mum before lunch"). Its whole name; an exam also by a unique start. Two
 * that answer alike are settled by the line's #project, else neither is taken. `on`: for "due Lab", its own start
 * instead of the day before, and any event (from `nowMinute` on: one that started today is over).
 */
function matchDated(plan: RefInput & { events?: PlanInput["events"] }, text: string, today: ISODate, project: Work | undefined, on?: { nowMinute?: number }): (NonNullable<Capture["due"]> & { exact: boolean }) | null {
  const low = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const k = low(text);
  const things = [
    ...plan.markers.map((m) => ({ kind: "marker" as const, id: m.id, name: m.title, exam: m.kind === "exam", any: true, repeats: false, projectId: markerProject(plan, m)?.id })),
    ...(plan.events ?? []).map((e) => ({ kind: "event" as const, id: e.id, name: e.title, exam: isExamCategory(e.category), any: e.date !== undefined, repeats: e.date === undefined, projectId: eventProject(plan, e)?.id })),
  ].filter((x) => x.any || x.exam || on);
  let hits = things.filter((x) => low(x.name) === k);
  const exact = hits.length > 0;
  if (!exact && k.length >= 2) hits = things.filter((x) => x.exam && low(x.name).startsWith(k));
  // only those still ahead: the day before must not be past
  const ahead = hits.flatMap((x) => {
    const from = (day: ISODate) => refDate(plan, { kind: x.kind, id: x.id }, day);
    if (on) {
      const ahead = (r: ReturnType<typeof from>) => ("date" in r && (r.date > today || (r.date === today && dueMinute(r.time) > (on.nowMinute ?? 0))) ? [{ ...x, date: r.date, time: r.time }] : []);
      const first = ahead(from(today));
      return first.length ? first : ahead(from(addDays(today, 1)));
    }
    const r = from(addDays(today, 1));
    return "date" in r && r.date > today ? [{ ...x, date: r.date, time: undefined }] : [];
  });
  const mine = ahead.length > 1 && project ? ahead.filter((x) => x.projectId === project.id) : ahead;
  if (mine.length !== 1) return null;
  const x = mine[0];
  // a moved occurrence is kept under its usual day
  const origin = x.repeats ? originOf({ ...plan, eventChanges: plan.eventChanges ?? [] }, x.id, x.date) : x.date;
  if (on) return { ref: { kind: x.kind, id: x.id, ...(x.repeats && { on: origin }) }, date: x.date, ...(x.time && { time: x.time }), name: x.name, exact };
  return { ref: { kind: x.kind, id: x.id, days: -1, ...(x.repeats && { on: origin }) }, date: addDays(x.date, -1), name: x.name, exact };
}

type DatedPlan = RefInput & { events?: PlanInput["events"] };

/**
 * A trip, a holiday or a labelled change for "before the trip", "after Lisbon", by its whole name: the day before its
 * first day, or the day after its last. "The trip" may be a task really called that (`task`). Null: none, or the day is past.
 */
function matchTrip(plan: DatedPlan, text: string, today: ISODate, side: "before" | "after"): { task: string } | NonNullable<Capture["from"]> | null {
  const t = readTrip(plan, text, today, true);
  if (!t || t === "none") return null;
  if (t.kind === "task") return { task: t.id };
  const ref: DateRef = { ...t, ...(t.kind === "period" && !t.edge && { edge: side === "before" ? ("start" as const) : ("end" as const) }), days: side === "before" ? -1 : 1 };
  const d = refDate(plan, ref, today);
  // "after the trip" is after its dates, so its name says enough; the return is said as what it is
  const name = refText({ ...ref, days: undefined, ...(tripPhrase(text)?.what !== "return" && { edge: undefined }) }, plan).replace(/^start of /, "");
  return "date" in d && d.date >= today ? { ref, date: d.date, name } : null;
}

/** "due the day before Exam", "due 2 days after the trip", "due the trip": a day of its own counted from something. */
function matchPhrase(plan: DatedPlan, text: string, today: ISODate): NonNullable<Capture["due"]> | null {
  const rel = text.match(/^(.+?)\s+(?:before|after)\s+\S/i);
  if (!(rel && offsetDays(rel[1]) !== null) && !tripPhrase(text)) return null;
  const r = readFieldRef(text, { input: plan, today, due: true });
  if (!r.ok || !r.ref || !r.date || r.date < today) return null;
  const words = refText(r.ref, plan);
  return { ref: r.ref, date: r.date, ...(r.time && { time: r.time }), name: words, words };
}

/** "3", "3pm", "15:00", "3:30pm" as HH:MM; a bare hour means the afternoon when that's likelier (`now`: minutes, today). */
function readTime(raw: string, now?: number): string | null {
  const m = raw.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "pm" ? 12 : 0);
  } else if (m[2] === undefined && h >= 1 && h <= 11) {
    // "at 3": nobody means 03:00; "at 9" after 9 in the morning means tonight
    if (h <= 6 || (now !== undefined && h * 60 <= now)) h += 12;
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const like = (e: { title: string; category: string }, said: string) => [e.title, e.category].some((x) => norm(x) === norm(said));
/** The last event of a day called that, or of that category; of the first day that has one, up to `ahead` days later. */
function lastOf(plan: DatedPlan, said: string, date: ISODate, ahead: number): { date: ISODate; end: number } | null {
  if (!plan.horizon || !plan.eventChanges) return null;
  for (let i = 0; i <= ahead; i++) {
    const d = addDays(date, i);
    const ends = occurrencesOn({ ...plan, series: (plan as Partial<PlanInput>).series ?? [] } as PlanInput, d).filter((o) => !isTail(o) && like(o, said)).map((o) => o.end);
    const end = Math.max(...ends);
    if (ends.length && end <= 23 * 60) return { date: d, end };
  }
  return null;
}

export interface CaptureOptions {
  /** minutes since midnight now, to read "at 9" and drop times already gone today */
  nowMinute?: number;
  /** the plan's places, for "at office" */
  places?: string[];
  /** the plan's events and markers, for "before Exam" */
  plan?: RefInput & { events?: PlanInput["events"] };
}

export function parseCapture(line: string, today: ISODate, work: Work[] = [], opts: CaptureOptions = {}): Capture | null {
  const words = line.trim().split(/\s+/).filter(Boolean);
  let essential = false;
  let reminder = false;
  const tags: string[] = [];
  const kept: string[] = [];
  // "remind me to …", "recuérdame …": a reminder
  const lead = words.slice(0, 4).join(" ").match(/^(remind me to|remind me|recu[eé]rdame que|recu[eé]rdame)\s/i);
  if (lead) {
    reminder = true;
    words.splice(0, lead[1].split(/\s+/).length);
  }
  for (const w of words) {
    if (w === "!") essential = true;
    else if (/^(reminder|remind|recordatorio)$/i.test(w)) reminder = true;
    else if (/^#\S+/.test(w)) tags.push(w.slice(1));
    else kept.push(w);
  }
  let text = kept.join(" ");

  // "about 1h-2h", "30-45m", "about 2h": how long, give or take
  let range: Capture["range"];
  const ABOUT = String.raw`(?:(?:about|around|roughly|unos|unas|aprox\.?)\s+|~\s*)`;
  const LEN = String.raw`\d[\d.]*(?:h\d*m?|m|min)`;
  const rangeM = text.match(new RegExp(String.raw`(?:^|\s)${ABOUT}?(\d[\d.]*(?:h\d*m?|m|min)?)\s*[-–]\s*(${LEN})(?=[\s,.;]|$)`, "i"));
  if (rangeM && !rangeM[0].includes(":")) {
    // "1-2h": the first has the second's unit
    const [a, b] = [parseHours(/[a-z]/i.test(rangeM[1]) ? rangeM[1] : `${rangeM[1]}${/m/i.test(rangeM[2]) && !/h/i.test(rangeM[2]) ? "m" : "h"}`), parseHours(rangeM[2])];
    if (a !== null && b !== null && a > 0 && b > a && b <= 24 && text.length > rangeM[0].length) {
      range = { min: a, max: b };
      text = `${text.slice(0, rangeM.index)} ${text.slice(rangeM.index! + rangeM[0].length)}`.replace(/\s+/g, " ").trim();
    }
  }
  text = text.replace(new RegExp(String.raw`(^|\s)${ABOUT}(?=${LEN}(?:[\s,.;]|$))`, "i"), "$1");
  // "for 3 days", "for 2 weeks": how long what repeats goes on; a name else ("Pack for 3 days")
  let lasts: number | undefined;
  const lastsM = text.match(/(?:^|\s)(?:for|durante|por)\s+(\d{1,3})\s*(days?|d[ií]as?|weeks?|semanas?)(?=[\s,.;]|$)/i);
  if (lastsM && Number(lastsM[1]) > 0 && !/\bkeep(?: it)?$/i.test(text.slice(0, lastsM.index)) && (reminder || /(?:^|\s)(?:every|cada|daily)\s/i.test(text) || new RegExp(String.raw`\s${LEN}$`, "i").test(text.slice(0, lastsM.index)))) {
    lasts = Number(lastsM[1]) * (/^(w|s)/i.test(lastsM[2]) ? 7 : 1);
    text = (text.slice(0, lastsM.index) + text.slice(lastsM.index! + lastsM[0].length)).trim();
  }

  // "no length", "2 work days", "keep for 5 days": rough lengths
  let rough: Capture["rough"];
  const roughM = text.match(/(?:^|\s),?\s*(?:(no length|sin duraci[oó]n)|(\d+(?:\.\d+)?)\s*(?:full\s+)?work\s?days?|(?:keep(?: it)?(?: for)?)\s+(\d{1,3})\s*(?:days?|d))(?=[\s,.;]|$)/i);
  if (roughM && (roughM[1] || Number(roughM[2] ?? roughM[3]) >= 0.25) && text.length > roughM[0].length) {
    rough = roughM[1] ? { noLength: true } : roughM[2] ? { workDays: Math.min(365, Number(roughM[2])) } : { keep: Number(roughM[3]) };
    if (rough.keep) reminder = true;
    text = (text.slice(0, roughM.index) + text.slice(roughM.index! + roughM[0].length)).trim();
  }

  // "time later", "tbd": the time is picked later
  let later = false;
  const laterM = text.match(/(?:^|\s),?\s*(time later|time tbd|pick later|tbd|hora luego|hora por definir)(?=[\s,.;]|$)/i);
  if (laterM) {
    later = true;
    text = (text.slice(0, laterM.index) + text.slice(laterM.index! + laterM[0].length)).trim();
  }
  // "at office", "at home or office", "en la oficina": a place the plan knows
  let places: string[] | undefined;
  const known = opts.places ?? [];
  if (known.length) {
    const alt = known.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const plM = text.match(new RegExp(`(?:^|\\s)(?:at|en|@)\\s*(?:the |la |el )?((?:${alt})(?:\\s+(?:or|o)\\s+(?:${alt}))*)(?=\\s|$)`, "i"));
    if (plM) {
      places = plM[1].split(/\s+(?:or|o)\s+/i).map((x) => known.find((p) => p.toLowerCase() === x.toLowerCase())!).filter(Boolean);
      text = (text.slice(0, plM.index) + text.slice(plM.index! + plM[0].length)).trim();
    }
  }
  // "by 19:00", "due 6pm" (also until / before / hasta / antes de) and "due Fri 18:00", "by fri at 6pm": a time it must be done by
  let by: string | undefined;
  const takeBy = (from: number, to: number, time: string) => {
    by = time;
    text = `${text.slice(0, from)} ${text.slice(to)}`.replace(/\s+/g, " ").trim();
  };
  const CLOCK = String.raw`\d{1,2}:\d{2}(?:\s*[ap]m)?|\d{1,2}\s*[ap]m`;
  const byM = text.match(new RegExp(String.raw`\s(?:due(?: at| by)?|by|until|before|hasta|antes de)\s+(${CLOCK})(?=[\s,.;]|$)`, "i"));
  const byT = byM && readClock(byM[1]);
  if (byM && byT) takeBy(byM.index!, byM.index! + byM[0].length, byT);
  else
    for (const m of text.matchAll(/(?<=\s)(?:due(?: on| by)?|by|para(?: el)?)\s+(?=\S)/gi)) {
      const from = m.index + m[0].length;
      const words = [...text.slice(from).matchAll(/\S+/g)];
      const d = readDue(words.map((x) => x[0].replace(/[,;.]+$/, "")), today);
      const last = d && words[d.n - 1];
      if (!last) continue;
      const end = from + last.index + last[0].length;
      const t = text.slice(end).match(new RegExp(String.raw`^\s+(?:(?:at|a las|a la|by)\s+)?(${CLOCK})(?=[\s,.;]|$)`, "i"));
      const time = t && readClock(t[1]);
      if (t && time) takeBy(end, end + t[0].length, time);
      break;
    }
  // "at 3", "at 15:30", "a las 5", "3pm": the time
  let atTime: string | undefined;
  const atM = text.match(/(?:^|\s)(?:(?:at|a las|a la)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)|(\d{1,2}(?::\d{2})?(?:am|pm)))(?=\s|$)/i);
  if (atM) {
    const t = readTime(atM[1] ?? atM[2], opts.nowMinute);
    if (t) {
      atTime = t;
      text = (text.slice(0, atM.index) + text.slice(atM.index! + atM[0].length)).trim();
    }
  }

  // "every 10 days", "every 2 weeks", "cada 10 días": repeats
  let repeat: Repeat | undefined;
  const repM = text.match(new RegExp(String.raw`(?:^|\s)((?:every|cada)\s+(?:\d+\s*)?(?:days?|d|weeks?|w|semanas?|d[ií]as?)(?:,?\s+${FROM_DONE_WORDS})?)(?=\s|$)`, "i"));
  if (repM) {
    const r = parseRepeat(repM[1]);
    if (typeof r !== "string") {
      repeat = r;
      // only a reminder can count from when it's done
      if (r.fromDone) reminder = true;
      text = (text.slice(0, repM.index) + text.slice(repM.index! + repM[0].length)).trim();
    }
  }
  // "every mon, thu", "cada lunes y jueves": repeats on weekdays
  if (!repeat) {
    const day = "(?:mon|tue|wed|thu|fri|sat|sun|lun|mar|mi[eé]|jue|vie|s[aá]b|dom)[a-zéá]*";
    const wdM = text.match(new RegExp(String.raw`(?:^|\s)((?:every|cada)\s+${day}(?:(?:\s*,\s*|\s+and\s+|\s+y\s+|\s+)${day})*)(?=\s|$)`, "i"));
    const r = wdM ? parseRepeat(wdM[1]) : null;
    if (wdM && r && typeof r !== "string" && r.weekdays) {
      repeat = r;
      text = (text.slice(0, wdM.index) + text.slice(wdM.index! + wdM[0].length)).trim();
    }
  }
  // "at night", "in the morning", "por la tarde": the time of day
  let when: string | undefined;
  /** "this evening": today's */
  let thisDay = false;
  const whenM = text.match(/(?:^|\s)(at night|tonight|(?:in the|this) (?:morning|afternoon|evening)|esta (?:mañana|manana|tarde|noche)|por la (?:mañana|manana|tarde|noche)|de noche)(?=\s|$)/i);
  if (whenM) {
    const k = whenM[1].toLowerCase();
    if (/^(this|esta|tonight)/.test(k)) thisDay = true;
    when = /night|noche/.test(k) ? "21:00-24:00" : /morning|ma[ñn]ana/.test(k) ? "morning" : /afternoon|tarde/.test(k) ? "afternoon" : "evening";
    text = (text.slice(0, whenM.index) + text.slice(whenM.index! + whenM[0].length)).trim();
  }

  // "due Fri", "due 2026-12-12", "by tomorrow", "para el viernes": a due date
  let dueDate: RelativeDate | undefined;
  for (const m of text.matchAll(/(?<=\s)(?:due(?: on| by)?|by|para(?: el)?)\s+(?=\S)/gi)) {
    const words = text.slice(m.index + m[0].length).split(/\s+/);
    const d = readDue(words.map((x) => x.replace(/[,;.]+$/, "")), today);
    if (!d) continue;
    dueDate = d;
    text = [text.slice(0, m.index), ...words.slice(d.n)].join(" ").trim();
    break;
  }
  // "before Essay" / "after Essay": linked to an existing task by name
  let before: Capture["before"];
  let after: Capture["after"];
  let due: Capture["due"];
  // "due Lab", "due next Lab": at the start of an event (or on a marker's day) by its name, the most words that are one
  if (opts.plan && !dueDate)
    for (const m of text.matchAll(/(?<=\s)(?:due(?: at| by)?|by|para(?: el| la)?)\s+(?:next\s+)?(?=\S)/gi)) {
      const words = text.slice(m.index + m[0].length).split(/\s+/);
      for (let n = words.length; n > 0 && !due; n--) {
        const phrase = words.slice(0, n).join(" ").replace(/[,;.]+$/, "");
        const hit = matchDated(opts.plan, phrase, today, findParent(work, tags[0]), { nowMinute: opts.nowMinute }) ?? matchPhrase(opts.plan, phrase, today);
        if (!hit) continue;
        const { exact: _, ...d } = { exact: true, ...hit };
        void _;
        due = d;
        text = [text.slice(0, m.index), ...words.slice(n)].join(" ").trim();
      }
      if (due) break;
    }
  let from: Capture["from"];
  let whenAfter: string | undefined;
  // "when I return": only with a phrase for coming back, "when" is an ordinary word
  const back = opts.plan && text.match(/\s(when|once|cuando)\s+(.+)$/i);
  const rel = (back && tripPhrase(back[2].replace(/\s+\d\S*$/, ""))?.what === "return" ? back : null) ?? text.match(/\s(?:due\s+(?=before|after))?(before|after|antes del?|después del?|despues del?)\s+(.+)$/i);
  if (rel) {
    const isBefore = /^(before|antes)/i.test(rel[1]);
    let target = matchTask(work, rel[2]);
    // "before Exam 3h": the length stays in the line
    const tail = rel[2].match(/^(.*?)(\s+\d[\d.]*(?:h\d*m?|m|min))?$/i)!;
    const dated = opts.plan && isBefore ? matchDated(opts.plan, tail[1].replace(/[,;.]+$/, ""), today, findParent(work, tags[0])) : null;
    // a whole name beats the start of one; a task and an exam with the same name: the exam
    const taskExact = !!target && norm(target.name) === norm(tail[1]);
    const trip = opts.plan && !taskExact && !dated?.exact ? matchTrip(opts.plan, tail[1].replace(/[,;.]+$/, ""), today, isBefore ? "before" : "after") : null;
    if (trip && "task" in trip) target = work.find((w) => w.id === trip.task);
    if (trip && "ref" in trip) {
      if (isBefore) due = trip;
      else from = trip;
      text = text.slice(0, rel.index).trim() + (tail[2] ?? "");
    } else if (dated && (dated.exact || !taskExact) && (dated.exact || !target)) {
      const { exact: _, ...d } = dated;
      void _;
      due = { ...d, ...(taskExact && { alsoTask: true }) };
      text = text.slice(0, rel.index).trim() + (tail[2] ?? "");
    } else if (target) {
      const link = { id: target.id, name: target.name };
      if (isBefore) before = link;
      else after = link;
      text = text.slice(0, rel.index).trim() + (trip ? (tail[2] ?? "") : "");
    }
    // "after class": an event's category or title, when no task has the name (the most words that are one)
    if (!isBefore && !target && !from && !when && opts.plan) {
      const words = rel[2].split(/\s+/);
      for (let n = words.length; n > 0 && !whenAfter; n--) {
        const said = words.slice(0, n).join(" ").replace(/[,;.]+$/, "");
        if (!opts.plan.events?.some((e) => like(e, said))) continue;
        whenAfter = said;
        text = [text.slice(0, rel.index), ...words.slice(n)].join(" ").trim();
      }
    }
  }

  const rest = text.split(/\s+/).filter(Boolean);
  let time: string | undefined = atTime;
  let day: RelativeDate | undefined;
  let hours: number | undefined;
  // read from the end, each kind at most once
  const clean = (x: string) => x.replace(/[,;.]+$/, "");
  for (let guard = 0; guard < 3 && rest.length > 1; guard++) {
    const last = clean(rest[rest.length - 1]);
    const t = time === undefined && /^\d{1,2}:\d{2}$/.test(last) ? parseClockTime(last) : null;
    if (t) {
      time = t;
      rest.pop();
      continue;
    }
    // a day: "tue", "2026-12-09", or two words ("Dec 9", "9 dic"); "on" / "el" before it goes too
    const rel = day === undefined ? relativeAtEnd(rest.map(clean), today) : null;
    if (rel) {
      day = rel;
      rest.splice(rest.length - rel.n);
      continue;
    }
    const one = day === undefined ? readDay(last, today) : null;
    const two = day === undefined && !one && rest.length > 2 ? readMonthDay(clean(rest[rest.length - 2]), last, today) : null;
    if (one || two) {
      day = { from: (one ?? two)!, to: (one ?? two)!, n: 1 };
      rest.pop();
      if (two) rest.pop();
      if (rest.length > 1 && /^(on|el|the)$/i.test(clean(rest[rest.length - 1]))) rest.pop();
      continue;
    }
    const h = hours === undefined && /^\d[\d.]*(?:h\d*m?|m|min)$/i.test(last) ? parseHours(last) : null;
    if (h !== null && h > 0 && h <= 24) {
      hours = h;
      rest.pop();
      continue;
    }
    break;
  }
  let name = clean(rest.join(" ").trim());
  if (!name) return null;
  if (range) hours = Math.max(range.min, Math.round(((range.min + range.max) / 2) * 4) / 4);
  // "next week" is its Sunday as a deadline; its Monday as a first day, a set day or a reminder's
  const span = day ?? dueDate;
  let date = span && relativeDay(span, !repeat && !time && !later && !reminder);
  if (thisDay && !date) date = today;
  // after today's last one (or that day's; with no day said and none today, the next day that has it)
  if (whenAfter) {
    const at = lastOf(opts.plan!, whenAfter, date ?? today, date || repeat ? 0 : 6);
    if (at && !repeat) [date, when] = [at.date, `${toClock(at.end)}-24:00`];
    else [name, whenAfter] = [`${name} ${rel![1]} ${whenAfter}`, undefined];
  }
  // for so many days, from its first
  let until: ISODate | undefined;
  if (lasts) {
    repeat ??= { every: 1 };
    date ??= today;
    until = addDays(date, lasts - 1);
  }
  // no day: today, or tomorrow when that time has gone, as for a set time
  if (by && !date && !due) date = !repeat && opts.nowMinute !== undefined && dueMinute(by) <= opts.nowMinute ? addDays(today, 1) : today;
  if (by && due) by = undefined;
  // a time without a day: today, or tomorrow when that time is already gone
  if (time && !date && !repeat) date = opts.nowMinute !== undefined && Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) <= opts.nowMinute ? addDays(today, 1) : today;
  if (later) time = undefined;
  // a day, a set time or a repeat of its own says when: the event doesn't
  if (date || time || later || repeat || reminder) due = undefined;
  // so does a set time, and a date that is a first day already
  if (time || later || (date && (repeat || reminder))) from = undefined;
  const parentRef = tags[0];
  const meeting = !reminder && /(?:^|[^\p{L}])(?:meetings?|reuni[oó]n(?:es)?)(?=[^\p{L}]|$)/iu.test(name);
  return {
    name,
    essential,
    ...(hours !== undefined && { hours }),
    ...(date && { date }),
    ...(time && { time }),
    ...(by && { by }),
    ...(parentRef && { parentRef }),
    ...(tags.length > 0 && { projects: tags }),
    ...(before && { before }),
    ...(after && { after }),
    ...(due && { due }),
    ...(from && { from }),
    ...(repeat && { repeat }),
    ...(range && { range }),
    ...(until && { until }),
    ...(when && { when }),
    ...(whenAfter && { whenAfter }),
    ...(later && { later }),
    ...(places?.length && { places }),
    ...(reminder && { reminder }),
    ...(rough && { rough }),
    ...(meeting && { meeting }),
  };
}

/** What "due" is followed by: "next friday", "in 3 days", "Dec 9", "fri". */
function readDue(words: string[], today: ISODate): RelativeDate | null {
  const rel = readRelative(words, today);
  if (rel) return rel;
  const two = words[1] ? readMonthDay(words[0], words[1], today) : null;
  const d = two ?? readDay(words[0], today);
  return d ? { from: d, to: d, n: two ? 2 : 1 } : null;
}

/**
 * A relative date at the end of a name, with the "on" / "el" before it. Without one only "next friday" counts (its
 * weekday would be read as a date anyway); "Plan next week" and "Read in 2 weeks" are names.
 */
function relativeAtEnd(words: string[], today: ISODate): RelativeDate | null {
  for (let n = Math.min(5, words.length - 1); n >= 2; n--) {
    const tail = words.slice(-n);
    const on = /^(on|el)$/i.test(tail[0]);
    const r = readRelative(on ? tail.slice(1) : tail, today);
    if (!r || r.n !== n - (on ? 1 : 0)) continue;
    if (on || (/^(the )?next /i.test(tail.join(" ")) && r.from === r.to)) return { ...r, n };
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "Dec 9", "9 Dec", "december 9th", "9 dic": the next such day from today on. */
export function readMonthDay(a: string, b: string, today: ISODate): ISODate | null {
  const month = (x: string) => {
    const k = x.toLowerCase().slice(0, 3);
    const i = MONTHS.indexOf(k);
    return i >= 0 ? i : MESES.indexOf(k);
  };
  const day = (x: string) => (/^\d{1,2}(?:st|nd|rd|th)?$/i.test(x) ? parseInt(x, 10) : NaN);
  let m = month(a);
  let d = day(b);
  if (m < 0 || Number.isNaN(d)) [m, d] = [month(b), day(a)];
  if (m < 0 || Number.isNaN(d) || d < 1 || d > 31) return null;
  const at = (y: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const y = Number(today.slice(0, 4));
  const iso = at(y) >= today ? at(y) : at(y + 1);
  return Number.isNaN(Date.parse(iso)) || new Date(iso + "T00:00:00Z").getUTCDate() !== d ? null : iso;
}

export function readDay(word: string, today: ISODate): ISODate | null {
  const w = word.toLowerCase();
  if (w === "today" || w === "hoy") return today;
  if (w === "tomorrow" || w === "mañana" || w === "manana") return addDays(today, 1);
  if (isDate(w)) return w;
  const wd = weekdayOf(w);
  if (wd === null) return null;
  return addDays(today, (wd - weekdayIndex(today) + 7) % 7);
}

/** "in the evening", "after class (from 14:00)" */
export const whenWords = (c: Pick<Capture, "when" | "whenAfter">) =>
  !c.when ? "" : c.whenAfter ? `after ${c.whenAfter} (from ${c.when.slice(0, 5)})` : c.when === "21:00-24:00" ? "at night" : c.when.includes("-") ? c.when : `in the ${c.when}`;

/** A short readable summary of what the line will create. */
export function describeCapture(c: Capture, parentName?: string): string {
  const bits = [`“${c.name}”`];
  if (c.hours !== undefined) bits.push(c.range ? `${fmt(c.range.min)} to ${fmt(c.range.max)}` : fmt(c.hours));
  if (c.rough) bits.push(c.rough.noLength ? "no length (planned an hour at a time until it's ticked)" : c.rough.workDays ? daysWords(c.rough.workDays) : `kept for ${c.rough.keep} days, then gone`);
  if (c.date && c.time) bits.push(`at ${c.time} on ${c.date}`);
  else if (c.later) bits.push(c.date ? `on ${c.date}, time later` : "time later");
  else if (c.date && c.by) bits.push(c.repeat || c.reminder ? `by ${c.by} on ${c.date}` : `due ${c.date} ${c.by}`);
  else if (c.date && c.repeat) bits.push(`from ${c.date}`);
  else if (c.date) bits.push(`due ${c.date}`);
  else if (c.due) bits.push(dueWords(c.due));
  if (c.from) bits.push(fromWords(c.from));
  if (c.repeat) bits.push(repeatText(c.reminder ? c.repeat : onItsDates(c.repeat)));
  if (c.until) bits.push(`until ${c.until}`);
  if (c.when) bits.push(whenWords(c));
  if (c.before) bits.push(`before ${c.before.name}`);
  if (c.after) bits.push(`after ${c.after.name}`);
  if (c.places?.length) bits.push(`at ${c.places.join(" or ")}`);
  if (c.reminder && !c.rough?.keep) bits.push("reminder (never planned)");
  if (c.meeting) bits.push("done once it's over");
  if (c.essential) bits.push("essential");
  if (c.projects && c.projects.length > 1) bits.push(`one task each in ${c.projects.join(", ")}`);
  else if (c.projects) bits.push(`in ${parentName ?? c.projects[0]}`);
  else if (parentName) bits.push(`in ${parentName}`);
  if (isInbox(c)) bits.push("→ inbox");
  return bits.join(" · ");
}

/** "due 2027-01-13, the day before Exam", "due 2027-01-12 14:00, at Lab's start" */
export const dueWords = (d: NonNullable<Capture["due"]>) => `due ${withTime(d.date, d.time)}, ${dueWhy(d)}`;
export const dueWhy = (d: NonNullable<Capture["due"]>) => `${d.words ?? (d.ref.days ? `the day before ${d.name}` : d.time ? `at ${d.name}'s start` : `the day of ${d.name}`)}${d.alsoTask ? " (the exam, not the task)" : ""}`;
/** "from 2027-01-11, after Lisbon" */
const fromWords = (f: NonNullable<Capture["from"]>) => `from ${f.date}, after ${f.name}`;

/** Without a length, a day or a link it isn't ready to plan: it goes to the inbox. */
export const isInbox = (c: Capture) => !c.reminder && !c.rough && c.hours === undefined && !c.date && !c.due && !c.from && !c.before && !c.after && !c.repeat && !c.later && !c.time;

const fmt = (h: number) => {
  const whole = Math.floor(h);
  const m = Math.round((h - whole) * 60);
  return whole === 0 ? `${m}m` : m ? `${whole}h${String(m).padStart(2, "0")}` : `${whole}h`;
};

export function findParent(work: Work[], ref: string | undefined): Work | undefined {
  if (!ref) return undefined;
  const k = norm(ref);
  return work.find((w) => norm(w.name) === k) ?? work.find((w) => norm(w.name).startsWith(k));
}

export interface CaptureContext {
  /** today's date and the current time (minutes), for "by 19:00" today */
  today?: ISODate;
  nowMinute?: number;
}

/**
 * Adds the captured task to a draft plan. Without a duration or a day it goes
 * to the inbox (not planned until triaged); with a time it is pinned there.
 * "By 19:00" is a deadline with that time, today unless a day is given; today it
 * re-plans from now, so it lands in the time that's left.
 */
export function applyCapture(d: PlanInput, c: Capture, newId: () => string, color: string, palette: string[] = [color], ctx: CaptureContext = {}): Work {
  // several #projects: the same task once in each; one that doesn't exist yet: made, the task in it
  if (c.projects && (c.projects.length > 1 || !findParent(d.work, c.projects[0]))) {
    const made = c.projects.map((p) => {
      const g = ensureProject(d, p, newId, palette);
      const w = applyCapture(d, { ...c, projects: undefined, parentRef: undefined }, newId, g.color, palette, ctx);
      w.parent = g.id;
      return w;
    });
    return made[0];
  }
  // a reminder: never planned; a length is its minutes, a day is when it's due (a repeat's first day: today if none)
  if (c.reminder) {
    const parent = findParent(d.work, c.parentRef);
    const minutes = c.hours ? Math.min(240, Math.round(c.hours * 60)) : 0;
    const start = c.date ?? (c.repeat ? ctx.today : undefined);
    const w: Work = {
      id: newId(),
      name: c.name,
      color: parent?.color ?? "#a3a3a3",
      demand: { kind: "fixed", hours: 0 },
      reminder: minutes ? { minutes } : {},
      ...(parent && { parent: parent.id }),
      ...(start && { start }),
      ...(c.repeat && { repeat: c.repeat }),
      ...(c.until && { deadline: c.until }),
      ...(c.after && { after: [c.after.id] }),
    };
    if (c.from && !c.date) setDay(w, "start", c.from.date, c.from.ref);
    if (c.rough?.keep && !c.repeat) keepFor(w, c.rough.keep, w.start ?? ctx.today ?? d.horizon.start);
    d.work.push(w);
    if (c.before) {
      const target = d.work.find((x) => x.id === c.before!.id);
      if (target) target.after = [...new Set([...(target.after ?? []), w.id])];
    }
    return w;
  }
  // a time picked without a day: today
  if (c.time && !c.date && !c.repeat && ctx.today) c = { ...c, date: ctx.today };
  const parent = findParent(d.work, c.parentRef);
  const w: Work = {
    id: newId(),
    name: c.name,
    color: parent?.color ?? color,
    demand: { kind: "fixed", hours: c.hours ?? 0.5, ...(c.range && c.hours !== undefined && c.range.min <= c.hours && c.hours <= c.range.max && c.range) },
    ...(parent && { parent: parent.id }),
    ...(c.essential && { essential: true }),
    ...(isInbox(c) && { status: "inbox" as const }),
    // a repeating task's date is its first day, not a deadline; a set time's day is in setTime
    ...(c.date && !c.time && !c.later && (c.repeat ? { start: c.date, ...(c.until && { deadline: c.until }) } : { deadline: c.date })),
    ...(!c.repeat && c.date && c.time && { setTime: { date: c.date, start: c.time } }),
    ...(!c.repeat && c.later && { setTime: c.date ? { date: c.date } : {} }),
    ...(c.places?.length && { places: c.places }),
    ...(c.after && { after: [c.after.id] }),
    ...(c.repeat && { repeat: onItsDates(c.repeat) }),
    ...(c.when && { when: c.when }),
    ...(c.meeting && { doneWhenOver: true }),
  };
  if (c.due && !c.date && !c.time && !c.later && !c.repeat) setDay(w, "deadline", c.due.date, c.due.ref, c.due.time);
  if (c.from && !c.time && !c.later && !(c.repeat && c.date)) setDay(w, "start", c.from.date, c.from.ref);
  if (c.by && w.deadline && !refOf(w, "deadline")) {
    w.deadlineTime = c.by;
    if (c.date === ctx.today) d.replanFrom = ctx.today;
  } else if (c.by && c.date && c.repeat) {
    // a repeating one has no deadline of its own here: that time of day
    const from = c.date === ctx.today && ctx.nowMinute !== undefined ? Math.ceil(ctx.nowMinute / 15) * 15 : 0;
    const start = `${String(Math.floor(from / 60)).padStart(2, "0")}:${String(from % 60).padStart(2, "0")}`;
    if (start < c.by) w.when = `${start}-${c.by}`;
    if (c.date === ctx.today) d.replanFrom = ctx.today;
  }
  if (c.rough?.noLength) setNoLength(w);
  if (c.rough?.workDays) setWorkDays(w, c.rough.workDays, workDaysHours(c.rough.workDays, w, compileCapacity(d)) ?? c.rough.workDays * 8);
  d.work.push(w);
  if (c.before) {
    const target = d.work.find((x) => x.id === c.before!.id);
    if (target) target.after = [...new Set([...(target.after ?? []), w.id])];
  }
  // something at a set time today: the rest of today is planned again around it
  if (w.setTime?.date && w.setTime.date === ctx.today) d.replanFrom = ctx.today;
  return w;
}
