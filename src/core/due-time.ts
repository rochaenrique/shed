/**
 * A deadline's time of day (DESIGN §3.8): `Work.deadlineTime` next to `deadline`. That day the task only uses
 * free time before it. Typed ("Fri 18:00"), or the start of the event (or the time of the marker) it follows.
 */
import type { ISODate } from "./dates";

const DAY = 24 * 60;
/** Minutes into the day a deadline ends at: its time, else the whole day. */
export const dueMinute = (time: string | undefined): number => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : DAY);

/** Sorts deadlines: by day, then by time, one with no time last on its day. */
export const dueKey = (date: ISODate, time?: string): string => `${date} ${time ?? "24:00"}`;

/** Has it passed? Its day has, or it's that day and its time has (`minute`: now, since midnight; unset: only days count). */
export const duePassed = (date: ISODate, time: string | undefined, today: ISODate, minute?: number): boolean =>
  date < today || (date === today && time !== undefined && minute !== undefined && dueMinute(time) <= minute);

/** "Jan 14 18:00" from the words of its day. */
export const withTime = (day: string, time?: string): string => (time ? `${day} ${time}` : day);

const CLOCK = String.raw`\d{1,2}:\d{2}(?:\s*[ap]m)?|\d{1,2}\s*[ap]m|noon`;
const AT_END = new RegExp(String.raw`^(?:(.+?)(?:\s*,\s*|\s+))?(?:at\s+)?(${CLOCK})$`, "i");

/** A clock time with its minutes or am / pm ("18:00", "6pm", "6:30 pm", "noon") as HH:MM; a bare "18" isn't one. */
export function readClock(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  if (t === "noon") return "12:00";
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]m)?$/);
  if (!m || (m[2] === undefined && !m[3])) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59 || (m[3] && (h < 1 || h > 12))) return null;
  if (m[3]) h = (h % 12) + (m[3] === "pm" ? 12 : 0);
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "Fri 18:00" → "Fri" and "18:00"; "6pm" alone has no day (`day` ""). Null when it doesn't end in a time; `time` null when that isn't one ("25:00"). */
export function splitTime(text: string): { day: string; time: string | null; raw: string } | null {
  const m = text.trim().match(AT_END);
  return m ? { day: (m[1] ?? "").trim(), time: readClock(m[2]), raw: m[2] } : null;
}
