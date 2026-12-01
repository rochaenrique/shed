import type { ISODate } from "./dates";
import { toMinutes } from "./events";
import type { CalendarEvent } from "./schema";

/**
 * Paste a timetable (TODO D): a grid copied from a university page or a
 * spreadsheet (tab-separated; weekdays across, hours down), or lines like
 * "Martes 9-11 SO (IWM32)". Consecutive hours of the same subject in the
 * same room become one class; "(IWM32)" is the room. English and Spanish
 * weekday names.
 */
export interface TimetableClass {
  weekday: number;
  start: string;
  end: string;
  subject: string;
  room?: string;
}

const DAYS: Record<string, number> = {
  mon: 0, monday: 0, lun: 0, lunes: 0, l: 0,
  tue: 1, tues: 1, tuesday: 1, mar: 1, martes: 1, m: 1,
  wed: 2, wednesday: 2, mie: 2, mié: 2, miercoles: 2, miércoles: 2, x: 2,
  thu: 3, thur: 3, thurs: 3, thursday: 3, jue: 3, jueves: 3, j: 3,
  fri: 4, friday: 4, vie: 4, viernes: 4, v: 4,
  sat: 5, saturday: 5, sab: 5, sáb: 5, sabado: 5, sábado: 5, s: 5,
  sun: 6, sunday: 6, dom: 6, domingo: 6, d: 6,
};

export function weekdayOf(word: string): number | null {
  const k = word.trim().toLowerCase().replace(/[.:]$/, "");
  return k in DAYS ? DAYS[k] : null;
}

const clock = (s: string) => {
  const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m || Number(m[1]) > 24 || Number(m[2] ?? 0) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`;
};

function range(s: string): { start: string; end: string } | null {
  const m = s.trim().match(/^(\d{1,2}(?::\d{2})?)\s*[-–—a]\s*(\d{1,2}(?::\d{2})?)$/i);
  if (!m) return null;
  const [a, b] = [clock(m[1]), clock(m[2])];
  return a && b && b > a ? { start: a, end: b } : null;
}

/** "SO (IWM32)" → subject and room; empty cells → null */
function cell(s: string): { subject: string; room?: string } | null {
  const t = s.trim();
  if (!t || t === "-" || t === "—") return null;
  const m = t.match(/^(.*?)\s*[([]\s*([^)\]]+?)\s*[)\]]\s*$/);
  return m && m[1].trim() ? { subject: m[1].trim(), room: m[2].trim() } : { subject: t };
}

const split = (line: string) => (line.includes("\t") ? line.split("\t") : line.includes("|") ? line.split("|").filter((_, i, a) => !(i === 0 && a[0].trim() === "") && !(i === a.length - 1 && a[i].trim() === "")) : line.split(/\s{2,}/));

export function parseTimetable(text: string): { classes: TimetableClass[]; errors: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !/^\s*\|?\s*-{3,}/.test(l));
  const errors: string[] = [];
  const slots: TimetableClass[] = [];

  // a grid: a header line naming weekdays
  const headerIdx = lines.findIndex((l) => split(l).filter((c) => weekdayOf(c) !== null).length >= 2);
  if (headerIdx >= 0) {
    const header = split(lines[headerIdx]);
    const cols = header.map((c) => weekdayOf(c));
    for (const [i, line] of lines.slice(headerIdx + 1).entries()) {
      const cells = split(line);
      const r = range(cells[0] ?? "");
      if (!r) {
        errors.push(`Row ${i + 1}: "${(cells[0] ?? "").trim()}" isn't a time range like 9:00 - 10:00.`);
        continue;
      }
      cells.slice(1).forEach((c, k) => {
        const wd = cols[k + 1] ?? cols[k];
        const v = cell(c);
        if (v && wd !== null && wd !== undefined) slots.push({ weekday: wd, ...r, ...v });
      });
    }
  } else {
    // lines: "Martes 9-11 SO (IWM32)", "Tue, Fri 09:00-11:00 SO"
    lines.forEach((line, i) => {
      const m = line.trim().match(/^(.+?)\s+(\d{1,2}(?::\d{2})?\s*[-–]\s*\d{1,2}(?::\d{2})?)\s+(.+)$/);
      const r = m ? range(m[2]) : null;
      const days = m ? m[1].split(/\s*,\s*|\s+y\s+|\s*&\s*|\s+/).map(weekdayOf) : [];
      const v = m ? cell(m[3]) : null;
      if (!m || !r || !v || days.length === 0 || days.some((d) => d === null)) return void errors.push(`Line ${i + 1}: expected "Martes 9-11 SO (IWM32)".`);
      for (const d of days) slots.push({ weekday: d!, ...r, ...v });
    });
  }

  // consecutive hours of the same subject and room become one class
  slots.sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  const classes: TimetableClass[] = [];
  for (const s of slots) {
    const last = classes[classes.length - 1];
    if (last && last.weekday === s.weekday && last.subject === s.subject && last.room === s.room && toMinutes(last.end) >= toMinutes(s.start)) {
      if (s.end > last.end) last.end = s.end;
    } else classes.push({ ...s });
  }
  return { classes, errors };
}

/** One event per class (subject, weekday, time), in the subject's project, over the term. */
export function timetableEvents(classes: TimetableClass[], term: { from: ISODate; to: ISODate }, newId: () => string): CalendarEvent[] {
  return classes.map((c) => ({
    id: newId(),
    title: c.subject,
    category: "class",
    project: c.subject,
    start: c.start,
    end: c.end,
    weekdays: [c.weekday],
    from: term.from,
    to: term.to,
    ...(c.room && { place: c.room }),
  }));
}

