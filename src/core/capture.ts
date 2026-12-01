import { addDays, weekdayIndex, type ISODate } from "./dates";
import { parseClockTime } from "./events-text";
import type { Lock, PlanInput, Work } from "./schema";
import { ensureProject } from "./projects";
import { parseDay, parseHours } from "./text-format";

/**
 * Quick capture (TODO R4.2): one line becomes a task.
 *
 *   Ir al super 1h15 Wed 20:00     → 1h15 pinned Wednesday at 20:00
 *   Ir al super 1h15 Wed           → 1h15 due Wednesday
 *   Llamar al banco                → the inbox (no time, no day)
 *   Report 3h fri ! #Work          → essential, inside "Work"
 *
 * Words are read from the end: a time, a day (weekday, today, tomorrow or a
 * date), a duration; `!` (essential) and `#Parent` can be anywhere. The rest
 * is the name. A weekday means the next one from `today` (today included).
 */
export interface Capture {
  name: string;
  hours?: number;
  date?: ISODate;
  time?: string;
  essential: boolean;
  /** `#word`, matched against work names (case and spaces ignored); with several, one task per project */
  parentRef?: string;
  /** every `#word`, in order (projects when there are several) */
  projects?: string[];
}

export function parseCapture(line: string, today: ISODate): Capture | null {
  const words = line.trim().split(/\s+/).filter(Boolean);
  let essential = false;
  const tags: string[] = [];
  const rest: string[] = [];
  for (const w of words) {
    if (w === "!") essential = true;
    else if (/^#\S+/.test(w)) tags.push(w.slice(1));
    else rest.push(w);
  }
  const parentRef = tags[0];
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
  return {
    name,
    essential,
    ...(hours !== undefined && { hours }),
    ...(date && { date }),
    ...(time && { time }),
    ...(parentRef && { parentRef }),
    ...(tags.length > 1 && { projects: tags }),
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
  else if (c.date) bits.push(`due ${c.date}`);
  if (c.essential) bits.push("essential");
  if (c.projects) bits.push(`one task each in ${c.projects.join(", ")}`);
  else if (parentName) bits.push(`in ${parentName}`);
  if (c.hours === undefined && !c.date) bits.push("→ inbox");
  return bits.join(" · ");
}

const fmt = (h: number) => {
  const whole = Math.floor(h);
  const m = Math.round((h - whole) * 60);
  return whole === 0 ? `${m}m` : m ? `${whole}h${String(m).padStart(2, "0")}` : `${whole}h`;
};

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

export function findParent(work: Work[], ref: string | undefined): Work | undefined {
  if (!ref) return undefined;
  const k = norm(ref);
  return work.find((w) => norm(w.name) === k) ?? work.find((w) => norm(w.name).startsWith(k));
}

/**
 * Adds the captured task to a draft plan. Without a duration or a day it goes
 * to the inbox (not planned until triaged); with a time it is pinned there.
 */
export function applyCapture(d: PlanInput, c: Capture, newId: () => string, color: string, palette: string[] = [color]): Work {
  // several #projects: the same task once in each project
  if (c.projects && c.projects.length > 1) {
    const made = c.projects.map((p) => {
      const g = ensureProject(d, p, newId, palette);
      const w = applyCapture(d, { ...c, projects: undefined, parentRef: undefined }, newId, g.color, palette);
      w.parent = g.id;
      return w;
    });
    return made[0];
  }
  const parent = findParent(d.work, c.parentRef);
  const inbox = c.hours === undefined && !c.date;
  const w: Work = {
    id: newId(),
    name: c.name,
    color: parent?.color ?? color,
    demand: { kind: "fixed", hours: c.hours ?? 0.5 },
    ...(parent && { parent: parent.id }),
    ...(c.essential && { essential: true }),
    ...(inbox && { status: "inbox" as const }),
    ...(c.date && { deadline: c.date }),
  };
  d.work.push(w);
  if (c.date && c.time) {
    const lock: Lock = { workId: w.id, date: c.date, hours: c.hours ?? 0.5, start: c.time };
    d.locks.push(lock);
  }
  return w;
}
