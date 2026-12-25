import { addMonths, formatMonth, formatShort, monthStart, type ISODate } from "./dates";
import { fmtH, type Schedule } from "./schedule";
import type { PlannedBlock } from "./task-rows";

/**
 * Days planned by week (a two-level horizon, coarse.ts) as amounts, not dates: each far cell (a week, or four)
 * with its hours, a month's hours, a task's far blocks as "~3h in Mar 2027". The days inside a cell are only a
 * spread of its total (`roughDay`), so what a view says about them goes through here.
 */
export interface FarCell {
  from: ISODate;
  to: ISODate;
  /** indexes in `sched.days`, the last one included */
  first: number;
  last: number;
  hours: number;
}

type Days = Pick<Schedule, "days" | "stats">;

export function farCells(s: Days | null | undefined): FarCell[] {
  const cells = s?.stats.coarse?.farCells;
  if (!cells?.length) return [];
  const at = new Map(s!.days.map((d, i) => [d.date, i]));
  return cells.flatMap((c) => {
    const first = at.get(c.from);
    const last = at.get(c.to);
    if (first === undefined || last === undefined) return [];
    let hours = 0;
    for (let i = first; i <= last; i++) hours += s!.days[i].allocated;
    return [{ ...c, first, last, hours }];
  });
}

/** Hours per item (by bucket index) in a cell. */
export const cellItems = (s: Pick<Schedule, "alloc">, c: FarCell): number[] => s.alloc.map((row) => row.slice(c.first, c.last + 1).reduce((t, h) => t + h, 0));

/** The part of its cell's hours a day is drawn with: by its capacity, so no day looks busier than the others. */
export function cellShare(s: Days, c: FarCell, day: number): number {
  let all = 0;
  for (let i = c.first; i <= c.last; i++) all += s.days[i].capacity;
  return all > 0 ? s.days[day].capacity / all : 1 / (c.last - c.first + 1);
}

/** "Mar 1 – Mar 28". */
export const cellDates = (c: Pick<FarCell, "from" | "to">) => (c.from === c.to ? formatShort(c.from) : `${formatShort(c.from)} – ${formatShort(c.to)}`);

/** "~21h in Mar 1 – Mar 28". */
export const cellLabel = (c: FarCell) => `~${fmtH(c.hours)} in ${cellDates(c)}`;

/** Hours planned in a month planned by week from its first day on; null for a month with days of its own, or none. */
export function farMonthHours(s: Days | null | undefined, month: ISODate): number | null {
  const near = s?.stats.coarse?.nearEnd;
  const from = monthStart(month);
  if (!near || from <= near) return null;
  const next = addMonths(from, 1);
  const days = s!.days.filter((d) => d.date >= from && d.date < next);
  return days.length ? days.reduce((t, d) => t + d.allocated, 0) : null;
}

/** A task's blocks as a list says them: each near one, then a far month's together. */
export type PlaceItem = { block: PlannedBlock } | { month: ISODate; hours: number; date: ISODate };

const hoursOf = (b: PlannedBlock) => b.hours ?? ((b.end ?? 0) - (b.start ?? 0)) / 60;

export function placeItems(blocks: PlannedBlock[]): PlaceItem[] {
  const out: PlaceItem[] = [];
  const months = new Map<ISODate, Extract<PlaceItem, { month: ISODate }>>();
  for (const b of blocks) {
    if (!b.rough) {
      out.push({ block: b });
      continue;
    }
    const month = monthStart(b.date);
    const m = months.get(month);
    if (m) m.hours += hoursOf(b);
    else {
      const item = { month, hours: hoursOf(b), date: b.date };
      months.set(month, item);
      out.push(item);
    }
  }
  return out;
}

/** "~3h in Mar 2027". */
export const monthLabel = (m: { month: ISODate; hours: number }) => `~${fmtH(m.hours)} in ${formatMonth(m.month)}`;
