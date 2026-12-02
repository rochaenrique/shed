import { addDays, weekdayIndex, type ISODate } from "./dates";
import { parseClockTime } from "./events-text";
import type { Lock, PlanInput, Work } from "./schema";
import { parseRepeat, repeatText, type Repeat } from "./repeat";
import { ensureProject } from "./projects";
import { parseDay, parseHours } from "./text-format";

/**
 * Quick capture (TODO R4.2): one line becomes a task.
 *
 *   Ir al super 1h15 Wed 20:00     → 1h15 pinned Wednesday at 20:00
 *   Ir al super 1h15 Wed           → 1h15 due Wednesday
 *   Call the bank 30m by 19:00     → today, done by 19:00 (re-plans from now)
 *   Outline 1h before Essay        → must be done before the task "Essay"
 *   Polish 45m after Essay         → only once "Essay" is done
 *   Llamar al banco                → the inbox (no time, no day)
 *   Report 3h fri ! #Work          → essential, inside "Work"
 *
 * "by / until / before HH:MM" sets a time it must be done by (today unless a
 * day is given). "before / after <task>" links it to an existing task by
 * name. Then words are read from the end: a time, a day (weekday, today,
 * tomorrow or a date), a duration; `!` (essential) and `#Project` can be
 * anywhere. The rest is the name. A weekday means the next one from `today`
 * (today included).
 */
export interface Capture {
  name: string;
  hours?: number;
  date?: ISODate;
  /** pinned at this time on `date` */
  time?: string;
  /** must be done by this time on `date` */
  by?: string;
  essential: boolean;
  /** `#word`, matched against work names (case and spaces ignored); with several, one task per project */
  parentRef?: string;
  /** every `#word`, in order (projects when there are several) */
  projects?: string[];
  /** an existing task this one must be done before / may only start after */
  before?: { id: string; name: string };
  after?: { id: string; name: string };
  /** "every 10 days": a repeating task (the date, if any, is its first day) */
  repeat?: Repeat;
  /** "at night", "in the morning": the time of day it goes in */
  when?: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/** The task named at the start of `text` (exact name first, then the longest name it starts with). */
function matchTask(work: Work[], text: string): Work | undefined {
  const k = norm(text);
  if (!k) return undefined;
  const leaves = work.filter((w) => !work.some((x) => x.parent === w.id) || w.demand.kind !== "fixed" || w.demand.hours > 0);
  return leaves.find((w) => norm(w.name) === k) ?? leaves.filter((w) => norm(w.name).startsWith(k)).sort((a, b) => a.name.length - b.name.length)[0];
}

export function parseCapture(line: string, today: ISODate, work: Work[] = []): Capture | null {
  const words = line.trim().split(/\s+/).filter(Boolean);
  let essential = false;
  const tags: string[] = [];
  const kept: string[] = [];
  for (const w of words) {
    if (w === "!") essential = true;
    else if (/^#\S+/.test(w)) tags.push(w.slice(1));
    else kept.push(w);
  }
  let text = kept.join(" ");

  // "every 10 days", "every 2 weeks", "cada 10 días": repeats
  let repeat: Repeat | undefined;
  const repM = text.match(/(?:^|\s)((?:every|cada)\s+(?:\d+\s*)?(?:days?|d|weeks?|w|semanas?|d[ií]as?))(?=\s|$)/i);
  if (repM) {
    const r = parseRepeat(repM[1]);
    if (typeof r !== "string") {
      repeat = r;
      text = (text.slice(0, repM.index) + text.slice(repM.index! + repM[0].length)).trim();
    }
  }
  // "at night", "in the morning", "por la tarde": the time of day
  let when: string | undefined;
  const whenM = text.match(/(?:^|\s)(at night|tonight|in the (?:morning|afternoon|evening)|por la (?:mañana|manana|tarde|noche)|de noche)(?=\s|$)/i);
  if (whenM) {
    const k = whenM[1].toLowerCase();
    when = /night|noche/.test(k) ? "21:00-24:00" : /morning|ma[ñn]ana/.test(k) ? "morning" : /afternoon|tarde/.test(k) ? "afternoon" : "evening";
    text = (text.slice(0, whenM.index) + text.slice(whenM.index! + whenM[0].length)).trim();
  }

  // "due Fri", "due 2026-12-12", "by tomorrow", "para el viernes": a due date
  let dueDate: ISODate | undefined;
  const dueM = text.match(/\s(?:due|by|para(?: el)?)\s+(\S+)(?=\s|$)/i);
  if (dueM && !/^\d{1,2}:\d{2}$/.test(dueM[1])) {
    const d = readDay(dueM[1], today);
    if (d) {
      dueDate = d;
      text = (text.slice(0, dueM.index) + text.slice(dueM.index! + dueM[0].length)).trim();
    }
  }
  // "by 19:00" (also until / before / hasta / antes de): a time it must be done by
  let by: string | undefined;
  const byM = text.match(/\s(?:by|until|before|hasta|antes de)\s+(\d{1,2}:\d{2})(?=\s|$)/i);
  if (byM) {
    by = parseClockTime(byM[1]) ?? undefined;
    if (by) text = (text.slice(0, byM.index) + text.slice(byM.index! + byM[0].length)).trim();
  }
  // "before Essay" / "after Essay": linked to an existing task by name
  let before: Capture["before"];
  let after: Capture["after"];
  const rel = text.match(/\s(before|after|antes de|después de|despues de)\s+(.+)$/i);
  if (rel) {
    const target = matchTask(work, rel[2]);
    if (target) {
      const link = { id: target.id, name: target.name };
      if (/^(before|antes de)$/i.test(rel[1])) before = link;
      else after = link;
      text = text.slice(0, rel.index).trim();
    }
  }

  const rest = text.split(/\s+/).filter(Boolean);
  let time: string | undefined;
  let date: ISODate | undefined;
  let hours: number | undefined;
  // read from the end, each kind at most once
  for (let guard = 0; guard < 3 && rest.length > 1; guard++) {
    const last = rest[rest.length - 1];
    const t = time === undefined && /^\d{1,2}:\d{2}$/.test(last) ? parseClockTime(last) : null;
    if (t) {
      time = t;
      rest.pop();
      continue;
    }
    const d = date === undefined ? readDay(last, today) : null;
    if (d) {
      date = d;
      rest.pop();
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
  const name = rest.join(" ").trim();
  if (!name) return null;
  if (dueDate && !date) date = dueDate;
  if (by && !date) date = today;
  const parentRef = tags[0];
  return {
    name,
    essential,
    ...(hours !== undefined && { hours }),
    ...(date && { date }),
    ...(time && { time }),
    ...(by && { by }),
    ...(parentRef && { parentRef }),
    ...(tags.length > 1 && { projects: tags }),
    ...(before && { before }),
    ...(after && { after }),
    ...(repeat && { repeat }),
    ...(when && { when }),
  };
}

function readDay(word: string, today: ISODate): ISODate | null {
  const w = word.toLowerCase();
  if (w === "today" || w === "hoy") return today;
  if (w === "tomorrow" || w === "mañana" || w === "manana") return addDays(today, 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(w) && !Number.isNaN(Date.parse(w))) return w;
  const wd = parseDay(w);
  if (wd === null) return null;
  return addDays(today, (wd - weekdayIndex(today) + 7) % 7);
}

/** A short readable summary of what the line will create. */
export function describeCapture(c: Capture, parentName?: string): string {
  const bits = [`“${c.name}”`];
  if (c.hours !== undefined) bits.push(fmt(c.hours));
  if (c.date && c.time) bits.push(`pinned ${c.date} at ${c.time}`);
  else if (c.date && c.by) bits.push(`by ${c.by} on ${c.date}`);
  else if (c.date && c.repeat) bits.push(`from ${c.date}`);
  else if (c.date) bits.push(`due ${c.date}`);
  if (c.repeat) bits.push(repeatText(c.repeat));
  if (c.when) bits.push(c.when === "21:00-24:00" ? "at night" : c.when.includes("-") ? c.when : `in the ${c.when}`);
  if (c.before) bits.push(`before ${c.before.name}`);
  if (c.after) bits.push(`after ${c.after.name}`);
  if (c.essential) bits.push("essential");
  if (c.projects) bits.push(`one task each in ${c.projects.join(", ")}`);
  else if (parentName) bits.push(`in ${parentName}`);
  if (isInbox(c)) bits.push("→ inbox");
  return bits.join(" · ");
}

/** Without a length, a day or a link it isn't ready to plan: it goes to the inbox. */
export const isInbox = (c: Capture) => c.hours === undefined && !c.date && !c.before && !c.after && !c.repeat;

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
 * "By 19:00" today makes it due today, placed before 19:00, and re-plans from
 * now so it lands in the time that's left.
 */
export function applyCapture(d: PlanInput, c: Capture, newId: () => string, color: string, palette: string[] = [color], ctx: CaptureContext = {}): Work {
  // several #projects: the same task once in each project
  if (c.projects && (c.projects.length > 1 || !findParent(d.work, c.projects[0]))) {
    const made = c.projects.map((p) => {
      const g = ensureProject(d, p, newId, palette);
      const w = applyCapture(d, { ...c, projects: undefined, parentRef: undefined }, newId, g.color, palette, ctx);
      w.parent = g.id;
      return w;
    });
    return made[0];
  }
  const parent = findParent(d.work, c.parentRef);
  const w: Work = {
    id: newId(),
    name: c.name,
    color: parent?.color ?? color,
    demand: { kind: "fixed", hours: c.hours ?? 0.5 },
    ...(parent && { parent: parent.id }),
    ...(c.essential && { essential: true }),
    ...(isInbox(c) && { status: "inbox" as const }),
    // a repeating task's date is its first day, not a deadline
    ...(c.date && (c.repeat ? { start: c.date } : { deadline: c.date })),
    ...(c.after && { after: [c.after.id] }),
    ...(c.repeat && { repeat: c.repeat }),
    ...(c.when && { when: c.when }),
  };
  if (c.by && c.date) {
    // placed before that time on the day (from now, if it's today)
    const from = c.date === ctx.today && ctx.nowMinute !== undefined ? Math.ceil(ctx.nowMinute / 15) * 15 : 0;
    const start = `${String(Math.floor(from / 60)).padStart(2, "0")}:${String(from % 60).padStart(2, "0")}`;
    if (start < c.by) w.when = `${start}-${c.by}`;
    if (c.date === ctx.today) d.replanFrom = ctx.today;
  }
  d.work.push(w);
  if (c.before) {
    const target = d.work.find((x) => x.id === c.before!.id);
    if (target) target.after = [...new Set([...(target.after ?? []), w.id])];
  }
  if (c.date && c.time && !c.repeat) {
    const lock: Lock = { workId: w.id, date: c.date, hours: c.hours ?? 0.5, start: c.time };
    d.locks.push(lock);
  }
  return w;
}
