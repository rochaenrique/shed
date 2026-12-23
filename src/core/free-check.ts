import { addDays, weekdayIndex, weekStart, type ISODate } from "./dates";
import { dueKey } from "./due-time";
import { doneOn } from "./free-time";
import { viewLog, type LogEntry } from "./log";
import { boundText, num, Q, rowText, type ModelBound, type ModelRow, type Term } from "./model";
import { prepareModel, type ScheduleOptions } from "./schedule";
import type { PlanInput } from "./schema";
import type { LPSolver } from "./solver";

export interface TimeOffMiss {
  workId: string;
  hours: number;
  /** short: not all done by its deadline; goal: under a week's amount; less: under its planned amount, still over its minimum; review: under its review time; fixed: you fixed it on those days */
  kind: "short" | "goal" | "less" | "review" | "fixed";
}

export interface TimeOff {
  key: "today" | "tomorrow" | "weekend";
  dates: ISODate[];
  /** what wouldn't get its time; empty: it fits */
  misses: TimeOffMiss[];
}

/** The solver's answer about free time: the fewest hours to work so that everything still gets its time. */
export interface FreeCheck {
  /** today, with what is logged today */
  today: number;
  /** from today to each deadline asked for (by `dueKey`), today included */
  by: Record<string, number>;
  off: TimeOff[];
}

/** The parts of a schedule the check reads (all that is sent to the worker). */
export type CheckedPlan = { days: { date: ISODate }[]; buckets: { id: string }[]; alloc: number[][] };

/** Rows and variables that only keep the pace or the accepted plan: free time may change both. */
const PACE_ROW = /^(dv|pc|sb)_/;
const PACE_VAR = /^(u|v|pu|pv|su|sv)_/;
/** what the model leaves unpaid: s short, k shrunk, r review, o over what it needs */
const UNPAID = /^[skro]_/;
/** a quarter hour of a weekly goal, as one of ordinary work (model.ts WEIGHTS.shortfall) */
const GOAL = 1000;

/** Today, tomorrow and the next weekend (what is left of this one on a Saturday, the next one on a Sunday). */
export function timeOffDays(today: ISODate): Pick<TimeOff, "key" | "dates">[] {
  const wd = weekdayIndex(today);
  const sat = addDays(today, wd === 6 ? 6 : 5 - wd);
  return [
    { key: "today", dates: [today] },
    { key: "tomorrow", dates: [addDays(today, 1)] },
    { key: "weekend", dates: [sat, addDays(sat, 1)] },
  ];
}

/**
 * Asks the solver what can be taken off (DESIGN §8.7). It is the plan's own model, same rows, with another
 * objective: leave no more unpaid than it must, then work as few hours as possible by a day. For time off, those days
 * get nothing and what is left unpaid is what it would cost. Switches are fractions (as `relaxed`): on every example it gave the whole
 * model's number to a quarter hour, in a tenth of the time or less. A weekly goal the model only holds in total ("3h per week") is held
 * to what the plan gives it each week, up to its amount.
 */
export async function freeCheck(input: PlanInput, solver: LPSolver, log: LogEntry[], sched: CheckedPlan, today: ISODate, asks: { date: ISODate; time?: string }[], opts: ScheduleOptions = {}): Promise<FreeCheck | null> {
  const { plan, model, coarse } = prepareModel(input, log, opts);
  const { ir } = model;
  const first = plan.days.findIndex((d) => d.date >= today && !d.frozen);
  if (first < 0) return null;
  const far = (d: number) => coarse !== null && d > coarse.nearEnd;
  const at = new Map(sched.days.map((d, i) => [d.date, i]));
  const rowOf = new Map(sched.buckets.map((b, i) => [b.id, i]));

  const goalRows: ModelRow[] = [];
  const goals: Term[] = [];
  for (const b of plan.buckets) {
    const dm = b.bucket.demand;
    const row = sched.alloc[rowOf.get(b.bucket.id) ?? -1];
    if (dm.kind !== "rate" || dm.per !== "week" || b.weeks || !row) continue;
    const weeks = new Map<ISODate, number[]>();
    for (const d of b.days) {
      if (d < first || far(d)) continue;
      const k = weekStart(plan.days[d].date);
      weeks.set(k, [...(weeks.get(k) ?? []), d]);
    }
    for (const ds of weeks.values()) {
      const has = ds.reduce((s, d) => s + (row[at.get(plan.days[d].date) ?? -1] ?? 0), 0);
      const want = Math.floor(Math.min(dm.min ?? dm.hours, has) * Q + 1e-9);
      if (want < 1) continue;
      const v = `wg_${b.index}_${ds[0]}`;
      goals.push([GOAL, v]);
      goalRows.push({ name: `r${v}`, terms: [...ds.map((d): Term => [1, `x_${b.index}_${d}`]), [1, v]], op: ">=", rhs: want });
    }
  }

  const rows = [...ir.rows.filter((r) => !PACE_ROW.test(r.name)), ...goalRows].map((r) => ` ${rowText(r)}`);
  const kept = ir.bounds.filter((b) => !PACE_VAR.test(b.v));
  const unpaid: Term[] = [...ir.obj.filter(([, v]) => UNPAID.test(v)), ...goals];
  const solve = async (extra: Term[], bounds: ModelBound[] = kept) => {
    const obj = [...unpaid, ...extra].map(([c, v]) => ` ${c < 0 ? "-" : "+"} ${num(Math.abs(c))} ${v}`);
    const r = await solver.solve(
      ["Minimize", " obj:", ...(obj.length ? obj : [" 0 x_dummy"]), "Subject To", ...(rows.length ? rows : [" dummy: x_dummy >= 0"]), "Bounds", ...bounds.map((b) => ` ${boundText(b)}`), ...ir.bins.map((y) => ` 0 <= ${y} <= 1`), "End"].join("\n"),
      { timeLimitSec: 3 },
    );
    return r.status === "Optimal" ? r.values : null;
  };

  /** the hours worked from today to a deadline; far cells that end after it only with what is due by it */
  const fewest = async (date: ISODate, time?: string) => {
    const vs = new Set<string>();
    for (const b of plan.buckets)
      for (const d of b.days) {
        const on = plan.days[d].date;
        if (d < first || on > date) continue;
        const due = dueKey(b.deadline, b.dueAt && b.bucket.deadlineTime) <= dueKey(date, time);
        if (!far(d)) {
          // on the day itself, work due later can go after the time
          if (!time || on < date || due) vs.add(`x_${b.index}_${d}`);
          continue;
        }
        const cell = coarse!.cells[coarse!.cellOf[d]];
        const v = model.cellVars?.get(`${b.index}:${cell.index}`);
        if (v && (plan.days[cell.days.at(-1)!].date <= date || due)) vs.add(v);
      }
    const got = await solve([...vs].map((v): Term => [1, v]));
    return got && [...vs].reduce((s, v) => s + (got[v] ?? 0), 0) / Q;
  };

  const need = await fewest(today);
  if (need === null) return null;
  const by: Record<string, number> = {};
  for (const a of asks) {
    const n = await fewest(a.date, a.time);
    if (n !== null) by[dueKey(a.date, a.time)] = n;
  }

  // time off: against what is unpaid anyway
  const base = await solve([]);
  const off: TimeOff[] = [];
  const done = doneOn(viewLog(log).actuals, today);
  const KINDS: Record<string, TimeOffMiss["kind"]> = { s: "short", k: "less", r: "review", wg: "goal" };
  const weekly = new Set(plan.buckets.filter((b) => b.weeks).map((b) => b.index));
  for (const o of base ? timeOffDays(today) : []) {
    const days = new Set(plan.days.filter((d) => o.dates.includes(d.date) && !d.frozen && !far(d.index)).map((d) => d.index));
    if (!days.size) continue;
    const misses: TimeOffMiss[] = [];
    const bounds = kept.map((b) => {
      const m = b.v.match(/^x_(\d+)_(\d+)$/);
      if (!m || !days.has(Number(m[2]))) return b;
      const id = plan.buckets[Number(m[1])].bucket.id;
      const held = b.lo / Q - (plan.days[Number(m[2])].date === today ? (done.get(id) ?? 0) : 0);
      if (b.eq && held >= 0.25) misses.push({ workId: id, hours: held, kind: "fixed" });
      return b.eq ? b : { ...b, hi: b.lo };
    });
    const got = await solve([], bounds);
    if (!got) continue;
    const short = new Map<string, TimeOffMiss>();
    for (const [, v] of unpaid) {
      const m = v.match(/^(s|k|r|wg)_(\d+)/);
      const hours = m ? ((got[v] ?? 0) - (base![v] ?? 0)) / Q : 0;
      if (!m || hours < 0.05) continue;
      const kind = m[1] === "s" && weekly.has(Number(m[2])) ? "goal" : KINDS[m[1]];
      const key = `${kind}|${m[2]}`;
      const x = short.get(key) ?? { workId: plan.buckets[Number(m[2])].bucket.id, hours: 0, kind };
      x.hours += hours;
      short.set(key, x);
    }
    // up to the quarter hour: what is missing is never said as less
    off.push({ ...o, misses: [...[...short.values()].map((x) => ({ ...x, hours: Math.ceil(x.hours * 4 - 0.02) / 4 })), ...misses].sort((a, b) => b.hours - a.hours) });
  }
  return { today: need, by, off };
}
