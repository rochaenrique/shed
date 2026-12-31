/**
 * Relative dates, read in one place for everything that takes a typed date: the date fields and the palette
 * (palette.ts `readDate`), quick add (capture.ts) and the task and event searches (date-span.ts).
 *
 *   next friday         the Friday of next week (weeks start on Monday), even when this week's is still to come;
 *                       also "próximo viernes", "viernes que viene"
 *   next week           Monday to Sunday of next week; also "próxima semana", "semana que viene"
 *   in 3 days           that day; also "in a day", "in two days", "en 3 días", "dentro de 3 días"
 *   in 2 weeks          that many weeks from today, the same weekday; also "in a week", "en 2 semanas"
 *
 * Where one day is needed, "next week" is its Monday (a start, a day to go to, a set day) and, for a deadline, its
 * Sunday: "due next week" means any time that week, as "due next week" and "by next week" do in the search.
 */
import { addDays, weekStart, type ISODate } from "./dates";
import { NUMBER_WORDS } from "./quick-time";
import { fold } from "./task-query";
import { parseDay } from "./text-format";

export interface RelativeDate {
  from: ISODate;
  to: ISODate;
  /** how many words it takes */
  n: number;
}

const DIAS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
const ES_NUMBERS: Record<string, number> = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };

/** A weekday's name, English (short too) or Spanish, with or without its accent. */
export function weekdayOf(raw: string): number | null {
  const word = fold(raw);
  const es = DIAS.indexOf(word);
  return es >= 0 ? es : parseDay(word);
}

/** The relative date the words start with, or null. An article before it ("the next friday", "la semana que viene") counts. */
export function readRelative(words: string[], today: ISODate): RelativeDate | null {
  const w = words.slice(0, 5).map(fold);
  const skip = /^(the|el|la)$/.test(w[0] ?? "") ? 1 : 0;
  const [a, b, c] = w.slice(skip);
  if (!a || !b) return null;
  // "next X", "X que viene"
  const next = /^(next|proxim[oa])$/.test(a);
  const [what, n] = next ? [b, 2] : b === "que" && c === "viene" ? [a, 3] : [null, 0];
  if (what) {
    const monday = addDays(weekStart(today), 7);
    if (what === (a === "next" ? "week" : "semana")) return { from: monday, to: addDays(monday, 6), n: n + skip };
    const wd = weekdayOf(what);
    if (wd === null) return null;
    return { from: addDays(monday, wd), to: addDays(monday, wd), n: n + skip };
  }
  // "in 3 days", "dentro de 2 semanas"
  const at = a === "in" || a === "en" ? 1 : a === "dentro" && b === "de" ? 2 : 0;
  if (!at || skip) return null;
  const [count, unit] = [w[at], w[at + 1]];
  if (!count || !unit) return null;
  const k = /^\d{1,3}$/.test(count) ? Number(count) : (NUMBER_WORDS[count] ?? ES_NUMBERS[count]);
  const days = /^(days?|dias?)$/.test(unit) ? 1 : /^(weeks?|semanas?)$/.test(unit) ? 7 : 0;
  if (k === undefined || !Number.isInteger(k) || !days) return null;
  const day = addDays(today, k * days);
  return { from: day, to: day, n: at + 2 };
}

/** The one day it stands for: the last for a deadline, else the first. */
export const relativeDay = (r: RelativeDate, due = false): ISODate => (due ? r.to : r.from);
