/**
 * The time and date pickers' quick picks and typed values (components/planner/pickers.tsx): "now",
 * "in 1 hour", "tomorrow", "next week"…, and what a person types ("2pm", "14:30", "in 45m", "fri").
 */
import { addDays, isDate, type ISODate } from "./dates";
import { toClock } from "./events";
import { parseDuration } from "./duration";
import { evaluate, type Atom } from "./expression";
import { readDate } from "./palette";

export interface Quick<T> {
  label: string;
  value: T;
}

const DAY = 24 * 60;
const snap = (m: number, step: number) => Math.round(m / step) * step;

/** Quick times from `now` (minutes since midnight), on the step; those past midnight are left out. */
export function quickTimes(now: number, step = 5): Quick<string>[] {
  const at = (m: number) => toClock(Math.min(DAY - step, snap(m, step)));
  const rel: Quick<string>[] = [
    { label: "Now", value: at(now) },
    { label: "In 15 min", value: at(now + 15) },
    { label: "In 30 min", value: at(now + 30) },
    { label: "In 1 hour", value: at(now + 60) },
    { label: "In 2 hours", value: at(now + 120) },
  ].filter((q, i) => i === 0 || now + [0, 15, 30, 60, 120][i] < DAY);
  return [...rel, { label: "Morning", value: "09:00" }, { label: "Noon", value: "12:00" }, { label: "Afternoon", value: "15:00" }, { label: "Evening", value: "19:00" }];
}

/** Quick dates from `today`. `due`: for a deadline, where "Next week" is its Sunday (relative-date.ts). */
export function quickDates(today: ISODate, due = false): Quick<ISODate>[] {
  const wd = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = Monday
  const [y, m] = today.split("-").map(Number);
  const endOfMonth = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [
    { label: "Today", value: today },
    { label: "Tomorrow", value: addDays(today, 1) },
    { label: "This weekend", value: addDays(today, wd >= 5 ? 0 : 5 - wd) },
    { label: "Next week", value: addDays(today, (due ? 13 : 7) - wd) },
    { label: "In a week", value: addDays(today, 7) },
    { label: "In 2 weeks", value: addDays(today, 14) },
    { label: "End of month", value: endOfMonth },
  ];
}

/** Quick time ranges on a day (minutes); "now" ones only on today. */
export function quickRanges(isToday: boolean, now: number): Quick<{ start: number; end: number }>[] {
  const from = snap(now, 15);
  const rel = isToday && from < DAY - 30
    ? [
        { label: "Next hour", value: { start: from, end: Math.min(DAY, from + 60) } },
        { label: "Next 2 hours", value: { start: from, end: Math.min(DAY, from + 120) } },
        { label: "Rest of the day", value: { start: from, end: Math.max(from + 60, 22 * 60) } },
      ]
    : [];
  return [
    ...rel,
    { label: "Morning", value: { start: 9 * 60, end: 12 * 60 } },
    { label: "Afternoon", value: { start: 13 * 60, end: 17 * 60 } },
    { label: "Evening", value: { start: 18 * 60, end: 22 * 60 } },
    { label: "All day", value: { start: 8 * 60, end: 22 * 60 } },
  ].filter((q) => q.value.end <= DAY);
}

export const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30, "forty-five": 45, "forty five": 45, half: 0.5, "a half": 0.5 };
const PARTS_OF_DAY: Record<string, string> = { morning: "09:00", afternoon: "15:00", evening: "19:00" };

/**
 * A typed time, in any case: "14:30", "1430", "20 30" (no colon needed), "2pm", "2:30 pm", "9", "noon", "now",
 * "in 45m", "in 2h", "+1h", "in one hour", "in an hour", "in half an hour", "next 15 minutes", and the quick
 * picks by name ("In 15 min", "Morning"); with arithmetic on a time: "9:00 + 45m", "noon - 15m", "20 30 + 1h",
 * "now + 2h" (expression.ts). A bare length ("2h + 15m") is not a time of day here; "in 2h" is. Null if it isn't one.
 */
export function readTime(text: string, now: number): string | null {
  const plain = readClockAtom(text, now);
  if (plain !== null || !/[-+*/()]/.test(text)) return plain;
  const atom = (s: string): Atom<never> => {
    const c = readClockAtom(s, now);
    const bare = /^\d+$/.test(s.trim()) ? { plain: Number(s) } : {};
    if (c !== null) return { ok: true, v: { t: "clock", m: Number(c.slice(0, 2)) * 60 + Number(c.slice(3, 5)), ...bare } };
    if (bare.plain !== undefined) return { ok: true, v: { t: "num", n: bare.plain, bare: true } };
    // a length needs its unit here ("9:00 + 45m"); a bare number is a time ("9")
    const d = /[a-z]/i.test(s) ? parseDuration(s, "m", ["m", "h"]) : null;
    return d?.ok ? { ok: true, v: { t: "len", m: d.minutes } } : null;
  };
  const r = evaluate(text.toLowerCase(), { atom });
  if (!r.ok || r.v.t !== "clock") return null;
  const m = Math.round(r.v.m);
  return m >= 0 && m < DAY ? toClock(m) : null;
}

/** One time as typed, with no arithmetic. */
function readClockAtom(text: string, now: number): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  if (t === "now" || t === "right now") return toClock(now);
  if (t === "noon" || t === "midday") return "12:00";
  if (t === "midnight") return "00:00";
  if (PARTS_OF_DAY[t]) return PARTS_OF_DAY[t];
  if (t === "in half an hour" || t === "next half hour" || t === "next half an hour") return later(now, 30);
  const rel = t.match(/^(?:in|next|\+)\s*(\d+(?:\.\d+)?|[a-z]+(?:[ -][a-z]+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)$/);
  if (rel) {
    const n = /^\d/.test(rel[1]) ? Number(rel[1]) : NUMBER_WORDS[rel[1]];
    return n === undefined ? null : later(now, n * (rel[2].startsWith("h") ? 60 : 1));
  }
  if (t === "next hour") return later(now, 60);
  // "20 30" is "20:30": the minutes may follow after a colon, a space, or nothing (two digits; "8 5" is not a time)
  const c = t.match(/^(\d{1,2})(?:[: ]?(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!c) return null;
  let h = Number(c[1]);
  const min = Number(c[2] ?? 0);
  const ap = c[3];
  if (min > 59 || h > 23 || (ap && (h < 1 || h > 12))) return null;
  if (ap?.startsWith("p") && h < 12) h += 12;
  if (ap?.startsWith("a") && h === 12) h = 0;
  return toClock(h * 60 + min);
}

const later = (now: number, by: number) => (now + by < DAY ? toClock(Math.round(now + by)) : null);

/** A typed date: the palette's ("tomorrow", "fri", "dec 20", "2026-12-20", "next friday"), or a quick pick by its name. `due`: it's a deadline. */
export function readDateText(text: string, today: ISODate, due = false): ISODate | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const q = quickDates(today, due).find((x) => x.label.toLowerCase() === t);
  if (q) return q.value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return isDate(t) ? t : null;
  return readDate(t, today, due);
}

/** Minutes into a quarter hour that still count as its start: 10:03 plans from 10:00, not 10:15. */
export const NOW_GRACE = 5;

/** The quarter hour that planning from `minute` (since midnight) starts at. */
export const nextSlot = (minute: number) => Math.max(0, Math.ceil((minute - NOW_GRACE) / 15) * 15);
