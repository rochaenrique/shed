import { afterEndList, compile, fixedKey, gateDay, lastFixedDay, type AfterEnd, type CompiledBucket, type CompiledPlan, type BucketMode, upToQuantum } from "./compile";
import { daysBetweenInclusive, formatShort, todayISO, weekStart, type ISODate } from "./dates";
import { dueWords } from "./date-ref";
import { dueKey, withTime } from "./due-time";
import { resolveHorizon } from "./horizon";
import { layoutDay, outsideMinutes, quantizeDay, type Session } from "./layout";
import { moveOverruns } from "./overrun";
import { buildModel, Q, WEIGHTS } from "./model";
import { placesOn, toClock, toMinutes, whenRange, type Interval, type Occurrence } from "./events";
import { overcommitSummary, type OvercommitSummary } from "./overcommit";
import { UNSURE, viewLog, workedOn, type LogEntry } from "./log";
import { PlanInputSchema, type PlanInput, type SolveInput } from "./schema";
import { USABLE_STATUSES, type LPResult, type LPSolveOptions, type LPSolver } from "./solver";
import { profAdd, profOn, span } from "./prof";
import { elsewhere, onRoute } from "./places";
import { coarseLayout, roundCells, spreadCell, type CoarseLayout, type CoarseOptions } from "./coarse";
import { parseAggregateId } from "./lazy";
import { heuristic, objectiveValue } from "./heuristic";
import { fillListDays, listDay, mustToday, type ListHours, type ListItem } from "./list-layout";

/** Bump when the algorithm changes in a way that changes outputs. Recorded per history node. */
export const SOLVER_VERSION = "milp-v1";

export interface ScheduleDay {
  date: ISODate;
  weekday: number;
  concrete: number;
  expected: number;
  capacity: number;
  frozen: boolean;
  allocated: number;
  /** planned sessions at clock times */
  sessions: Session[];
  /** events on this day (after one-off changes and holidays) */
  events: Occurrence[];
  /** free clock windows, minutes since midnight */
  windows: Interval[];
  /**
   * A List day (day-kind.ts): what is planned, with no clock times. `sessions` then hold only what has one (tasks
   * you set at a time, blocks checked in at one), and `windows` is empty.
   */
  list?: ListItem[];
  listHours?: ListHours;
  /** the time zone this day's clock times are in, when not home (TODO 30) */
  tz?: string;
  /**
   * Today, when the plan says to ask before changing it: a layout that fits better than the kept one
   * (less outside free time), and how much less. Today offers it ("Re-plan today to fit this?").
   */
  refit?: { sessions: Session[]; saved: number };
}

export interface ScheduleBucket {
  id: string;
  name: string;
  /** the name with its project, "IRM · Prep Thu 3 Dec" (TODO 26) */
  label: string;
  color: string;
  mode: BucketMode;
  from: ISODate;
  /** planned finish: the deadline, or earlier with finishEarly */
  to: ISODate;
  /** the deadline as set */
  deadline: ISODate;
  /** its time of day, when the plan keeps to it (that day only the time before it is used) */
  deadlineTime?: string;
  /** planned hours (fixed mode), 0 for elastic */
  demand: number;
  /** what can't be cut (= demand without a range estimate) */
  minDemand: number;
  allocated: number;
  /** hours missing below minDemand: the plan doesn't fit */
  shortfall: number;
  /** must-do: cut only after all other work */
  essential: boolean;
  /** hours cut from the planned amount, staying at or above minDemand */
  shrunk: number;
  /** hours that could still be cut before it is short (range estimates only) */
  slack: number;
  /** day index of its first session, null if it gets no time */
  startDay: number | null;
  /** day index on which its demand is met (fixed mode), else null */
  doneDay: number | null;
  /** id of the prerequisite that finished last in this plan, the one it actually waited on */
  waitedOn: string | null;
  /** it waited for only this much of it (Work.afterPart), in by that day */
  waitedPart?: { hours: number; day: number };
  /** days a fixed block (pin) puts it on before something it waits for is done in this plan */
  pinnedEarly: { date: ISODate; before: string; part?: number }[];
  /** marked done in the log, on this date */
  doneOn: ISODate | null;
  /**
   * A summed far task (a two-level horizon, lazy.ts; its id is `series@~cell`): the occurrences it holds,
   * their own ids (each as it would be made one by one) and windows. Views list it as "N times, ~Xh" and
   * act on one occurrence through `summedOccurrence`.
   */
  summed?: { series: string; parent?: string; ids: string[]; windows: [ISODate, ISODate][]; group: boolean };
}

export interface FeasibilityIssue {
  severity: "error" | "warning" | "info";
  bucketId?: string;
  message: string;
  /** detail that the overcommit summary already covers: shown folded under it */
  folded?: boolean;
}

export interface ScheduleWeek {
  start: ISODate;
  capacity: number;
  /** hours per bucket index */
  hours: number[];
  /** cumulative fraction of demand done by the end of this week, per bucket (fixed only, else null) */
  progress: (number | null)[];
  /** hours of range-estimate work this week that could still be cut before anything is short */
  slack: number;
}

export interface Schedule {
  solverVersion: string;
  status: "ok" | "partial" | "failed";
  solverStatus: string;
  solveMs: number;
  days: ScheduleDay[];
  buckets: ScheduleBucket[];
  /** alloc[bucketIndex][dayIndex], hours, quantized to 15 min */
  alloc: number[][];
  weeks: ScheduleWeek[];
  issues: FeasibilityIssue[];
  /** when anything is short: totals, cuts by group and suggested fixes (TODO 16) */
  overcommit: OvercommitSummary | null;
  explanation: string[];
  stats: { freeCells: number; binaries: number; rows?: number; coarse?: {
      nearEnd: ISODate;
      cells: number;
      /** the far cells' first and last days (accept.ts stores them with an accepted plan) */
      farCells: { from: ISODate; to: ISODate }[];
      overflow: number;
      /** far occurrences summed per series and cell (lazy.ts) */
      aggregates?: number;
    };
  };
  /** tasks kept but not planned: due or starting after the plan ends (compile's afterEnd) */
  afterEnd?: AfterEnd[];
}

/**
 * Plans `rawInput`; `log` (check-ins, done marks, the accepted plan) says what
 * already happened. `now` is the current time, used when re-planning from today.
 */
/** Above this many "done by day" switches for "after" links, the plan says they make it slow. */
export const MANY_ORDER_SWITCHES = 800;

/** Below this share of the relaxed model's hours, a timed-out plan is poor and the relaxed one is shown. */
export const MIN_PLACED_SHARE = 0.8;

/**
 * Plans at least this many days long are solved by relax-and-fix: the model with fractions first,
 * then the real one with most session switches that came out 0 locked off (model.ts `locks`). On
 * short plans it can cost hours and time, so they're solved whole (planning/native README §5).
 */
export const RELAX_FIX_DAYS = 42;

/**
 * The first days relax-and-fix never locks. Measured on the January draft ended at Feb 28 and
 * Mar 31: with 5 or fewer it still left work out that the whole model places; 7 to 14 did not.
 */
export const RELAX_FIX_OPEN_DAYS = 10;

/**
 * How much more unpaid work the locked plan may leave than the fractional one, in objective units:
 * two quarter hours of priority-1 work. No plan in whole quarter hours and minimum sessions reaches
 * the fractional one: on the January draft the whole model itself is that far above it, so asking
 * for the fractional plan's own total always failed. Priced, not counted, so two quarter hours of
 * more important or essential work, or three of ordinary work, still reject it.
 */
export const RELAX_FIX_SLACK = 2 * WEIGHTS.shortfall;

/**
 * The model's plan. Long plans go through relax-and-fix, falling back to the whole model when the
 * locked one isn't optimal or leaves clearly more unpaid than the fractional one (a switch locked
 * off was needed).
 */
async function solveModel(model: ReturnType<typeof buildModel>, days: number, solver: LPSolver, o: LPSolveOptions): Promise<LPResult> {
  if (days < RELAX_FIX_DAYS || model.binaries === 0) return solver.solve(model.lp, o);
  const t0 = performance.now();
  const limit = o.timeLimitSec ?? 8;
  const rel = await span("solve.fractional", () => solver.solve(model.relaxed(), o)).catch(() => null);
  if (!rel || rel.status !== "Optimal") return solver.solve(model.lp, o);
  const off = model.locks(rel.values, RELAX_FIX_OPEN_DAYS);
  if (off.size === 0) return solver.solve(model.lp, o);
  const locked = await span("solve.locked", () => solver.solve(model.withOff(off), o)).catch(() => null);
  // (the 1 is for the solver's tolerances)
  if (locked && locked.status === "Optimal" && model.unpaidCost(locked.values) <= model.unpaidCost(rel.values) + RELAX_FIX_SLACK + 1) return locked;
  // the whole model in the time that's left (at least a second)
  const left = Math.max(1, limit - (performance.now() - t0) / 1000);
  return span("solve.fallback", () => solver.solve(model.lp, { ...o, timeLimitSec: left }));
}

/** What schedule() reads and builds before solving: the plan compiled, the model, the issues known so far. */
interface Prepared {
  input: SolveInput;
  plan: CompiledPlan;
  coarse: CoarseLayout | null;
  model: ReturnType<typeof buildModel>;
  issues: FeasibilityIssue[];
  /** when the solve started (after compile) */
  t0: number;
}

/** schedule()'s options */
export interface ScheduleOptions {
  now?: { date: string; minute: number };
  solve?: LPSolveOptions;
  /** a two-level horizon (prototype, coarse.ts): days far out planned per week or month. Off by default */
  coarse?: CoarseOptions;
}

/** compile and the model, exactly as schedule() builds them (tests and scripts read the model) */
export const prepareModel = (rawInput: PlanInput, log: LogEntry[] = [], opts: ScheduleOptions = {}) => prepare(rawInput, log, opts);

function prepare(rawInput: PlanInput, log: LogEntry[], opts: ScheduleOptions): Prepared {
  // a rolling end is computed from today (horizon.ts); a plan the app already resolved stays as it is
  const parsed = span("parse", () => resolveHorizon(PlanInputSchema.parse(rawInput), opts.now?.date ?? todayISO()));
  const input = span("solveInput", () => solveInput(parsed, log, opts.now));
  const today = opts.now?.date && opts.now.date > input.horizon.start ? opts.now.date : input.horizon.start;
  // coarse: repeats and generated work far out are summed per cell, not made one by one (lazy.ts)
  // and compile starts at today: the settled days before it are the log's, not the model's (compile.ts cutPast)
  const plan = span("compile", () => compile(input, opts.coarse ? { lazy: { coarse: opts.coarse, today }, fromToday: opts.coarse.fromToday !== false } : {}));
  const t0 = performance.now();
  const coarse: CoarseLayout | null = opts.coarse ? coarseLayout(plan, opts.coarse, today, plan.lazy?.nearEnd) : null;
  const model = span("buildModel", () => buildModel(plan, { coarse }));
  const issues: FeasibilityIssue[] = span("edfCheck", () => [...(plan.errors ?? []).map((m) => ({ severity: "error" as const, message: m })), ...plan.warnings.map((m) => ({ severity: "warning" as const, message: m })), ...edfCheck(plan)]);
  if (plan.days.length === 0) issues.push({ severity: "error", message: "The plan ends before it starts: pick an end date on or after the start date." });
  return { input, plan, coarse, model, issues, t0 };
}

/** The plan's values solved the way the app always has: relax-and-fix or the whole model, and the approximate plan when a timeout's is poor. */
async function solveValues(p: Prepared, solver: LPSolver, opts: ScheduleOptions): Promise<Solved> {
  const { plan, coarse, model, t0 } = p;
  let values: Record<string, number> = {};
  let solverStatus = "Not run";
  let status: Schedule["status"] = "ok";
  let approximate: { had: number; has: number } | null = null;
  try {
    const ts = performance.now();
    // relax-and-fix goes by the days planned day by day (coarse: the near window)
    const detailDays = coarse ? (opts.coarse?.relaxFix === false ? 0 : coarse.nearEnd + 1) : plan.days.length;
    const res = await solveModel(model, detailDays, solver, { mipAbsGap: model.absGap, ...opts.solve });
    if (profOn()) profAdd("solve", performance.now() - ts);
    solverStatus = res.status;
    if (!USABLE_STATUSES.has(res.status)) status = "failed";
    else if (res.status !== "Optimal") status = "partial";
    values = res.values;
    // out of time: the plan it had may be poor, even empty (TODO "Before more days" A1). The relaxed
    // model gives every task its time quickly; if the real plan places much less, show the relaxed one
    if (status === "partial") {
      const placed = (v: Record<string, number>) => Object.entries(v).reduce((s, [k, x]) => (k.startsWith("x_") ? s + x : s), 0);
      const tr = performance.now();
      const rel = await span("relaxed", () => solver.solve(model.relaxed(), { ...opts.solve, timeLimitSec: Math.min(3, opts.solve?.timeLimitSec ?? 3) })).catch(() => null);
      if (profOn()) profAdd("solve.relaxed", performance.now() - tr);
      if (rel && USABLE_STATUSES.has(rel.status) && placed(values) < MIN_PLACED_SHARE * placed(rel.values)) {
        approximate = { had: placed(values) / Q, has: placed(rel.values) / Q };
        values = rel.values;
      }
    }
  } catch (e) {
    solverStatus = `Error: ${(e as Error).message}`;
    status = "failed";
  }
  const solveMs = performance.now() - t0;
  return { values, status, solverStatus, approximate, solveMs };
}

/** How a plan's values came about, for the Schedule built from them. */
interface Solved {
  values: Record<string, number>;
  status: Schedule["status"];
  solverStatus: string;
  approximate: { had: number; has: number } | null;
  solveMs: number;
}

/** The Schedule for these values: quantized, laid out on the days, with its issues and explanation. */
function finish(p: Prepared, log: LogEntry[], opts: ScheduleOptions, solved: Solved): Schedule {
  const { input, plan, coarse, model } = p;
  const issues = [...p.issues];
  const { values, status, solverStatus, approximate, solveMs } = solved;
  const tPost = performance.now();

  // raw → quantized allocation, per day
  const nB = plan.buckets.length;
  const raw = plan.buckets.map((b) => plan.days.map((d) => Math.max(0, (values[`x_${b.index}_${d.index}`] ?? 0) / Q)));
  const alloc = plan.buckets.map(() => plan.days.map(() => 0));
  // far cells (coarse.ts): each task's hours per cell to quarter hours along its cells, then spread onto the days
  let overflow = 0;
  if (coarse && model.cellVars) {
    const perCell = coarse.cells.map(() => new Map<number, number>());
    for (const b of plan.buckets) {
      const ks = coarse.cells.filter((c) => model.cellVars!.has(`${b.index}:${c.index}`)).map((c) => c.index);
      const q = roundCells(ks.map((k) => Math.max(0, (values[model.cellVars!.get(`${b.index}:${k}`)!] ?? 0) / Q)));
      ks.forEach((k, i) => perCell[k].set(b.index, q[i]));
    }
    for (const c of coarse.cells) {
      // parts that belong on some days (model.ts cellParts: review days, a summed task's occurrences), to quarter hours
      const parts: { b: number; days: number[]; hours: number }[] = [];
      for (const b of perCell[c.index].keys())
        for (const q of model.cellParts?.get(`${b}:${c.index}`) ?? []) parts.push({ b, days: q.days, hours: Math.floor(Math.max(0, values[q.v] ?? 0) + 1e-6) / Q });
      const s = spreadCell(plan, c, perCell[c.index], model.upper, parts);
      overflow += s.overflow;
      for (const [b, row] of s.alloc) row.forEach((h, i) => (alloc[b][c.days[i]] = h));
    }
  }
  for (const day of plan.days) {
    if (coarse && day.index > coarse.nearEnd) continue;
    // (fixed hours are as logged or set, not as the model rounds them: the rest is quantized inside what they leave)
    const isFixed = plan.buckets.map((b) => plan.fixed.has(fixedKey(b.index, day.index)));
    const col = raw.map((r, b) => (isFixed[b] ? 0 : r[day.index]));
    const fixedSum = plan.buckets.reduce((s, b) => s + (plan.fixed.get(fixedKey(b.index, day.index)) ?? 0), 0);
    // today: what was logged stays as it is, and what the model gives beyond it is in quarter hours
    const floor = plan.buckets.map((b) => (isFixed[b.index] ? 0 : (plan.floor.get(fixedKey(b.index, day.index)) ?? 0)));
    const had = floor.reduce((s, h) => s + h, 0);
    const q = had > 0 ? quantizeDay(col.map((h, b) => Math.max(0, h - upToQuantum(floor[b]))), day.capacity - had - fixedSum).map((h, b) => h + floor[b]) : quantizeDay(col, day.capacity - fixedSum);
    for (let b = 0; b < nB; b++) {
      const fx = plan.fixed.get(fixedKey(b, day.index));
      alloc[b][day.index] = fx ?? q[b];
    }
  }

  fillListDays(plan, alloc, { skip: 0, last: coarse ? coarse.nearEnd : plan.days.length - 1, upper: (b, d) => model.upper[b.index][d] });

  // compiled from today: the settled days come back in front, with what the log says happened there
  const past = plan.past;
  const outDays = past ? [...past.days, ...plan.days.map((d) => ({ ...d, index: d.index + past.days.length }))] : plan.days;
  if (past) alloc.forEach((row, b) => row.unshift(...past.days.map((d) => past.fixed.get(fixedKey(b, d.index)) ?? 0)));

  const deadlineRank = rankBy(plan.buckets.map((b) => dueKey(b.to, b.dueAt && b.bucket.deadlineTime)));
  if (profOn()) profAdd("post.quantize", performance.now() - tPost);
  const firstOpen = plan.days.find((d) => !d.frozen && d.date >= (opts.now?.date ?? d.date));
  const must = firstOpen?.list ? mustToday(plan, firstOpen.index) : new Set<number>();
  const layOut = (d: (typeof outDays)[number]): Pick<ScheduleDay, "sessions" | "refit" | "list" | "listHours"> => {
    if (d.list) return listDay(plan, d, d.index, alloc, d.date === firstOpen?.date ? must : new Set());
    const loose = laid(plan.input, d.date, plan.buckets.map((b) => ({ index: b.index, id: b.bucket.id, hours: alloc[b.index][d.index] })));
    return dayLayout(d, plan.input, opts.now, (accepted) => layoutDay(
      // only tasks with time that day: layoutDay places nothing for the others, and on a long plan
      // most of them are (1,000 tasks on 760 days at Dec 2027, planning/two-level.md)
      plan.buckets.flatMap((b) => {
        // time ticked early counts for the day but holds no place in it
        const hours = loose?.get(b.index) ?? alloc[b.index][d.index];
        return hours > 1e-9 ? [{ b, hours }] : [];
      }).map(({ b, hours }) => ({
        bucketIndex: b.index,
        hours,
        minSession: b.minSession,
        mixing: b.mixing,
        deadlineRank: deadlineRank[b.index],
        // part of others: after them on the day that part is reached, free of them later
        preds: b.gates.length ? [...b.preds, ...b.gates.flatMap((g) => (gateDay(plan.gates[g], (p, x) => alloc[p][x], d.index) === null ? plan.gates[g].preds : []))] : b.preds,
        sitting: b.bucket.sitting,
        when: whenRange(b.bucket.when),
        ...(b.bucket.notBefore?.date === d.date && { notBefore: b.bucket.notBefore.minute }),
        ...(b.dueAt && d.date === b.to && !d.frozen && { before: b.dueAt.minute, ...(plan.fixed.has(fixedKey(b.index, b.dueAt.day)) && { late: true }) }),
        pins: dayPins(plan.input, b.bucket.id, d.date, hours),
        avoid: [
          ...(input.slots ?? []).filter((s) => s.kind !== "clear" && s.date === d.date && s.skip?.some((k) => k.workId === b.bucket.id)).map((s) => [toMinutes(s.start), toMinutes(s.end)] as [number, number]),
          // skipped there: something else goes in that time
          ...(plan.input.skips?.get(`${b.bucket.id}|${d.date}`) ?? []),
          // a task at a place isn't worked on while you're somewhere else (homework at home: not between classes)
          ...elsewhere(placesOn(plan.input, d.date), d.events, b.bucket.places, b.bucket.commutes),
          // a commute's work time is only for the tasks allowed on it
          ...(d.commutePools ?? []).filter((p) => !onRoute(b.bucket.commutes, p.from, p.to)).map((p) => p.span),
        ],
        commute: (d.commutePools ?? []).filter((p) => onRoute(b.bucket.commutes, p.from, p.to)).map((p) => p.span),
      })),
      d.windows,
      { soft: d.soft, busy: d.busy, accepted },
    ));
  };
  // the compiled plan's day indices start at today; the output's at the plan's start
  const skip = past?.days.length ?? 0;
  const laidOut = span("post.layout", () => outDays.map(layOut));
  // a piece no gap of its day holds goes to another day, not after the day's hours (overrun.ts)
  span("post.overrun", () => {
    const t = input.modifiers.today;
    const now = opts.now;
    moveOverruns(plan, alloc, laidOut, {
      skip,
      last: coarse ? coarse.nearEnd : plan.days.length - 1,
      lay: (d) => layOut(outDays[d + skip]),
      // today only when it may change on its own (dayLayout)
      free: (d) => {
        const day = plan.days[d];
        if (!now || day.date !== now.date || !t || t.changes === "better" || t.changes === "always") return true;
        return t.beforeStart && !!day.windows.length && now.minute < Math.min(...day.windows.map((w) => w[0]));
      },
      upper: (b, d) => model.upper[b.index][d],
    });
  });
  const days: ScheduleDay[] = outDays.map((d) => ({
    date: d.date,
    weekday: d.weekday,
    concrete: d.concrete,
    expected: d.expected,
    capacity: d.capacity,
    frozen: d.frozen,
    allocated: alloc.reduce((s, row) => s + row[d.index], 0),
    ...laidOut[d.index],
    events: d.events,
    windows: d.list ? [] : d.windows,
    ...(d.tz && { tz: d.tz }),
  }));
  const tRest = performance.now();

  const buckets: ScheduleBucket[] = plan.buckets.map((b) => {
    const allocated = alloc[b.index].reduce((s, h) => s + h, 0);
    return {
      id: b.bucket.id,
      name: b.bucket.name,
      label: b.label,
      color: b.bucket.color,
      mode: b.mode,
      from: b.from,
      to: b.to,
      deadline: b.deadline,
      ...(b.dueAt && { deadlineTime: b.bucket.deadlineTime }),
      demand: b.demand,
      minDemand: b.minDemand,
      essential: !!b.bucket.essential,
      allocated,
      // weekly totals: a week's surplus doesn't cover another week's gap
      shortfall: b.weeks
        ? b.weeks.reduce((sum, wk) => sum + Math.max(0, wk.min - (wk.past ?? 0) - wk.days.reduce((h, d) => h + alloc[b.index][d + skip], 0)), 0)
        : b.mode === "fixed"
          ? Math.max(0, b.minDemand - allocated)
          : 0,
      shrunk: b.mode === "fixed" && allocated >= b.minDemand - 0.01 ? Math.max(0, b.demand - allocated) : 0,
      slack: b.mode === "fixed" && b.demand > b.minDemand ? Math.max(0, allocated - b.minDemand) : 0,
      startDay: firstIndex(alloc[b.index], (h) => h > 0),
      // a shrunk range estimate is done once it has what it got; so is one a few minutes short, which others make up for (whole-quarters.ts)
      doneDay: b.mode === "fixed" ? doneIndex(alloc[b.index], allocated > b.minDemand - 0.25 + 1e-6 ? Math.min(b.demand, allocated) : b.demand) : null,
      waitedOn: null,
      pinnedEarly: [],
      doneOn: input.done?.get(b.bucket.id) ?? null,
      ...summedOf(plan, b.bucket.id),
    };
  });
  // what others wait for is done only once its fixed hours have happened (compile.ts compileDeps),
  // even where they are more than it needs
  for (const i of new Set(plan.deps.map((e) => e.pred))) {
    if (buckets[i].doneDay !== null && buckets[i].doneOn === null) buckets[i].doneDay = Math.max(buckets[i].doneDay!, lastFixedDay(plan.fixed, plan.buckets[i]) + skip);
  }
  const partDay = plan.gates.map((g) => gateDay(g, (p, d) => alloc[p][d], outDays.length));
  for (const b of plan.buckets) {
    // the prerequisite finished last in this plan is the one it actually waited on
    const p = b.preds.reduce<number | null>((best, x) => (best === null || (buckets[x].doneDay ?? Infinity) > (buckets[best].doneDay ?? Infinity) ? x : best), null);
    buckets[b.index].waitedOn = p === null ? null : buckets[p].id;
    for (const gi of b.gates) {
      const day = partDay[gi];
      const last = buckets[b.index].waitedPart?.day ?? (p === null ? -1 : (buckets[p].doneDay ?? Infinity));
      if (day === null || day <= last) continue;
      // of several, the one worked on that day: its hours opened it
      const g = plan.gates[gi];
      buckets[b.index].waitedOn = buckets[g.preds.find((x) => alloc[x][day] > 1e-9) ?? g.preds[0]].id;
      buckets[b.index].waitedPart = { hours: g.need, day };
    }
    // a pin wins over waiting: say where one puts it before its prerequisite is done
    if (!b.preds.length && !b.gates.length) continue;
    for (const l of plan.input.locks) {
      if (l.workId !== b.bucket.id || l.hours <= 0) continue;
      const d = outDays.findIndex((x) => x.date === l.date);
      if (d < 0 || outDays[d].frozen || buckets[b.index].pinnedEarly.some((x) => x.date === l.date)) continue;
      // the same day is fine when the day's layout can put it after (a pin with no set time)
      const late = b.preds.find((x) => buckets[x].doneOn === null && (buckets[x].doneDay === null || buckets[x].doneDay! > d || (buckets[x].doneDay === d && !!l.start)));
      const part = b.gates.find((g) => partDay[g] === null || partDay[g]! > d || (partDay[g] === d && !!l.start));
      if (late !== undefined) buckets[b.index].pinnedEarly.push({ date: l.date, before: buckets[late].id });
      else if (part !== undefined) buckets[b.index].pinnedEarly.push({ date: l.date, before: buckets[plan.gates[part].preds[0]].id, part: plan.gates[part].need });
    }
  }

  // logged time on tasks that no longer exist (deleted, or ids that changed) is easy to lose: say so (TODO 29)
  {
    const known = new Set(plan.input.work.map((w) => w.id));
    const lost = new Map<string, number>();
    for (const e of log) if ((e.kind === "checkin" || e.kind === "done") && !known.has(e.workId) && e.workId !== UNSURE) lost.set(e.workId, (lost.get(e.workId) ?? 0) + 1);
    if (lost.size)
      issues.push({
        severity: "warning",
        message: `${[...lost.values()].reduce((a, n) => a + n, 0)} log entries point at tasks that aren't in the plan any more (${[...lost.keys()].slice(0, 4).join(", ")}${lost.size > 4 ? ", …" : ""}). Their time isn't counted.`,
      });
  }
  // work that got nothing at all is easy to miss in a list of shortfalls: say it first
  const none = buckets.filter((b) => b.mode === "fixed" && b.minDemand > 0 && b.allocated < 0.01);
  if (none.length > 0)
    issues.push({
      severity: none.some((b) => b.essential) ? "error" : "warning",
      message: `${none.length === 1 ? "1 item gets" : `${none.length} items get`} no time at all: ${none
        .slice(0, 6)
        .map((b) => b.label + (b.essential ? " (essential)" : ""))
        .join(", ")}${none.length > 6 ? `, and ${none.length - 6} more` : ""}.`,
    });
  for (const b of buckets)
    if (b.shortfall >= 0.25)
      issues.push({
        severity: "error",
        bucketId: b.id,
        folded: true,
        message: `${b.essential ? "Essential: " : ""}${b.label} is ${fmtH(b.shortfall)} short of its ${b.minDemand < b.demand ? `minimum ${fmtH(b.minDemand)}` : fmtH(b.demand)} by ${withTime(formatShort(b.to), b.deadlineTime)}.`,
      });
  // not short, not a problem: past the plan's end, so not planned (yet)
  if (plan.afterEnd.length)
    issues.push({
      severity: "info",
      message: `${plan.afterEnd.length === 1 ? "1 task isn't" : `${plan.afterEnd.length} tasks aren't`} planned: ${afterEndList(plan.afterEnd)}, after the plan ends ${formatShort(plan.input.horizon.end)}. Extend the plan to plan ${plan.afterEnd.length === 1 ? "it" : "them"}.`,
    });
  if (status === "failed") issues.unshift({ severity: "error", message: `The solver could not produce a schedule (${solverStatus}).` });
  // what's left of the "done by day" switches after model.ts drops the ones that only repeat another (a first task's
  // pinned or logged hours; the days after its last): work that waits on work with a long, open window. The real plan has
  // ~30, the January draft ~60; the exam parts linked one by one, with no dates, ran to over a thousand
  if (model.orderBinaries > MANY_ORDER_SWITCHES)
    issues.push({
      severity: "info",
      message: `Many tasks wait for others over many days, which makes planning slow. If you know when each part is done, give the first one a deadline and the next one a start date.`,
    });
  if (approximate)
    issues.push({
      severity: "warning",
      message: `The solver ran out of time with a poor plan (${fmtH(approximate.had)} placed of ${fmtH(approximate.has)}), so this is an approximate one: some sessions may be shorter than their minimum and "after" order may be loose. Re-plan to try again; many "after" links or a long plan make it slower.`,
    });
  else if (status === "partial") issues.push({ severity: "info", message: `Solver stopped early (${solverStatus}); the plan is good but may not be optimal.` });

  if (profOn()) profAdd("post.buckets+issues", performance.now() - tRest);
  const weeks = span("post.weeks", () => aggregateWeeks(days, alloc, buckets));
  const sched: Schedule = {
    solverVersion: SOLVER_VERSION,
    status,
    solverStatus,
    solveMs,
    days,
    buckets,
    alloc,
    weeks,
    issues,
    overcommit: null,
    explanation: [],
    stats: {
      freeCells: model.freeCells,
      binaries: model.binaries,
      rows: model.rows,
      ...(coarse && {
        coarse: {
          nearEnd: plan.days[coarse.nearEnd].date,
          cells: coarse.cells.length,
          farCells: coarse.cells.map((c) => ({ from: plan.days[c.days[0]].date, to: plan.days[c.days.at(-1)!].date })),
          overflow,
          ...(plan.lazy && { aggregates: plan.lazy.aggregates.size }),
        },
      }),
    },
    ...(plan.afterEnd.length && { afterEnd: plan.afterEnd }),
  };
  sched.overcommit = span("post.overcommit", () => overcommitSummary(plan, sched));
  // the summary carries the totals; per-deadline gaps fold under it
  if (sched.overcommit) for (const i of issues) if (i.message.startsWith("By ") && i.severity === "error") i.folded = true;
  sched.explanation = span("post.explain", () => explain(plan, sched));
  return sched;
}

export async function schedule(
  rawInput: PlanInput,
  solver: LPSolver,
  log: LogEntry[] = [],
  opts: {
    now?: { date: string; minute: number };
    solve?: LPSolveOptions;
    /** a two-level horizon (prototype, coarse.ts): days far out planned per week or month. Off by default */
    coarse?: CoarseOptions;
  } = {},
): Promise<Schedule> {
  const p = prepare(rawInput, log, opts);
  return finish(p, log, opts, await solveValues(p, solver, opts));
}

/**
 * A plan shown before (Schedule on screen) as the heuristic's start: hours per task id and date. Tasks or days
 * it didn't have are planned afresh.
 */
export interface StartPlan {
  ids: string[];
  dates: ISODate[];
  /** `${id}|${date}` → hours, only where it had some */
  hours: Record<string, number>;
}

/** The plan on screen as a StartPlan. */
export function startPlan(s: Pick<Schedule, "buckets" | "days" | "alloc">): StartPlan {
  const hours: Record<string, number> = {};
  s.buckets.forEach((b, i) => s.alloc[i].forEach((h, d) => h > 1e-9 && (hours[`${b.id}|${s.days[d].date}`] = h)));
  return { ids: s.buckets.map((b) => b.id), dates: s.days.map((d) => d.date), hours };
}

/** The start's hours as the model's columns: near days one by one, far cells summed over their days. */
function startValues(p: Prepared, start: StartPlan): Record<string, number> {
  const ids = new Set(start.ids);
  const dates = new Set(start.dates);
  const out: Record<string, number> = {};
  for (const b of p.plan.buckets) {
    if (!ids.has(b.bucket.id)) continue;
    for (const d of b.days) {
      const day = p.plan.days[d];
      if (!dates.has(day.date)) continue;
      const h = start.hours[`${b.bucket.id}|${day.date}`] ?? 0;
      const far = p.coarse && d > p.coarse.nearEnd ? p.model.cellVars?.get(`${b.index}:${p.coarse.cellOf[d]}`) : undefined;
      const v = far ?? `x_${b.index}_${d}`;
      out[v] = (out[v] ?? 0) + Math.round(h * Q);
    }
  }
  return out;
}

/**
 * When the solver's plan replaces the instant one already shown (planning/speed/README.md §6): when it leaves
 * less work unpaid; or the same, and it's better by more than both
 * - twice the solver's own stop gap (it may stop that far from the best plan itself, so less is pace noise), and
 * - what moving the hours it moves costs where a plan was accepted (WEIGHTS.stability a quarter hour): the
 *   model's own price for moving a plan the user has seen.
 */
export const refineMargin = (absGap: number, movedHours = 0) => Math.max(2 * absGap, WEIGHTS.stability * Q * movedHours);

/** Whether the solver's plan (b) should replace the instant one (a), both priced in the model, `moved` hours apart. */
export function refineWins(a: { unpaid: number; objective: number }, b: { unpaid: number; objective: number }, absGap: number, moved = 0): boolean {
  // (half a unit: the solver's tolerances)
  if (b.unpaid < a.unpaid - 0.5) return true;
  if (b.unpaid > a.unpaid + 0.5) return false;
  return a.objective - b.objective > refineMargin(absGap, moved);
}

/** What a solve with the instant plan returns: the plan to show now, and the solver's refinement behind it. */
export interface StagedSchedule {
  /** the heuristic's plan, or the final one when there's nothing to refine */
  first: Schedule;
  /** true when `first` is the instant plan and `refine` may still replace it */
  instant: boolean;
  /**
   * The solver's plan when it wins (refineWins), else null: keep `first`. Not called when `instant` is false.
   * `detail` says how it went, for measuring.
   */
  refine(): Promise<{ sched: Schedule | null; detail: RefineDetail; /** the solver ran out of time: what the plan kept leaves short isn't confirmed */ stopped?: true }>;
}

export interface RefineDetail {
  heuristic: { unpaid: number; objective: number; ms: number };
  solver: { unpaid: number; objective: number; status: string; ms: number } | null;
  swapped: boolean;
  /** hours the solver's plan has on other task-days than the instant plan (0 when it couldn't win anyway) */
  moved: number;
}

/** A plan the staged solve decided on before, by model: a model seen again is answered at once (a rename). */
export class PlanMemo {
  private m = new Map<string, Solved>();
  constructor(private size = 16) {}
  get(k: string) {
    const v = this.m.get(k);
    if (v) {
      this.m.delete(k);
      this.m.set(k, v);
    }
    return v;
  }
  set(k: string, v: Solved) {
    this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.size) this.m.delete(this.m.keys().next().value as string);
  }
}

/**
 * Plan now, refine in the background (planning/speed/README.md §6): the heuristic (heuristic.ts) plans the
 * model in tens of milliseconds, starting from `start` (the plan on screen); `refine()` then solves it as
 * schedule() does and hands back the solver's plan only when it wins. When the heuristic declines (a model shape
 * it doesn't plan), `first` is the solver's plan and nothing is instant. `memo` answers a model decided before.
 */
export async function scheduleStaged(
  rawInput: PlanInput,
  solver: LPSolver,
  log: LogEntry[] = [],
  opts: ScheduleOptions & { start?: StartPlan; memo?: PlanMemo; key?: (lp: string) => string } = {},
): Promise<StagedSchedule> {
  const p = prepare(rawInput, log, opts);
  const none = async () => ({ sched: null, detail: { heuristic: { unpaid: 0, objective: 0, ms: 0 }, solver: null, swapped: false, moved: 0 } });
  const key = opts.memo ? (opts.key ?? ((lp: string) => lp))(p.model.lp) + JSON.stringify(opts.solve ?? null) : "";
  const known = opts.memo?.get(key);
  if (known) return { first: finish(p, log, opts, { ...known, solveMs: performance.now() - p.t0 }), instant: false, refine: none };
  const ts = performance.now();
  const h = span("heuristic", () => heuristic(p.model.ir, { start: opts.start ? startValues(p, opts.start) : undefined, budgetMs: 400 }));
  if (!h.ok) {
    const solved = await solveValues(p, solver, opts);
    if (solved.status !== "failed" && !solved.approximate) opts.memo?.set(key, solved);
    return { first: finish(p, log, opts, solved), instant: false, refine: none };
  }
  const hMs = performance.now() - ts;
  const mine: Solved = { values: h.values, status: "ok", solverStatus: "Instant", approximate: null, solveMs: performance.now() - p.t0 };
  const first = finish(p, log, opts, mine);
  const heur = { unpaid: p.model.unpaidCost(h.values), objective: h.objective, ms: hMs };
  return {
    first,
    instant: true,
    async refine() {
      const t1 = performance.now();
      const solved = await solveValues(p, solver, opts);
      const ms = performance.now() - t1;
      // a timeout's approximate plan, or none, never replaces a real one
      if (solved.status === "failed" || solved.approximate) {
        return { sched: null, detail: { heuristic: heur, solver: { unpaid: NaN, objective: NaN, status: solved.solverStatus, ms }, swapped: false, moved: 0 }, stopped: true };
      }
      const mip = { unpaid: p.model.unpaidCost(solved.values), objective: objectiveValue(p.model.ir, solved.values), status: solved.solverStatus, ms };
      // (the solver's Schedule only when it could win: as good, or less unpaid)
      const sched = mip.unpaid <= heur.unpaid + 0.5 && (mip.unpaid < heur.unpaid - 0.5 || heur.objective - mip.objective > refineMargin(p.model.absGap)) ? finish(p, log, opts, solved) : null;
      const moved = sched ? movedHours(first, sched) : 0;
      const swapped = !!sched && refineWins(heur, mip, p.model.absGap, moved);
      opts.memo?.set(key, swapped ? solved : { ...mine, solverStatus: `Instant (kept over ${solved.solverStatus})` });
      return { sched: swapped ? sched : null, detail: { heuristic: heur, solver: mip, swapped, moved }, ...(solved.status !== "ok" && { stopped: true as const }) };
    },
  };
}

/** Hours of `b` on other task-days than in `a` (half the absolute difference, summed). */
export function movedHours(a: Pick<Schedule, "buckets" | "days" | "alloc">, b: Pick<Schedule, "buckets" | "days" | "alloc">): number {
  const at = new Map<string, number>();
  a.buckets.forEach((bk, i) => a.alloc[i].forEach((h, d) => h && at.set(`${bk.id}|${a.days[d].date}`, h)));
  let diff = 0;
  b.buckets.forEach((bk, i) =>
    b.alloc[i].forEach((h, d) => {
      const k = `${bk.id}|${b.days[d].date}`;
      diff += Math.abs(h - (at.get(k) ?? 0));
      at.delete(k);
    }),
  );
  for (const h of at.values()) diff += h;
  return diff / 2;
}

/**
 * A far day of a two-level horizon (coarse.ts): its blocks are a spread of its week's (or four weeks')
 * hours, for display, not a plan for that day. Views draw them lighter and dashed.
 */
export const roughDay = (s: Pick<Schedule, "stats"> | null | undefined, date: ISODate) => !!s?.stats.coarse && date > s.stats.coarse.nearEnd;

/** What a rough day's block says on hover. */
export const ROUGH_NOTE = "rough: planned by week this far out, the days are a spread of the week's hours";

/** ScheduleBucket.summed for a summed far task's bucket, else nothing. */
function summedOf(plan: CompiledPlan, id: string): Pick<ScheduleBucket, "summed"> | undefined {
  const a = plan.lazy?.aggregates.get(id);
  const at = parseAggregateId(id);
  if (!a || !at) return undefined;
  return { summed: { series: at.series, ...(a.work.parent && { parent: a.work.parent }), ids: [...a.ids], windows: a.windows.map(([s, t]) => [s, t]), group: a.unit.length > 1 } };
}

/**
 * The occurrence an action on a summed far task acts on (ScheduleBucket.summed): the one whose window holds
 * `date` (the first such), else the nearest. Acting on it gives it state (logged, pinned, done, removed), so
 * the next plan makes it one by one again (lazy.ts Lazy.keep). A plain task's id comes back as it is.
 */
export function summedOccurrence(b: Pick<ScheduleBucket, "id" | "summed">, date?: ISODate): string {
  const s = b.summed;
  if (!s || !s.ids.length) return b.id;
  if (!date) return s.ids[0];
  const hit = s.windows.findIndex(([from, to]) => from <= date && date <= to);
  if (hit >= 0) return s.ids[hit];
  let best = 0;
  let gap = Infinity;
  s.windows.forEach(([from, to], i) => {
    const g = date < from ? daysBetweenInclusive(date, from) : daysBetweenInclusive(to, date);
    if (g < gap) [best, gap] = [i, g];
  });
  return s.ids[best];
}

/** Reads the log into what compile needs (log.ts). */
export function solveInput(input: PlanInput, log: LogEntry[], now?: { date: string; minute: number }): SolveInput {
  const v = viewLog(log);
  const blocks = new Map<string, { start: number; hours: number }[]>();
  const loose = new Map<string, number>();
  const skips = new Map<string, [number, number][]>();
  for (const c of v.checkins.values()) {
    const k = `${c.workId}|${c.date}`;
    if (c.outcome === "skipped" && c.until) skips.set(k, [...(skips.get(k) ?? []), [toMinutes(c.block), toMinutes(c.until)]]);
    if (c.free && c.hours > 0) loose.set(k, (loose.get(k) ?? 0) + c.hours);
    if (c.free || !/^\d\d:\d\d$/.test(c.block) || c.hours <= 0) continue;
    blocks.set(k, [...(blocks.get(k) ?? []), { start: toMinutes(c.block), hours: c.hours }]);
  }
  let accepted: SolveInput["accepted"];
  if (v.accepted) {
    const hours = new Map<string, number>();
    const ab = new Map<string, { start: number; hours: number }[]>();
    for (const a of v.accepted.alloc) {
      const k = `${a.workId}|${a.date}`;
      hours.set(k, (hours.get(k) ?? 0) + a.hours);
      if (a.start) ab.set(k, [...(ab.get(k) ?? []), { start: toMinutes(a.start), hours: a.hours }]);
    }
    accepted = { from: v.accepted.from, ...(v.accepted.to && { to: v.accepted.to }), hours, blocks: ab, ...(v.accepted.near && { near: v.accepted.near }), ...(v.accepted.cells && { cells: v.accepted.cells }) };
  }
  return { ...input, actuals: v.actuals, done: v.done, ticks: v.ticks, blocks, loose, worked: workedOn(v), ...(skips.size && { skips }), accepted, now };
}

/**
 * The hours to lay out on a day for the tasks ticked early there: what each has, less what was ticked (no time on the
 * day). In quarter hours that together are no more than what's left, as ticks are in real minutes. null: nothing was.
 */
function laid(input: SolveInput, date: string, items: { index: number; id: string; hours: number }[]): Map<number, number> | null {
  if (!input.loose?.size) return null;
  const mine = items.flatMap((x) => {
    const l = input.loose!.get(`${x.id}|${date}`) ?? 0;
    return l > 0 ? [{ index: x.index, left: Math.max(0, x.hours - l) }] : [];
  });
  if (!mine.length) return null;
  const q = quantizeDay(mine.map((x) => x.left), Infinity);
  return new Map(mine.map((x, i) => [x.index, q[i]]));
}

/** The parts of a fixed block (minutes, hours) not covered by blocks checked in. */
function minusDone(pin: { start: number; hours: number }, done: { start: number; hours: number }[]) {
  let parts = [[pin.start, pin.start + Math.round(pin.hours * 60)]];
  for (const d of done) {
    const a = d.start;
    const b = d.start + Math.round(d.hours * 60);
    parts = parts.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [...(a > x ? [[x, a]] : []), ...(b < y ? [[b, y]] : [])]));
  }
  return parts.filter(([x, y]) => y - x >= 15).map(([x, y]) => ({ start: x, hours: (y - x) / 60 }));
}

/**
 * How one day is laid out, given when today's plan may change (`modifiers.today`): other days keep the
 * accepted plan's blocks unless that's worse; today follows the setting, and before its first free time
 * starts (when `beforeStart`) it's laid out freely. "ask" keeps the day and adds the better layout as `refit`.
 */
function dayLayout(
  d: { date: string; windows: Interval[] },
  input: SolveInput,
  now: { date: string; minute: number } | undefined,
  lay: (accepted: "keep" | "better" | "drop") => Session[],
): { sessions: Session[]; refit?: { sessions: Session[]; saved: number } } {
  if (!now || d.date !== now.date) return { sessions: lay("better") };
  const t = input.modifiers.today ?? { changes: "better", beforeStart: true };
  const first = d.windows.length ? Math.min(...d.windows.map((w) => w[0])) : Infinity;
  if (t.beforeStart && now.minute < first) return { sessions: lay("drop") };
  if (t.changes === "never") return { sessions: lay("keep") };
  if (t.changes === "always") return { sessions: lay("drop") };
  // a block skipped today asked for something else now: the rest of the day is laid out again, not kept around the hole
  if (t.changes === "better") return { sessions: lay([...(input.skips?.keys() ?? [])].some((k) => k.endsWith(`|${d.date}`)) ? "drop" : "better") };
  const kept = lay("keep");
  const better = lay("better");
  const saved = outsideMinutes(kept) - outsideMinutes(better);
  return saved > 1e-6 ? { sessions: kept, refit: { sessions: better, saved } } : { sessions: kept };
}

/**
 * What the day layout pins for one item on one day: timed pins, then blocks
 * checked in at a time, then (soft) the accepted plan's blocks when the day's
 * hours for it didn't change, so a re-plan leaves them where they were.
 */
function dayPins(input: SolveInput, workId: string, date: string, hours: number) {
  const k = `${workId}|${date}`;
  const done = (input.blocks?.get(k) ?? []).map((b) => ({ ...b, done: true }));
  const pins: { start: number; hours: number; soft?: boolean; done?: boolean }[] = [];
  // a fixed block that was checked in is the checked-in block: what's left of it stays fixed
  for (const l of input.locks) if (l.start && l.workId === workId && l.date === date) pins.push(...minusDone({ start: toMinutes(l.start), hours: l.hours }, done));
  pins.push(...done);
  const acc = input.accepted;
  if (acc && date >= acc.from && Math.abs((acc.hours.get(k) ?? 0) - hours) < 1e-6) for (const b of acc.blocks.get(k) ?? []) pins.push({ ...b, soft: true });
  return pins;
}

/**
 * EDF-style check (DESIGN §4.3): for each deadline, cumulative fixed demand due
 * by then must fit in cumulative capacity up to then.
 */
export function edfCheck(plan: CompiledPlan): FeasibilityIssue[] {
  const issues: FeasibilityIssue[] = [];
  const fixedB = plan.buckets.filter((b) => b.mode === "fixed" && b.demand > 0);
  const deadlines = [...new Set(fixedB.map((b) => b.to))].sort();
  // compiled from today (compile.ts cutPast): the settled days before it hold what the log has
  const pastSum = plan.past ? plan.past.days.map((d) => plan.buckets.reduce((s, b) => s + (plan.past!.fixed.get(fixedKey(b.index, d.index)) ?? 0), 0)) : [];
  // each day's hours once, not once per deadline (a settled day sums every task's)
  const dayHave = plan.days.map((d) => (d.frozen ? frozenSum(plan, d.index) : d.capacity));
  // range estimates only need their min to fit
  for (const dl of deadlines) {
    const need = fixedB.filter((b) => b.to <= dl).reduce((s, b) => s + b.minDemand, 0);
    const have =
      (plan.past?.days ?? []).reduce((s, d, i) => s + (d.date <= dl ? pastSum[i] : 0), 0) +
      plan.days.filter((d) => d.date <= dl).reduce((s, d) => s + dayHave[d.index], 0);
    if (need > have + 0.25)
      issues.push({
        severity: "error",
        message: `By ${formatShort(dl)} you need ${fmtH(need)} but only have ${fmtH(have)} available (${fmtH(need - have)} short).`,
      });
  }
  // and by a deadline's time: the days before it, plus that day's hours before then
  for (const r of plan.dueRooms ?? []) {
    if (!r.due) continue;
    const dl = plan.days[r.day].date;
    const need = fixedB.filter((b) => b.to < dl || r.due!.includes(b.index)).reduce((s, b) => s + b.minDemand, 0);
    const have = pastSum.reduce((s, h) => s + h, 0) + plan.days.slice(0, r.day).reduce((s, d) => s + dayHave[d.index], 0) + r.room;
    if (need > have + 0.25)
      issues.push({
        severity: "error",
        message: `By ${withTime(formatShort(dl), toClock(r.minute))} you need ${fmtH(need)} but only have ${fmtH(have)} available (${fmtH(need - have)} short).`,
      });
  }
  // dependency chains: the earliest a bucket could finish, given what it waits on
  for (const b of fixedB) {
    if (b.preds.length + b.gates.length === 0 || b.earliestFinish !== null) continue;
    const chain = waitChain(plan, b);
    issues.push({
      severity: "error",
      bucketId: b.bucket.id,
      message: Number.isFinite(b.earliestStart)
        ? `${b.label} can’t be finished by ${formatShort(b.to)}: it can’t start before ${formatShort(plan.days[b.earliestStart].date)} because it waits on ${chain}.`
        : `${b.label} can’t start: it waits on ${chain}, which can’t be finished in time.`,
    });
  }
  for (const b of fixedB) {
    const room = b.days.reduce((s, d) => s + Math.min(plan.days[d].capacity, b.maxPerDay, b.dueAt?.day === d ? (plan.ceiling.get(fixedKey(b.index, d)) ?? Infinity) : Infinity), 0) + (b.past?.room ?? 0);
    if (b.minDemand > room + 0.25)
      issues.push({
        severity: "warning",
        bucketId: b.bucket.id,
        message: `${b.label} needs ${fmtH(b.minDemand)} but its window only holds ${fmtH(room)} even with nothing else scheduled.`,
      });
  }
  return issues;
}

/** What a fixed block comes before (ScheduleBucket.pinnedEarly): "Reading", or "2h of Reading" when only that much is waited for. */
export function beforeWhat(sched: Schedule, x: { before: string; part?: number }): string {
  return `${x.part ? `${fmtH(x.part)} of ` : ""}${sched.buckets.find((b) => b.id === x.before)?.label ?? x.before}`;
}

/** "Pages (which waits on Audit)" — the prerequisites that set the earliest start, nearest first. */
export function waitChain(plan: CompiledPlan, b: CompiledBucket): string {
  const names: string[] = [];
  const seen = new Set<number>();
  for (let at = b.waitsOn; at !== null && !seen.has(at) && names.length < 4; at = plan.buckets[at].waitsOn) {
    seen.add(at);
    names.push(plan.buckets[at].label);
  }
  return names.length <= 1 ? (names[0] ?? "its prerequisites") : `${names[0]} (which waits on ${names.slice(1).join(", which waits on ")})`;
}

function frozenSum(plan: CompiledPlan, d: number): number {
  return plan.buckets.reduce((s, b) => s + (plan.fixed.get(fixedKey(b.index, d)) ?? 0), 0);
}

export function aggregateWeeks(days: ScheduleDay[], alloc: number[][], buckets: ScheduleBucket[]): ScheduleWeek[] {
  const weeks: ScheduleWeek[] = [];
  const cum = buckets.map(() => 0);
  days.forEach((day, d) => {
    const ws = weekStart(day.date);
    let w = weeks[weeks.length - 1];
    if (!w || w.start !== ws) {
      w = { start: ws, capacity: 0, hours: buckets.map(() => 0), progress: [], slack: 0 };
      weeks.push(w);
    }
    w.capacity += day.capacity;
    buckets.forEach((bk, b) => {
      w.hours[b] += alloc[b][d];
      cum[b] += alloc[b][d];
      // a bucket's slack, spread over the weeks in proportion to its hours there
      if (bk.slack > 0 && bk.allocated > 0) w.slack += (bk.slack * alloc[b][d]) / bk.allocated;
    });
    w.progress = buckets.map((bk, b) => (bk.mode === "fixed" && bk.demand > 0 ? Math.min(1, cum[b] / bk.demand) : null));
  });
  return weeks;
}

/** Template-based natural-language explanation (DESIGN §4.4). */
export function explain(plan: CompiledPlan, s: Schedule): string[] {
  const out: string[] = [];
  const totalCap = s.days.reduce((a, d) => a + d.capacity, 0);
  const totalFixed = s.buckets.filter((b) => b.mode === "fixed").reduce((a, b) => a + b.demand, 0);
  const totalAlloc = s.days.reduce((a, d) => a + d.allocated, 0);
  const m = plan.input.modifiers;

  out.push(
    `Over ${s.days.length} days you have about ${fmtH(totalCap)} available` +
      (m.buffer > 0 ? ` after keeping a ${Math.round(m.buffer * 100)}% buffer` : "") +
      `. Fixed demands add up to ${fmtH(totalFixed)}; the plan uses ${fmtH(totalAlloc)} (${pct(totalAlloc / Math.max(totalCap, 1e-9))} of capacity).`,
  );
  const stats = plan.input.capacity.stats;
  if (stats.length > 0) out.push(`${stats.length} approximate rule${stats.length > 1 ? "s are" : " is"} applied as an average over the affected days, not on specific dates.`);

  const byId = new Map(s.buckets.map((b) => [b.id, b]));
  for (const b of s.buckets) {
    const waited = b.waitedOn !== null ? byId.get(b.waitedOn)! : null;
    const wait =
      waited && b.startDay !== null
        ? ` Starts ${formatShort(s.days[b.startDay].date)}, after ${b.waitedPart ? `${fmtH(b.waitedPart.hours)} of ` : ""}${waited.label}${b.waitedPart ? "" : waited.doneDay !== null ? ` (done ${formatShort(s.days[waited.doneDay].date)})` : ""}.`
        : "";
    if (b.mode === "fixed") {
      const full = b.shortfall < 0.25;
      const early = b.to < b.deadline ? ` (${daysBetweenInclusive(b.to, b.deadline) - 1} days before its ${formatShort(b.deadline)} deadline)` : "";
      const range = b.minDemand < b.demand ? ` (${fmtH(b.minDemand)} at least)` : "";
      const cut = full && b.shrunk >= 0.25 ? ` — shrunk by ${fmtH(b.shrunk)} to make room` : "";
      out.push(`${b.label}: ${fmtH(b.allocated)} of ${fmtH(b.demand)}${range} between ${formatShort(b.from)} and ${formatShort(b.to)}${early}${full ? cut : ` — ${fmtH(b.shortfall)} short`}.${b.deadlineTime ? ` Due ${dueWords(plan.input, b.id, b.deadline, b.deadlineTime)}.` : ""}${wait}`);
    } else {
      out.push(`${b.label}: gets ${fmtH(b.allocated)} of spare time${b.mode === "fill" ? " on its chosen weekdays" : ""}.${wait}`);
    }
  }
  const slack = s.buckets.reduce((a, b) => a + b.slack, 0);
  if (slack >= 0.25) out.push(`Range estimates leave ${fmtH(slack)} that could still be cut before anything is short.`);
  const mods: string[] = [];
  if (m.rampUp.enabled) mods.push("ramp-up toward deadlines");
  if (m.review.enabled) mods.push(`+${Math.round(m.review.extra * 100)}% review in the last ${m.review.days} days before each deadline`);
  mods.push(m.mixing < 0.34 ? "prefers big single-subject blocks" : m.mixing > 0.66 ? "prefers mixing several subjects per day" : "balanced mixing");
  mods.push(`sessions of at least ${fmtH(m.minSession)}`);
  out.push(`Shape: ${mods.join("; ")}.`);
  return out;
}

export function fmtH(h: number): string {
  const q = Math.round(h * 4) / 4;
  const whole = Math.floor(q);
  const min = Math.round((q - whole) * 60);
  if (whole === 0) return `${min}m`;
  return min ? `${whole}h${String(min).padStart(2, "0")}` : `${whole}h`;
}

/** Logged hours, to the minute (check-ins are in real minutes; what is planned is in quarter hours, fmtH). */
export const fmtLogged = (h: number): string => fmtMin(h * 60);

/** Minutes to a time, exact (a countdown: "28m", "3h15"), unlike fmtH's quarter hours. Today and Peek. */
export function fmtMin(m: number): string {
  const t = Math.max(0, Math.round(m));
  const h = Math.floor(t / 60);
  const mm = t % 60;
  return h ? (mm ? `${h}h${String(mm).padStart(2, "0")}` : `${h}h`) : `${mm}m`;
}

function firstIndex(row: number[], ok: (h: number) => boolean): number | null {
  const i = row.findIndex(ok);
  return i < 0 ? null : i;
}

/** First day on which the running total reaches `demand`; null if it never does. */
function doneIndex(row: number[], demand: number): number | null {
  let cum = 0;
  for (let d = 0; d < row.length; d++) if ((cum += row[d]) >= demand - 0.01) return d;
  return null;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function rankBy(dates: string[]): number[] {
  const sorted = [...dates].sort();
  return dates.map((d) => sorted.indexOf(d));
}
