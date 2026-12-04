/**
 * Editing a time range (minutes since midnight) by its start, end or
 * length, with one of them locked. Locking the length makes start and end
 * move it ("just move it around"); locking the start makes end and length
 * grow or shrink it from there; locking the end does the same from the end.
 * With nothing locked an edit keeps the length when the start changes, and
 * the start otherwise. Editing the locked one itself moves the range.
 */

export type RangePart = "start" | "end" | "duration";
export interface Range {
  start: number;
  end: number;
}

export const DAY = 24 * 60;
export const MIN_LENGTH = 5;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The range moved by `by` minutes, kept inside the day. */
export function shiftRange(r: Range, by: number): Range {
  const len = r.end - r.start;
  const start = clamp(r.start + by, 0, DAY - len);
  return { start, end: start + len };
}

export function editRange(r: Range, part: RangePart, value: number, lock: RangePart | null): Range {
  // which one stays: the locked one, unless that's the one being edited (then the length: a move)
  const keep: RangePart = lock && lock !== part ? lock : part === "duration" ? "start" : part === "start" ? "duration" : lock === "end" ? "duration" : "start";
  if (part === "start") {
    if (keep === "end") return { start: clamp(value, 0, r.end - MIN_LENGTH), end: r.end };
    return shiftRange(r, value - r.start);
  }
  if (part === "end") {
    if (keep === "start") return { start: r.start, end: clamp(value, r.start + MIN_LENGTH, DAY) };
    return shiftRange(r, value - r.end);
  }
  const d = clamp(value, MIN_LENGTH, DAY);
  if (keep === "end") return { start: Math.max(0, r.end - d), end: r.end };
  return { start: r.start, end: Math.min(DAY, r.start + d) };
}

/** "19:00-20:15" ↔ a range. */
export function readRange(s: string): Range | null {
  const m = s.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return end > start ? { start, end } : null;
}
export function writeRange(r: Range): string {
  const c = (x: number) => {
    const m = Math.round(x);
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  return `${c(r.start)}-${c(r.end)}`;
}
