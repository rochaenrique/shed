import { addDays, formatShort, type ISODate } from "./dates";
import type { Demand, SolveInput, Work } from "./schema";

/**
 * Lazy repeats and generated work (two-level horizon, coarse.ts; planning/two-level.md item 1).
 *
 * With coarse's `lazy` on, compile makes repeat occurrences and work generated from events one by one
 * only up to `from` (the near window plus a lookahead). Later occurrences become one task per series
 * and far cell: their hours summed, its days the union of theirs. The far cells see the same demand
 * per cell and deadline, but the plan doesn't grow by a task (and its after-links) per occurrence.
 *
 * An occurrence with state of its own is always made, wherever it is: logged, pinned, done, skipped
 * (dismissed), on a freed slot, or waited on by other work. Their ids are kept as they are
 * (`plants@2027-05-01`, `irm@2027-05-03#s0`), so the log and pins find them.
 */
export interface Lazy {
  /** occurrences starting on or after this date are summed per cell (unless they have state) */
  from: ISODate;
  /** the far cells' first days, sorted (coarse.ts farCellStarts): an occurrence goes to the cell holding its deadline */
  cells: ISODate[];
  /** the plan's last day: the last cell's end (for names) */
  end?: ISODate;
  /** ids with state: always made one by one */
  keep: Set<string>;
  /** filled while generating: the summed tasks, by id */
  made: Map<string, Aggregate>;
}

export interface Aggregate {
  /** the task the plan sees: the series' settings, the summed hours, from the first start to the last deadline */
  work: Work;
  /** the occurrences' own windows (clipped to the plan): the task's days are these, not every day between */
  windows: [ISODate, ISODate][];
  /** one occurrence's tasks' demands (fixed): a repeat with parts has several */
  unit: Extract<Demand, { kind: "fixed" }>[];
  /** how many occurrences it holds */
  n: number;
  /** the occurrences' own ids (what each would be one by one, `plants@2027-03-05`), in the order of `windows` */
  ids: string[];
}

/** An aggregate's id: the series and its cell, `plants@~2027-05-03` or `irm@~2027-05-03#s0:Math`. */
export const aggregateId = (series: string, cell: ISODate, suffix = "") => `${series}@~${cell}${suffix}`;
export const isAggregate = (id: string) => id.includes("@~");

/** The ids that have state of their own in this solve (see Lazy.keep). */
export function stateIds(input: Pick<SolveInput, "actuals" | "locks" | "done" | "dismissed" | "lengths" | "slots" | "work">): Set<string> {
  const out = new Set<string>();
  for (const a of input.actuals) out.add(a.workId);
  for (const l of input.locks) out.add(l.workId);
  for (const id of input.done?.keys() ?? []) out.add(id);
  for (const id of input.dismissed ?? []) out.add(id);
  for (const l of input.lengths ?? []) out.add(l.workId);
  for (const s of input.slots ?? []) for (const k of [...(s.skip ?? []), ...(s.tasks ?? [])]) out.add(k.workId);
  for (const w of input.work) for (const a of w.after ?? []) out.add(a);
  return out;
}

/** An aggregate id's parts: `plants@~2027-03-01#s0:Math` → series `plants`, cell `2027-03-01`, suffix `#s0:Math`. */
export function parseAggregateId(id: string): { series: string; cell: ISODate; suffix: string } | null {
  const m = id.match(/^(.*)@~(\d{4}-\d{2}-\d{2})(.*)$/);
  return m ? { series: m[1], cell: m[2], suffix: m[3] } : null;
}

/**
 * How a summed task's cell reads in its name: "week of Mar 1", or "Mar 1 – Mar 28" for a longer cell
 * (the last one ends with the plan).
 */
export function cellLabel(lazy: Pick<Lazy, "cells" | "end">, cell: ISODate): string {
  const i = lazy.cells.indexOf(cell);
  const next = lazy.cells[i + 1];
  const end = next ? addDays(next, -1) : lazy.end;
  if (end && end === addDays(cell, 6)) return `week of ${formatShort(cell)}`;
  return end ? `${formatShort(cell)} – ${formatShort(end)}` : `from ${formatShort(cell)}`;
}

/** A summed task's name: "Plants · 4 times, week of Mar 1". */
export const aggregateName = (name: string, n: number, cell: string) => `${name} · ${n === 1 ? "once" : `${n} times`}, ${cell}`;

/** The cell an occurrence due on `deadline` belongs to. */
function cellOf(cells: ISODate[], deadline: ISODate): ISODate {
  let lo = 0;
  for (let hi = cells.length - 1; lo < hi; ) {
    const mid = (lo + hi + 1) >> 1;
    if (cells[mid] <= deadline) lo = mid;
    else hi = mid - 1;
  }
  return cells[lo];
}

/**
 * Adds one occurrence to its series' task in its cell. `series` names the series (`plants`,
 * `irm#s0:Math` split as series + suffix); `base` is the task the aggregate starts from (parent,
 * colour, `when`), `name(n, from, to)` its name.
 */
export function addToCell(
  lazy: Lazy,
  o: {
    series: string;
    suffix?: string;
    base: Omit<Work, "id" | "name" | "demand" | "start" | "deadline">;
    name: (n: number, cell: string) => string;
    /** the occurrence's own id, as it would be made one by one */
    id: string;
    start: ISODate;
    deadline: ISODate;
    unit: Extract<Demand, { kind: "fixed" }>[];
  },
): void {
  const cell = cellOf(lazy.cells, o.deadline);
  const id = aggregateId(o.series, cell, o.suffix);
  const a = lazy.made.get(id);
  if (!a) {
    lazy.made.set(id, {
      work: { ...o.base, id, name: o.name(1, cellLabel(lazy, cell)), start: o.start, deadline: o.deadline, demand: sumUnit(o.unit, 1) },
      windows: [[o.start, o.deadline]],
      unit: o.unit,
      n: 1,
      ids: [o.id],
    });
    return;
  }
  a.n++;
  a.windows.push([o.start, o.deadline]);
  a.ids.push(o.id);
  a.work.name = o.name(a.n, cellLabel(lazy, cell));
  a.work.demand = sumUnit(a.unit, a.n);
  if (o.start < a.work.start!) a.work.start = o.start;
  if (o.deadline > a.work.deadline!) a.work.deadline = o.deadline;
}

/** n occurrences' hours, with their ranges: one fixed demand. */
function sumUnit(unit: Extract<Demand, { kind: "fixed" }>[], n: number): Extract<Demand, { kind: "fixed" }> {
  const h = unit.reduce((s, d) => s + d.hours, 0) * n;
  const lo = unit.reduce((s, d) => s + Math.min(d.min ?? d.hours, d.hours), 0) * n;
  const hi = unit.reduce((s, d) => s + Math.max(d.max ?? d.hours, d.hours), 0) * n;
  return { kind: "fixed", hours: h, ...(lo < h && { min: lo }), ...(hi > h && { max: hi }) };
}
