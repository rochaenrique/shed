import { nextSlot } from "@/core/quick-time";
import type { AgendaRow } from "@/core/today";
import { uid } from "./ids";
import type { SlotRange } from "./time-range-panel";

/** A time range chosen from the rows of a day: blocks ticked, from now on, or an hour whose times are typed. */

type Span = { start: number; end: number };

/** Whether a row is (partly) in the range. */
export const inRange = (range: SlotRange | null, date: string, r: Span) => !!range && range.date === date && r.start < range.end && r.end > range.start;

/** Click a block to add it; click a selected block at either end to take it back out. */
export function pickedInto(s: SlotRange | null, date: string, r: Span): SlotRange | null {
  if (!s || s.date !== date) return { id: uid(), date, start: r.start, end: r.end };
  if (!(r.start < s.end && r.end > s.start)) return { ...s, start: Math.min(s.start, r.start), end: Math.max(s.end, r.end) };
  if (r.start <= s.start && r.end >= s.end) return null;
  if (r.start <= s.start) return { ...s, start: r.end };
  if (r.end >= s.end) return { ...s, end: r.start };
  return s;
}

/** A time range of your own, with no block ticked: an hour from the next quarter (9:00 on another day). */
export function hourRange(date: string, today: string, now: number): SlotRange {
  const a = Math.min(23 * 60, date === today ? nextSlot(now) : 9 * 60);
  return { id: uid(), date, start: a, end: Math.min(24 * 60, a + 60) };
}

/** From now until the next event (or two hours). */
export function rangeFromNow(rows: AgendaRow[], date: string, now: number): SlotRange {
  const a = nextSlot(now);
  const next = rows.find((r) => r.kind === "event" && r.start > a);
  return { id: uid(), date, start: a, end: Math.min(24 * 60, next ? next.start : a + 120) };
}

/** "from now" sits on the next event's row (or, with none ahead, the next row): from now until then */
export function fromNowIndex(rows: AgendaRow[], now: number): number {
  const a = nextSlot(now);
  const ev = rows.findIndex((r) => r.kind === "event" && r.start > a);
  return ev >= 0 ? ev : rows.findIndex((r) => r.start >= a);
}
