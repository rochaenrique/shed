/**
 * The time and date pickers' quick picks and typed values (components/planner/pickers.tsx): "now",
 * "in 1 hour", "tomorrow", "next week"…, and what a person types ("2pm", "14:30", "in 45m", "fri").
 */
import { addDays, type ISODate } from "./dates";
import { toClock } from "./events";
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

/** Quick dates from `today`. */
export function quickDates(today: ISODate): Quick<ISODate>[] {
  const wd = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = Monday
  const [y, m] = today.split("-").map(Number);
  const endOfMonth = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [
    { label: "Today", value: today },
    { label: "Tomorrow", value: addDays(today, 1) },
    { label: "This weekend", value: addDays(today, wd >= 5 ? 0 : 5 - wd) },
    { label: "Next week", value: addDays(today, 7 - wd) },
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

/** A typed time: "14:30", "1430", "2pm", "2:30 pm", "9", "noon", "now", "in 45m", "in 2h", "+1h". Null if it isn't one. */
export function readTime(text: string, now: number): string | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (t === "now") return toClock(now);
  if (t === "noon" || t === "midday") return "12:00";
  if (t === "midnight") return "00:00";
  const rel = t.match(/^(?:in\s+|\+)(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes?)$/);
  if (rel) {
    const m = now + Number(rel[1]) * (rel[2].startsWith("h") ? 60 : 1);
    return m < DAY ? toClock(Math.round(m)) : null;
  }
  const c = t.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!c) return null;
  let h = Number(c[1]);
  const min = Number(c[2] ?? 0);
  const ap = c[3];
  if (min > 59 || h > 23 || (ap && (h < 1 || h > 12))) return null;
  if (ap?.startsWith("p") && h < 12) h += 12;
  if (ap?.startsWith("a") && h === 12) h = 0;
  return toClock(h * 60 + min);
}

/** A typed date: the palette's ("tomorrow", "fri", "dec 20", "2026-12-20"), or a quick pick by its name. */
export function readDateText(text: string, today: ISODate): ISODate | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const q = quickDates(today).find((x) => x.label.toLowerCase() === t);
  if (q) return q.value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return readDate(t, today);
}
