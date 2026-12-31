/**
 * A plan without the MIP solver, in tens of milliseconds (planning/speed/README.md §5–7).
 *
 * Once the hours the other tasks use are known, a task's whole share of the objective (pace per day, the
 * weekly pace rows, its day-used switches, minimum sessions, stability, shortfall / shrink / overshoot of its
 * demand, review time) depends only on its own hours per day. So each task is planned by a dynamic program
 * over its days, with its cumulative quanta as the state, inside the capacity the others leave. Then:
 *   1. construct: tasks in priority, deadline and dependency order, each planned by its DP (or kept as it
 *      was in the start plan, where that still fits);
 *   2. coordinate descent: re-plan each task alone with everyone else fixed (never worse);
 *   3. moves on groups: a task left short and one using its days, re-planned the other way round; a task
 *      taking room from less important work; a prerequisite chain planned followers first; a second
 *      construct with congested days priced. Each kept only if the total drops.
 *
 * It reads the model as data (model.ts ModelIR), so it prices plans exactly as the MIP does. Every row the
 * model can emit is either planned exactly or kept feasible conservatively:
 *   - capacity, commute pools, far cells and the rows inside them: shared resources;
 *   - minimum sessions, the switch's big-M, max per day, floors, fixed and pinned hours: each day's options;
 *   - after-links: gates (a follower only where its prerequisites are done), and a floor on a prerequisite's
 *     running total where its followers already have time;
 *   - weekly pace rows: costs at week ends, from the running total;
 *   - review time: a second, capped running total over the review days, in the DP's state;
 *   - spread: the days since the last session, in the DP's state;
 *   - weekly totals: the running total starts again each week, with that week's tiers;
 *   - a summed far task's occurrences: each occurrence's hours split ahead between its cells (a little
 *     tighter than the model, never looser);
 *   - a group pull toward an accepted far cell's hours: the DP spreads it over the days (exact in the total).
 * The result is checked against every row and bound (`checkModel`); a plan that fails is never returned.
 */
import type { ModelIR, ModelRow, Term } from "./model";

interface Gate {
  pred: number; // task index
  step: string; // the dn column
  U: number;
  rhs: number;
  far: boolean;
}
/** what a period takes from a resource: min(max(0, x − off), cap) */
interface Use {
  res: number;
  off: number;
  cap: number;
}
interface Period {
  v: string;
  key: number;
  fixed: number | null;
  lo: number;
  hi: number;
  minQ: number;
  y: string | null;
  yCost: number;
  dv: Abs | null;
  xCoef: number;
  stab: Abs | null;
  /** a group pull's share of this day (the DP only; planCost prices the group) */
  gstab: Abs | null;
  weekEnd: Abs[];
  gates: Gate[];
  uses: Use[];
  /** demand segment (-1: none) */
  seg: number;
  /** review credit at most (0: not a review day) */
  rev: number;
  /** spread: no session here at all */
  noSession: boolean;
  /** spread: the earliest earlier period a session here conflicts with (its own index: none) */
  conflictFrom: number;
}
/** a cost w⁺·(a − t) above the target, w⁻·(t − a) below it */
interface Abs {
  t: number;
  up: number;
  down: number;
}
interface Segment {
  from: number;
  to: number;
  R: number;
  sw: number;
  kmax: number;
  kw: number;
  emax: number;
  ow: number;
}
interface Step {
  name: string;
  upTo: number; // how many of the predecessor's periods it sums
  far: boolean;
  need: number; // the running total that opens it (a task can be waited for in part, too)
}
interface Task {
  b: number;
  periods: Period[];
  segs: Segment[];
  /** weekly totals: the running total starts again after each segment */
  reset: boolean;
  review: { R: number; cap: number; w: number } | null;
  groups: { idx: number[]; pull: Abs }[];
  /** spread: the lag cap (0: none) */
  lag: number;
  trackC: boolean;
  /** the most of its steps' */
  need: number;
  before: number;
  steps: Map<string, Step>;
  succGates: { succ: number; p: number; gate: Gate }[];
  fixedTotal: number;
  maxMin: number;
  plan: Int32Array;
  cost: number;
  prio: number;
  last: number;
  /** a summed far task's occurrence parts per cell: the period, and each part's variable and share */
  parts: { p: number; vars: { v: string; cap: number }[] }[];
}
interface Pool {
  left: number;
  elig: Set<number>;
  z: string; // the pool's z column, with {b} for the task's bucket
}
interface Resource {
  left: number;
  pools: Pool[];
}

export interface HeuristicOptions {
  /** descent rounds at most */
  rounds?: number;
  /** false: no moves on groups */
  pairs?: boolean;
  /** stop improving after this many ms (construct always runs) */
  budgetMs?: number;
  /** the last plan, by column: each task keeps it where it still fits, else is planned afresh */
  start?: Record<string, number>;
  /** false: no second, priced construct */
  prices?: boolean;
}

export type HeuristicResult =
  | {
      ok: true;
      /** every column of the model */
      values: Record<string, number>;
      /** the model's objective for that plan */
      objective: number;
      ms: number;
      phases: Record<string, number>;
    }
  | { ok: false; reason: string; ms: number };

class Unsupported extends Error {}

const ABS = (a: number, c: Abs) => (a >= c.t ? c.up * (a - c.t) : c.down * (c.t - a));

/** the model's columns: bounds and objective coefficients, rows by name */
function index(ir: ModelIR) {
  const obj = new Map<string, number>();
  for (const [c, v] of ir.obj) obj.set(v, (obj.get(v) ?? 0) + c);
  const lo = new Map<string, number>();
  const hi = new Map<string, number>();
  for (const b of ir.bounds) {
    lo.set(b.v, b.lo);
    hi.set(b.v, b.hi);
  }
  return { obj, lo, hi, bins: new Set(ir.bins) };
}

const fam = (name: string) => name.slice(0, name.indexOf("_"));

function structure(ir: ModelIR) {
  const { obj, lo, hi, bins } = index(ir);
  const w = (v: string) => obj.get(v) ?? 0;
  const tasks: Task[] = [];
  const taskOf = new Map<number, number>();
  const periodOf = new Map<string, { t: number; p: number }>();
  const resources: Resource[] = [];

  // periods: every x column, per bucket, near days in order and far cells after them
  const byB = new Map<number, { v: string; key: number }[]>();
  for (const bd of ir.bounds) {
    if (!bd.v.startsWith("x_")) continue;
    const [, bs, ds] = bd.v.split("_");
    const b = Number(bs);
    const key = ds.startsWith("c") ? 1e6 + Number(ds.slice(1)) : Number(ds);
    byB.set(b, [...(byB.get(b) ?? []), { v: bd.v, key }]);
  }
  for (const [b, list] of byB) {
    list.sort((p, q) => p.key - q.key);
    const ti = tasks.length;
    taskOf.set(b, ti);
    const periods: Period[] = list.map(({ v, key }, i) => {
      const l = lo.get(v) ?? 0;
      const h = hi.get(v) ?? Infinity;
      const y = `y${v.slice(1)}`;
      periodOf.set(v, { t: ti, p: i });
      return {
        v,
        key,
        fixed: l === h ? l : null,
        lo: l,
        hi: h,
        minQ: 1,
        y: bins.has(y) ? y : null,
        yCost: bins.has(y) ? w(y) : 0,
        dv: null,
        xCoef: w(v),
        stab: null,
        gstab: null,
        weekEnd: [],
        gates: [],
        uses: [],
        seg: -1,
        rev: 0,
        noSession: false,
        conflictFrom: i,
      };
    });
    tasks.push({
      b,
      periods,
      segs: [],
      reset: false,
      review: null,
      groups: [],
      lag: 0,
      trackC: false,
      need: 0,
      before: 0,
      steps: new Map(),
      succGates: [],
      fixedTotal: 0,
      maxMin: 1,
      plan: new Int32Array(periods.length),
      cost: Infinity,
      prio: 0,
      last: -1,
      parts: [],
    });
  }
  const at = (v: string) => {
    const r = periodOf.get(v);
    if (!r) throw new Unsupported(`no period for ${v}`);
    return r;
  };
  const xOfY = (y: string) => at(`x${y.slice(1)}`);
  /** u/v (or su/sv, pu/pv) of a row x… − u + v = t */
  const absOf = (r: ModelRow): Abs => {
    const up = r.terms.find(([c, v]) => c === -1 && !v.startsWith("x_"));
    const down = r.terms.find(([c, v]) => c === 1 && !v.startsWith("x_"));
    if (!up || !down) throw new Unsupported(`${r.name}: no deviation columns`);
    return { t: r.rhs, up: w(up[1]), down: w(down[1]) };
  };
  const xsOf = (r: ModelRow) => r.terms.filter(([, v]) => v.startsWith("x_"));

  const rowsBy = new Map<string, ModelRow[]>();
  for (const r of ir.rows) {
    let f = fam(r.name);
    if (f === "dm" && r.name.endsWith("_r")) f = "dmr";
    rowsBy.set(f, [...(rowsBy.get(f) ?? []), r]);
  }
  const KNOWN = new Set(["cap", "capc", "ic", "pl", "lk", "ms", "mx", "dv", "sb", "sp", "cu0", "cu", "dn", "dmr", "gt", "dm", "dw", "rv", "pc", "rl", "od", "oc", "dummy"]);
  for (const f of rowsBy.keys()) if (!KNOWN.has(f)) throw new Unsupported(`rows "${f}_…" aren't known to the heuristic`);
  const rows = (f: string) => rowsBy.get(f) ?? [];

  for (const r of rows("ms")) {
    const [, [c, y]] = r.terms;
    const q = xOfY(y);
    tasks[q.t].periods[q.p].minQ = Math.max(1, -c);
  }
  for (const r of rows("mx")) {
    const [, [c, y]] = r.terms;
    const q = xOfY(y);
    const p = tasks[q.t].periods[q.p];
    p.hi = Math.min(p.hi, -c);
  }
  for (const r of rows("dv")) {
    const q = at(r.terms[0][1]);
    tasks[q.t].periods[q.p].dv = absOf(r);
  }
  for (const r of rows("sb")) {
    const xs = xsOf(r);
    if (/^sb_\d+_a\d+$/.test(r.name)) {
      const idx = xs.map(([, v]) => at(v));
      const t = tasks[idx[0].t];
      const pull = absOf(r);
      t.groups.push({ idx: idx.map((q) => q.p), pull });
      for (const q of idx) t.periods[q.p].gstab = { t: pull.t / idx.length, up: pull.up, down: pull.down };
    } else {
      const q = at(xs[0][1]);
      tasks[q.t].periods[q.p].stab = absOf(r);
    }
  }
  // spread: a window holding a day with hours already allows no session; else at most one
  for (const r of rows("sp")) {
    const ps = r.terms.map(([, y]) => xOfY(y));
    const t = tasks[ps[0].t];
    if (r.rhs <= 0) for (const q of ps) t.periods[q.p].noSession = true;
    else if (r.rhs === 1) {
      const first = Math.min(...ps.map((q) => q.p));
      for (const q of ps) t.periods[q.p].conflictFrom = Math.min(t.periods[q.p].conflictFrom, first);
    } else throw new Unsupported(`${r.name}: spread above 1`);
  }
  for (const t of tasks) {
    let L = 0;
    t.periods.forEach((q, i) => (L = Math.max(L, i - q.conflictFrom)));
    t.lag = L > 0 ? L + 1 : 0;
    if (t.lag > 40) throw new Unsupported(`b${t.b}: spread over ${t.lag} days`);
  }

  // demand: one row (dm) or one per week (dw), each over a run of the task's periods
  for (const r of [...rows("dm"), ...rows("dw")]) {
    const xs = xsOf(r).map(([, v]) => at(v));
    if (!xs.length) continue;
    const t = tasks[xs[0].t];
    const idx = xs.map((q) => q.p).sort((a, b) => a - b);
    const [from, to] = [idx[0], idx.at(-1)!];
    if (to - from + 1 !== idx.length) throw new Unsupported(`${r.name}: not a run of days`);
    const col = (pre: string) => r.terms.find(([, v]) => v.startsWith(pre))?.[1];
    const [s, k, o, e] = ["s_", "k_", "o_", "e_"].map(col);
    const si = t.segs.length;
    for (let i = from; i <= to; i++) {
      if (t.periods[i].seg >= 0) throw new Unsupported(`${r.name}: overlaps another demand row`);
      t.periods[i].seg = si;
    }
    t.segs.push({ from, to, R: r.rhs, sw: s ? w(s) : 0, kmax: k ? (hi.get(k) ?? 0) : 0, kw: k ? w(k) : 0, emax: e ? (hi.get(e) ?? 0) : 0, ow: o ? w(o) : 0 });
  }
  for (const r of rows("rv")) {
    const rcol = r.terms.find(([, v]) => v.startsWith("r_"))?.[1];
    let t: Task | null = null;
    for (const [, v] of r.terms) {
      if (v.startsWith("x_")) {
        const q = at(v);
        t = tasks[q.t];
        t.periods[q.p].rev = Infinity;
      } else if (v.startsWith("xr_")) {
        const q = at(`x_${v.slice(3)}`);
        t = tasks[q.t];
        t.periods[q.p].rev = hi.get(v) ?? Infinity;
      }
    }
    if (t && r.rhs > 1e-9) t.review = { R: r.rhs, cap: Math.ceil(r.rhs - 1e-9), w: rcol ? w(rcol) : 0 };
  }
  for (const r of rows("pc")) {
    const idx = xsOf(r).map(([, v]) => at(v));
    // no day it could work on by then: the same whatever is decided
    if (!idx.length) continue;
    const t = tasks[idx[0].t];
    const end = Math.max(...idx.map((q) => q.p));
    if (idx.length !== end + 1) throw new Unsupported(`${r.name}: not a prefix`);
    t.periods[end].weekEnd.push(absOf(r));
  }

  // after-links: cu0_<a>, cu_<a>_<s>_r, dn_<a>_<s>_r, gt_<s>_<d>_<a>
  const upTo = new Map<string, number>();
  const counted = new Map<string, number>();
  for (const r of rows("cu0")) {
    const ti = taskOf.get(Number(r.name.split("_")[1]));
    if (ti === undefined) throw new Unsupported(`${r.name}: several tasks waited for together`);
    const t = tasks[ti];
    t.before = r.rhs;
    const xs = xsOf(r).map(([, v]) => at(v).p);
    upTo.set(r.terms[0][1], xs.length ? Math.max(...xs) + 1 : 0);
    counted.set(r.terms[0][1], xs.length);
  }
  for (const r of rows("cu")) {
    const prev = r.terms.find(([c, v]) => c === -1 && v.startsWith("cu_"))![1];
    const xs = xsOf(r).map(([, v]) => at(v).p);
    upTo.set(r.terms[0][1], Math.max(upTo.get(prev)!, ...xs.map((p) => p + 1)));
    counted.set(r.terms[0][1], counted.get(prev)! + xs.length);
  }
  for (const [cu, n] of upTo) if (counted.get(cu) !== n) throw new Unsupported(`${cu}: not a prefix`);
  for (const r of rows("dn")) {
    const [, a] = r.name.split("_");
    const t = tasks[taskOf.get(Number(a))!];
    const [[, cu], [c, dn]] = r.terms;
    t.need = Math.max(t.need, -c);
    t.steps.set(dn, { name: dn, upTo: upTo.get(cu)!, far: !bins.has(dn), need: -c });
  }
  for (const r of rows("gt")) {
    const xv = r.terms.find(([, v]) => v.startsWith("x_"))![1];
    const [c, dn] = r.terms.find(([, v]) => v.startsWith("dn_"))!;
    const pred = taskOf.get(Number(dn.split("_")[1]))!;
    const q = at(xv);
    const g: Gate = { pred, step: dn, U: -c, rhs: r.rhs, far: !bins.has(dn) };
    tasks[q.t].periods[q.p].gates.push(g);
    tasks[pred].succGates.push({ succ: q.t, p: q.p, gate: g });
  }

  // a summed far task's occurrence parts: each occurrence's hours split ahead between its cells
  const partCap = new Map<string, number>();
  const partsOf = new Map<string, string[]>();
  for (const r of rows("od")) {
    const xc = r.terms[0][1];
    const vs = r.terms.slice(1).map(([, v]) => v);
    partsOf.set(xc, vs);
    for (const v of vs) partCap.set(v, Math.floor((hi.get(v) ?? 0) + 1e-9));
  }
  for (const r of rows("oc")) {
    const bnd = r.terms.map(([, v]) => {
      if (v.startsWith("x_")) {
        if ((lo.get(v) ?? 0) > 0) throw new Unsupported(`${r.name}: a fixed part`);
        return Math.floor((hi.get(v) ?? 0) + 1e-9);
      }
      return partCap.get(v) ?? Math.floor((hi.get(v) ?? 0) + 1e-9);
    });
    const most = Math.floor(r.rhs + 1e-9);
    const sum = bnd.reduce((a, c) => a + c, 0);
    const share = bnd.map((c) => (sum <= most ? c : Math.floor((most * c) / sum)));
    let left = most - share.reduce((a, c) => a + c, 0);
    for (let i = 0; i < share.length && left > 0; i++) {
      const more = Math.min(left, bnd[i] - share[i]);
      share[i] += more;
      left -= more;
    }
    r.terms.forEach(([, v], i) => {
      if (v.startsWith("x_")) {
        const q = at(v);
        const p = tasks[q.t].periods[q.p];
        p.hi = Math.min(p.hi, share[i]);
      } else partCap.set(v, Math.min(partCap.get(v) ?? Infinity, share[i]));
    });
  }
  for (const [xc, vs] of partsOf) {
    const q = at(xc);
    const p = tasks[q.t].periods[q.p];
    const vars = vs.map((v) => ({ v, cap: partCap.get(v)! }));
    p.hi = Math.min(p.hi, p.lo + vars.reduce((a, x) => a + x.cap, 0));
    tasks[q.t].parts.push({ p: q.p, vars });
  }

  // resources: each day's capacity (with its commute pools), each far cell's, and the rows inside a cell
  const resOfDay = new Map<string, number>();
  for (const r of [...rows("cap"), ...rows("capc"), ...rows("ic")]) {
    const ri = resources.length;
    resources.push({ left: r.rhs, pools: [] });
    if (fam(r.name) === "cap") resOfDay.set(r.name.split("_")[1], ri);
    const mine = new Map<string, Use>(); // by period's x column
    for (const [c, v] of r.terms) {
      if (v.startsWith("z_")) continue;
      if (c !== 1) throw new Unsupported(`${r.name}: coefficient ${c}`);
      let xc = v;
      let use: Use = { res: ri, off: 0, cap: Infinity };
      if (v.startsWith("xr_")) {
        xc = `x_${v.slice(3)}`;
        use = { res: ri, off: 0, cap: hi.get(v) ?? Infinity };
      } else if (v.startsWith("xo_")) {
        const [, b, , cell] = v.split("_");
        xc = `x_${b}_${cell}`;
        const had = mine.get(xc);
        use = { res: ri, off: lo.get(xc) ?? 0, cap: (had && had.off > 0 ? had.cap : 0) + partCap.get(v)! };
      } else if (!v.startsWith("x_")) throw new Unsupported(`${r.name}: column ${v}`);
      if (mine.has(xc) && !v.startsWith("xo_")) throw new Unsupported(`${r.name}: ${xc} twice`);
      mine.set(xc, use);
    }
    for (const [xc, use] of mine) {
      const q = at(xc);
      tasks[q.t].periods[q.p].uses.push(use);
    }
  }
  for (const r of rows("pl")) {
    const [, d, k] = r.name.split("_");
    const ri = resOfDay.get(d);
    if (ri === undefined) throw new Unsupported(`${r.name}: no capacity row`);
    resources[ri].pools.push({ left: r.rhs, elig: new Set(r.terms.map(([, z]) => Number(z.split("_")[1]))), z: `z_{b}_${d}_${k}` });
  }
  for (const r of rows("rl")) if (r.terms.length !== 2 || r.rhs !== 0) throw new Unsupported(`${r.name}: unexpected`);
  for (const r of rows("lk")) if (r.terms.at(-1)?.[0] !== -1) throw new Unsupported(`${r.name}: unexpected`);

  for (const t of tasks) {
    t.reset = t.segs.length > 1;
    if (t.reset && (t.steps.size || t.periods.some((q) => q.weekEnd.length) || t.review)) throw new Unsupported(`b${t.b}: weekly totals with order or pace rows`);
    if (!t.reset && t.segs.length === 1 && (t.segs[0].from > 0 || t.segs[0].to < t.periods.length - 1)) throw new Unsupported(`b${t.b}: demand over part of its days`);
    t.trackC = t.segs.length > 0 || t.steps.size > 0 || t.periods.some((q) => q.weekEnd.length > 0);
    t.fixedTotal = t.periods.reduce((a, q) => a + (q.fixed ?? 0), 0);
    t.maxMin = t.periods.reduce((a, q) => Math.max(a, q.minQ), 1);
    t.prio = Math.max(0, ...t.segs.map((s) => Math.max(s.sw, s.kw)), t.review?.w ?? 0);
    t.last = t.periods.filter((q) => q.fixed === null && q.hi > 0).reduce((a, q) => Math.max(a, q.key), -1);
  }
  return { tasks, resources, taskOf };
}

function tierCost(s: Segment, c: number) {
  if (c <= s.R) {
    const k = Math.min(s.R - c, s.kmax);
    return k * s.kw + (s.R - c - k) * s.sw;
  }
  return Math.max(0, c - s.R - s.emax) * s.ow;
}

/** a task's share of the objective for a plan */
function planCost(t: Task, plan: Int32Array) {
  let v = 0;
  let c = 0;
  let r = 0;
  const segSum = t.segs.map(() => 0);
  t.periods.forEach((q, i) => {
    const x = plan[i];
    if (q.dv) v += ABS(x, q.dv);
    if (x > 0 && q.y) v += q.yCost;
    v += q.xCoef * x;
    if (q.stab) v += ABS(x, q.stab);
    c += x;
    if (q.seg >= 0) segSum[q.seg] += x;
    for (const we of q.weekEnd) v += ABS(c, we);
    if (q.rev > 0) r += Math.min(x, q.rev);
  });
  t.segs.forEach((s, i) => (v += tierCost(s, segSum[i])));
  for (const g of t.groups) v += ABS(g.idx.reduce((a, i) => a + plan[i], 0), g.pull);
  if (t.review) v += t.review.w * Math.max(0, t.review.R - r);
  return v;
}

const TRACE = typeof process !== "undefined" && process.env?.HEUR_TRACE ? Number(process.env.HEUR_TRACE) : null;
const now = () => performance.now();

/**
 * Plans the model without the solver. `ok: false` when the model has a shape it doesn't plan, or (never
 * expected) its plan breaks a row: the caller then waits for the solver.
 */
export function heuristic(ir: ModelIR, o: HeuristicOptions = {}): HeuristicResult {
  const t0 = now();
  const phases: Record<string, number> = {};
  try {
    let ts = now();
    const { tasks, resources } = structure(ir);
    phases.structure = now() - ts;
    const pristine = resources.map((r) => ({ left: r.left, pools: r.pools.map((pl) => ({ ...pl })) }));
    const fresh = () => pristine.map((r) => ({ left: r.left, pools: r.pools.map((pl) => ({ ...pl })) }));
    const first = run(tasks, fresh(), o, null, t0, phases);
    let best = first;
    // work left unpaid: plan again with its days priced for everyone else, and (from a start) afresh, since
    // the start's arrangement may be what squeezes it; the cheapest plan wins
    if (o.prices !== false && first.pressure.size && now() - t0 < (o.budgetMs ?? Infinity)) {
      const cold = { ...o, start: undefined };
      const second = run(tasks, fresh(), cold, first.pressure, t0, phases);
      if (second.cost < best.cost - 1e-6) best = second;
      phases.priced = best === second ? 1 : 0;
      if (o.start && now() - t0 < (o.budgetMs ?? Infinity)) {
        const third = run(tasks, fresh(), cold, null, t0, phases);
        if (third.cost < best.cost - 1e-6) best = third;
        phases.afresh = best === third ? 1 : 0;
      }
    }
    if (best !== first) phases.startKept = 0; // the plan kept was made without the start
    ts = now();
    const values = best.values;
    const bad = checkModel(ir, values);
    phases.check = now() - ts;
    if (bad.length) return { ok: false, reason: `the plan breaks ${bad.length} rows: ${bad.slice(0, 3).join("; ")}`, ms: now() - t0 };
    return { ok: true, values, objective: objectiveValue(ir, values), ms: now() - t0, phases };
  } catch (e) {
    // a shape it doesn't plan, or a mistake of its own: either way the solver can still plan it
    if (!(e instanceof Unsupported)) console.error("shed: the instant plan failed; the solver plans it", e);
    return { ok: false, reason: e instanceof Error ? e.message : String(e), ms: now() - t0 };
  }
}

// scratch space for the DP, grown as needed
let PICK = new Int16Array(0);
let FROM = new Int32Array(0);

function run(tasks: Task[], resources: Resource[], o: HeuristicOptions, prices: Map<number, { price: number; exempt: Set<number>; minQ: number }> | null, t0: number, phases: Record<string, number>) {
  const mark = (k: string, from: number) => (phases[k] = (phases[k] ?? 0) + now() - from);
  let ts = now();
  for (const t of tasks) {
    t.plan = new Int32Array(t.periods.length);
    t.cost = Infinity;
  }
  let pricesOn = prices !== null;
  const budget = o.budgetMs ?? Infinity;
  const late = () => now() - t0 > budget;
  const use = (u: Use, x: number) => Math.min(Math.max(0, x - u.off), u.cap);
  /** what a period holds whatever happens: its fixed hours, or its floor */
  const base = (q: Period) => q.fixed ?? q.lo;

  // what each task took from each resource beyond its base: from the primary's pools and general part, and the others
  let took = tasks.map((t) => t.periods.map((q) => ({ g: 0, pools: [] as number[], extra: q.uses.map(() => 0) })));
  let planned = new Uint8Array(tasks.length);
  tasks.forEach((t) => t.periods.forEach((q) => q.uses.forEach((u) => (resources[u.res].left -= use(u, base(q))))));
  const initLeft = resources.map((r) => r.left);
  // who can use each primary resource (free periods)
  const users: [number, number][][] = resources.map(() => []);
  tasks.forEach((t, ti) => t.periods.forEach((q, pi) => q.fixed === null && q.uses.length && users[q.uses[0].res].push([ti, pi])));
  /** while set: capacity used by these tasks' free hours counts as available (they get re-planned after) */
  let bump: { prio: number; except: Set<number> } | null = null;
  const bumpable = (ti: number) => bump !== null && planned[ti] === 1 && !bump.except.has(ti) && tasks[ti].prio <= bump.prio;
  /** the most a period may hold: with what's free, and with bump also what others' bumpable hours hold */
  const room = (ti: number, pi: number): [number, number] => {
    const q = tasks[ti].periods[pi];
    if (q.fixed !== null) return [q.fixed, q.fixed];
    let free = Infinity;
    let all = Infinity;
    q.uses.forEach((u, k) => {
      const r = resources[u.res];
      let f = Math.max(0, r.left);
      if (k === 0) for (const pl of r.pools) if (pl.elig.has(tasks[ti].b)) f += Math.max(0, pl.left);
      let a = f;
      if (k === 0 && bump) {
        let g = r.left;
        for (const [tj, pj] of users[u.res]) if (bumpable(tj)) g += took[tj][pj].g;
        a = f + Math.max(0, g) - Math.max(0, r.left);
      }
      const b0 = use(u, base(q));
      const most = (fr: number) => (u.cap - b0 <= fr + 1e-9 ? Infinity : u.off + b0 + fr);
      free = Math.min(free, most(f));
      all = Math.min(all, most(a));
    });
    return [Math.min(free, q.hi), Math.min(all, q.hi)];
  };
  /** per quantum taken from others under bump: above any pace or day cost, far below unpaid work */
  const BUMP_PRICE = 50;
  const take = (ti: number, pi: number, x: number) => {
    const q = tasks[ti].periods[pi];
    if (q.fixed !== null) return;
    const tk = took[ti][pi];
    q.uses.forEach((u, k) => {
      const r = resources[u.res];
      let need = use(u, x) - use(u, base(q));
      if (k > 0) {
        tk.extra[k] = need;
        r.left -= need;
        return;
      }
      tk.pools = r.pools.map(() => 0);
      r.pools.forEach((pl, j) => {
        if (need <= 0 || !pl.elig.has(tasks[ti].b)) return;
        const z = Math.min(need, Math.max(0, pl.left));
        pl.left -= z;
        tk.pools[j] = z;
        need -= z;
      });
      tk.g = Math.max(0, need);
      r.left -= tk.g;
    });
  };
  const give = (ti: number, pi: number) => {
    const q = tasks[ti].periods[pi];
    if (q.fixed !== null) return;
    const tk = took[ti][pi];
    q.uses.forEach((u, k) => {
      const r = resources[u.res];
      if (k > 0) {
        r.left += tk.extra[k];
        tk.extra[k] = 0;
        return;
      }
      r.left += tk.g;
      tk.pools.forEach((z, j) => (r.pools[j].left += z));
      tk.g = 0;
      tk.pools = [];
    });
  };
  const commit = (ti: number, plan: Int32Array, cost: number) => {
    const t = tasks[ti];
    t.plan = plan;
    t.cost = cost;
    plan.forEach((x, pi) => take(ti, pi, x));
    planned[ti] = 1;
  };
  const release = (ti: number) => {
    if (!planned[ti]) return;
    tasks[ti].periods.forEach((_, pi) => give(ti, pi));
    planned[ti] = 0;
  };
  /** tasks taken as done for their followers while a chain move re-plans them last */
  const assumeDone = new Uint8Array(tasks.length);
  /** the predecessor's done share at a step, from its current plan (0 if not planned) */
  const doneAt = (g: Gate) => {
    const a = tasks[g.pred];
    if (assumeDone[g.pred]) return 1;
    if (!planned[g.pred]) return 0;
    const st = a.steps.get(g.step)!;
    if (st.need <= 0) return 1;
    let cum = a.before;
    for (let i = 0; i < st.upTo; i++) cum += a.plan[i];
    return g.far ? Math.min(1, cum / st.need) : cum >= st.need - 1e-9 ? 1 : 0;
  };
  const gateCap = (g: Gate) => Math.floor(g.rhs + g.U * doneAt(g) + 1e-9);

  // the DP for one task, inside what the others leave
  let dpCalls = 0;
  const dp = (ti: number): { plan: Int32Array; cost: number } | null => {
    dpCalls++;
    const t = tasks[ti];
    const P = t.periods.length;
    let S = 1;
    if (t.trackC) {
      const sumHi = t.periods.reduce((a, q) => a + (q.fixed ?? (Number.isFinite(q.hi) ? q.hi : 0)), 0);
      const want = t.reset ? Math.max(...t.segs.map((s) => s.R + s.emax)) : Math.max(t.segs[0] ? t.segs[0].R + t.segs[0].emax : 0, t.need - t.before);
      S = Math.max(1, Math.min(sumHi, Math.max(0, want) + t.fixedTotal + t.maxMin) + 1);
    }
    const RC = t.review ? t.review.cap : 0;
    const L = t.lag;
    const LA = L + 1;
    const A = (RC + 1) * LA;
    const N = S * A;
    if (PICK.length < P * N) {
      PICK = new Int16Array(P * N * 2);
      FROM = new Int32Array(P * N * 2);
    }
    // per period: the most it may take (capacity, gates), and the least running total after it (as a predecessor)
    const hiEff = new Int32Array(P);
    const freeAt = new Int32Array(P);
    const loAfter = new Float64Array(P).fill(-Infinity);
    t.periods.forEach((q, i) => {
      if (q.fixed !== null) return;
      const [free, all] = room(ti, i);
      freeAt[i] = Math.floor(Math.min(free, 1e9) + 1e-9);
      let h = Math.min(q.hi, all);
      for (const g of q.gates) h = Math.min(h, gateCap(g));
      hiEff[i] = Math.max(Math.floor(Math.min(h, 1e9) + 1e-9), q.lo);
    });
    for (const sg of t.succGates) {
      if (!planned[sg.succ]) continue;
      const xs = tasks[sg.succ].plan[sg.p];
      if (xs <= sg.gate.rhs + 1e-9) continue;
      const st = t.steps.get(sg.gate.step)!;
      if (st.upTo === 0) continue;
      const need = sg.gate.far ? (st.need * (xs - sg.gate.rhs)) / sg.gate.U : st.need;
      loAfter[st.upTo - 1] = Math.max(loAfter[st.upTo - 1], need - t.before - 1e-9);
    }
    let cur = new Float64Array(N).fill(Infinity);
    let nxt = new Float64Array(N).fill(Infinity);
    cur[L] = 0; // c 0, review 0, no session yet
    let reach = 0; // highest reachable running total
    for (let i = 0; i < P; i++) {
      const q = t.periods[i];
      let opts: number[];
      if (q.fixed !== null) opts = [q.fixed];
      else {
        opts = q.lo <= 0 ? [0] : [];
        if (!q.noSession) for (let x = Math.max(q.lo, q.minQ, 1); x <= hiEff[i]; x++) opts.push(x);
        if (!opts.length) opts = [q.lo];
      }
      const bumped = (x: number) => (bump && q.fixed === null ? BUMP_PRICE * Math.max(0, x - freeAt[i]) : 0);
      const pr = pricesOn && q.fixed === null && q.uses.length ? prices!.get(q.uses[0].res) : undefined;
      const price = pr && !pr.exempt.has(ti) ? pr.price : 0;
      // and a day left with less room than the squeezed work's shortest session is room nobody can use
      const scrap = (x: number) => {
        const left = freeAt[i] - x;
        return price && left > 0 && left < pr!.minQ ? price * left : 0;
      };
      const costs = opts.map((x) => (q.dv ? ABS(x, q.dv) : 0) + (x > 0 && q.y ? q.yCost : 0) + q.xCoef * x + (q.stab ? ABS(x, q.stab) : 0) + (q.gstab ? ABS(x, q.gstab) : 0) + bumped(x) + price * x + scrap(x));
      const adds = t.trackC && (!t.reset || q.seg >= 0);
      const segEnd = t.reset && q.seg >= 0 && t.segs[q.seg].to === i ? t.segs[q.seg] : null;
      const need = i - q.conflictFrom;
      const session = q.y !== null && L > 0;
      nxt.fill(Infinity, 0, Math.min(N, (reach + 1 + (adds ? Math.max(0, ...opts) : 0)) * A));
      let newReach = 0;
      for (let c = 0; c <= reach; c++)
        for (let a = 0; a < A; a++) {
          const from = c * A + a;
          const b0 = cur[from];
          if (b0 === Infinity) continue;
          const r = (a / LA) | 0;
          const lag = a - r * LA;
          for (let k = 0; k < opts.length; k++) {
            const x = opts[k];
            const c2 = adds ? c + x : c;
            if (c2 >= S) break;
            let lag2 = 0;
            if (L > 0) {
              if (session && x > 0) {
                if (lag <= need) continue;
                lag2 = 1;
              } else lag2 = Math.min(L, lag + 1);
            }
            const r2 = q.rev > 0 ? Math.min(RC, r + Math.min(x, q.rev)) : r;
            let v = b0 + costs[k];
            let cc = c2;
            if (segEnd) {
              v += tierCost(segEnd, c2);
              cc = 0;
            }
            const to = cc * A + r2 * LA + lag2;
            if (v < nxt[to]) {
              nxt[to] = v;
              PICK[i * N + to] = x;
              FROM[i * N + to] = from;
              if (cc > newReach) newReach = cc;
            }
          }
        }
      if (q.weekEnd.length || loAfter[i] > -Infinity)
        for (let c = 0; c <= newReach; c++)
          for (let a = 0; a < A; a++) {
            const at = c * A + a;
            if (nxt[at] === Infinity) continue;
            if (c < loAfter[i]) {
              nxt[at] = Infinity;
              continue;
            }
            for (const we of q.weekEnd) nxt[at] += ABS(c, we);
          }
      [cur, nxt] = [nxt, cur];
      reach = newReach;
    }
    let best = -1;
    let bestV = Infinity;
    for (let c = 0; c <= reach; c++)
      for (let a = 0; a < A; a++) {
        const at = c * A + a;
        if (cur[at] === Infinity) continue;
        let v = cur[at];
        if (!t.reset && t.segs.length) v += tierCost(t.segs[0], c);
        if (t.review) v += t.review.w * Math.max(0, t.review.R - ((a / LA) | 0));
        if (v < bestV) {
          bestV = v;
          best = at;
        }
      }
    if (best < 0) return null;
    const plan = new Int32Array(P);
    for (let i = P - 1, at = best; i >= 0; i--) {
      plan[i] = PICK[i * N + at];
      at = FROM[i * N + at];
    }
    return { plan, cost: planCost(t, plan) };
  };
  const replan = (ti: number) => {
    const r = dp(ti);
    if (!r && TRACE) console.log(`    no plan for b${tasks[ti].b}${bump ? " (bump)" : ""}`);
    if (!r) return false;
    commit(ti, r.plan, r.cost);
    return true;
  };

  /** the start's plan for a task, if it still fits: bounds, minimum sessions, spread, capacity, gates */
  const keepStart = (ti: number) => {
    const t = tasks[ti];
    const plan = new Int32Array(t.periods.length);
    let last = -Infinity;
    for (let i = 0; i < t.periods.length; i++) {
      const q = t.periods[i];
      const x = o.start![q.v];
      if (x === undefined) return false;
      let xi = Math.round(x);
      if (q.fixed !== null) {
        if (xi !== q.fixed) return false;
      } else {
        // an edit that took room away (a day off, a lower cap) trims the day; the descent after puts it back elsewhere
        xi = Math.min(xi, q.hi, Math.floor(room(ti, i)[0] + 1e-9));
        if (xi > 0 && xi < q.minQ) xi = 0;
        if (xi < q.lo) return false;
        if (xi > 0 && (xi < Math.max(q.lo, q.minQ) || q.noSession)) return false;
        for (const g of q.gates) if (xi > gateCap(g)) return false;
        if (xi > 0 && q.y) {
          if (last >= q.conflictFrom) return false;
          last = i;
        }
      }
      plan[i] = xi;
    }
    // the running total a prerequisite's planned followers need is checked by the DP, not here: followers come after
    commit(ti, plan, planCost(t, plan));
    return true;
  };
  // 1. construct: by priority, then the earliest last day; each task after its prerequisites
  ts = now();
  const byPrio = [...tasks.keys()].sort((a, b) => tasks[b].prio - tasks[a].prio || tasks[a].last - tasks[b].last);
  const seen = new Uint8Array(tasks.length);
  const preds = tasks.map(() => new Set<number>());
  tasks.forEach((t, ti) => t.periods.forEach((q) => q.gates.forEach((g) => preds[ti].add(g.pred))));
  const succs = tasks.map((t) => [...new Set(t.succGates.map((s) => s.succ))]);
  /** each task's open days */
  const open = tasks.map((t) => t.periods.reduce((a, q) => a + (q.fixed === null && q.hi > 0 ? 1 : 0), 0));
  const seq: number[] = [];
  const visit = (ti: number) => {
    if (seen[ti]) return;
    seen[ti] = 1;
    for (const a of preds[ti]) visit(a);
    seq.push(ti);
  };
  byPrio.forEach(visit);
  const rank = new Map(seq.map((ti, i) => [ti, i]));
  let kept0 = 0;
  for (const ti of seq) {
    if (o.start && keepStart(ti)) {
      kept0++;
      continue;
    }
    if (!replan(ti)) throw new Unsupported(`no plan for task b${tasks[ti].b}`);
  }
  mark("construct", ts);
  pricesOn = false;
  if (o.start) phases.startKept = kept0;
  const sum = () => tasks.reduce((a, t) => a + t.cost, 0);
  let total = sum();

  // a move changes any number of tasks; it's kept only if the total drops and no resource is overdrawn
  const snap = () => ({
    plans: tasks.map((t) => t.plan),
    costs: tasks.map((t) => t.cost),
    took: took.map((a) => a.map((x) => ({ g: x.g, pools: x.pools.slice(), extra: x.extra.slice() }))),
    res: resources.map((r) => ({ left: r.left, pools: r.pools.map((p) => p.left) })),
    planned: planned.slice(),
  });
  const restore = (s: ReturnType<typeof snap>) => {
    tasks.forEach((t, i) => ((t.plan = s.plans[i]), (t.cost = s.costs[i])));
    took = s.took;
    resources.forEach((r, i) => ((r.left = s.res[i].left), r.pools.forEach((p, k) => (p.left = s.res[i].pools[k]))));
    planned = s.planned;
  };
  const sound = () => resources.every((r, i) => r.left >= Math.min(0, initLeft[i]) - 1e-9);
  let moves = 0;
  let kept = 0;
  const trial = (fn: () => boolean, label = "") => {
    moves++;
    const s = snap();
    const ok = fn();
    const after = sum();
    if (TRACE) console.log(`  ${label}: ok ${ok} ${total.toFixed(1)} -> ${after.toFixed(1)} sound ${sound()} planned ${planned.every((x) => x === 1)}: ${tasks.flatMap((t, i) => (Math.abs(t.cost - s.costs[i]) > 1e-6 ? [`b${t.b} ${s.costs[i].toFixed(0)}->${t.cost.toFixed(0)}`] : [])).join(", ")}`);
    if (ok && after < total - 1e-6 && planned.every((x) => x === 1) && sound()) {
      total = after;
      kept++;
      return true;
    }
    restore(s);
    return false;
  };
  /** release two tasks and re-plan the squeezed one (or the prerequisite) first; keep if their sum drops */
  const pairSwap = (a: number, s: number) => {
    const old = [a, s].map((ti) => ({ plan: tasks[ti].plan, cost: tasks[ti].cost }));
    const before = old[0].cost + old[1].cost;
    release(a);
    release(s);
    const first = preds[s].has(a) ? a : s;
    const second = first === a ? s : a;
    const r1 = dp(first);
    if (r1) commit(first, r1.plan, r1.cost);
    const r2 = r1 ? dp(second) : null;
    if (r1 && r2 && r1.cost + r2.cost < before - 1e-6) {
      commit(second, r2.plan, r2.cost);
      return true;
    }
    if (r1) release(first);
    commit(a, old[0].plan, old[0].cost);
    commit(s, old[1].plan, old[1].cost);
    return false;
  };
  const rivalsOf = (s: number) => {
    const days = new Set(tasks[s].periods.filter((q) => q.fixed === null && q.hi > 0 && q.uses.length).map((q) => q.uses[0].res));
    const out = new Set<number>(preds[s]);
    for (const ri of days) for (const [tj, pj] of users[ri]) if (tj !== s && tasks[tj].plan[pj] > 0) out.add(tj);
    return out;
  };
  const unpaid = (ti: number) => {
    const t = tasks[ti];
    if (t.review) {
      let r = 0;
      t.periods.forEach((q, i) => q.rev > 0 && (r += Math.min(t.plan[i], q.rev)));
      if (r < t.review.R - 1e-9) return true;
    }
    return t.segs.some((sg) => {
      let c = 0;
      for (let i = sg.from; i <= sg.to; i++) c += t.plan[i];
      return c < sg.R - 1e-9 || c > sg.R + sg.emax + 1e-9;
    });
  };
  const repair = (scope: Iterable<number>, protect: Set<number> = new Set()) => {
    let any = false;
    for (const s of scope) {
      if (!unpaid(s)) continue;
      for (const a of rivalsOf(s)) {
        if (late() || !unpaid(s)) break;
        if (protect.has(a)) continue;
        if (pairSwap(a, s)) any = true;
      }
    }
    return any;
  };
  /** re-plan, in dependency order, every task bump moved capacity from */
  const settle = (protect: Set<number>, depth = 0): boolean => {
    const over = new Set(resources.flatMap((r, i) => (r.left < Math.min(0, initLeft[i]) - 1e-9 ? [i] : [])));
    if (!over.size) return true;
    // per overdrawn day, only as many as cover it: work nothing waits on first, then the work with the most days
    // to go elsewhere, then the least important
    const victims = new Set<number>();
    for (const ri of over) {
      let short = Math.min(0, initLeft[ri]) - resources[ri].left;
      for (const [tj, pj] of users[ri]) if (victims.has(tj)) short -= took[tj][pj].g;
      const cands = users[ri]
        .filter(([tj, pj]) => !protect.has(tj) && !victims.has(tj) && took[tj][pj].g > 0)
        .sort(([a, pa], [b, pb]) => (succs[a].length ? 1 : 0) - (succs[b].length ? 1 : 0) || open[b] - open[a] || tasks[a].prio - tasks[b].prio || took[b][pb].g - took[a][pa].g);
      for (const [tj, pj] of cands) {
        if (short <= 1e-9) break;
        victims.add(tj);
        short -= took[tj][pj].g;
      }
    }
    // with whatever waits on them: a prerequisite moved later must not strand its followers
    const down = (ti: number) => {
      for (const s of succs[ti])
        if (!victims.has(s) && !protect.has(s)) {
          victims.add(s);
          down(s);
        }
    };
    [...victims].forEach(down);
    const order = seq.filter((ti) => victims.has(ti));
    const shortBefore = new Set(seq.filter(unpaid));
    const was = TRACE ? order.map((ti) => tasks[ti].cost) : [];
    order.forEach(release);
    if (!order.every(replan)) return false;
    repair(order, protect);
    if (TRACE) console.log(`    settle ${depth}: ${over.size} over, ${order.map((ti, k) => `b${tasks[ti].b} ${was[k].toFixed(0)}->${tasks[ti].cost.toFixed(0)}`).join(", ")}`);
    // work now short (a victim, or what repair moved the shortfall to) may in turn take room from
    // no-more-important work, one level down
    if (depth < 1)
      for (const v of seq) {
        if (protect.has(v) || shortBefore.has(v) || !unpaid(v) || late()) continue;
        const p2 = new Set([...protect, v]);
        bump = { prio: tasks[v].prio, except: p2 };
        release(v);
        const ok = replan(v);
        bump = null;
        if (!ok || !settle(p2, depth + 1)) return false;
      }
    return true;
  };

  // 2. coordinate descent: each task alone, everyone else fixed
  ts = now();
  const descent = () => {
    let gain = 0;
    for (const ti of seq) {
      const old = { plan: tasks[ti].plan, cost: tasks[ti].cost };
      release(ti);
      const r = dp(ti);
      if (r && r.cost < old.cost - 1e-6) {
        gain += old.cost - r.cost;
        commit(ti, r.plan, r.cost);
      } else commit(ti, old.plan, old.cost);
    }
    total = sum();
    return gain;
  };
  let rounds = 0;
  for (; rounds < (o.rounds ?? 20); rounds++) if (descent() < 1e-6 || late()) break;
  mark("descent", ts);

  // 3. moves on groups of tasks
  ts = now();
  /** a task (or group) planned with the capacity of no-more-important work open to it; that work re-planned after */
  const bumpPlan = (group: number[], fn: () => boolean, anyone = false) => {
    const protect = new Set(group);
    bump = { prio: anyone ? Infinity : Math.max(...group.map((ti) => tasks[ti].prio)), except: protect };
    const ok = fn();
    bump = null;
    return ok && settle(protect);
  };
  /** a prerequisite chain: ancestors, the task, followers; followers first, each unplanned member counting as done */
  const chainOf = (root: number) => {
    const inG = new Set<number>([root]);
    const up = (ti: number) => {
      for (const a of preds[ti])
        if (!inG.has(a) && inG.size < 32) {
          inG.add(a);
          up(a);
        }
    };
    const down = (ti: number) => {
      for (const s of succs[ti])
        if (!inG.has(s) && inG.size < 32) {
          inG.add(s);
          down(s);
        }
    };
    up(root);
    down(root);
    return [...inG].sort((a, b) => rank.get(b)! - rank.get(a)!);
  };
  const planBackward = (group: number[]) => {
    group.forEach(release);
    group.forEach((ti) => (assumeDone[ti] = 1));
    let ok = true;
    for (const ti of group) {
      assumeDone[ti] = 0;
      if (!replan(ti)) {
        ok = false;
        break;
      }
    }
    group.forEach((ti) => (assumeDone[ti] = 0));
    return ok;
  };
  if (o.pairs !== false)
    for (let pass = 0; pass < 3 && !late(); pass++) {
      let any = false;
      // unpaid work: each task using its open days, released with it and re-planned after it
      if (repair(seq)) any = true;
      // unpaid work: take room from less important work
      for (const s of seq) {
        if (late()) break;
        if (!unpaid(s)) continue;
        if (trial(() => bumpPlan([s], () => (release(s), replan(s))), `bump b${tasks[s].b}`)) any = true;
        // or from more important work that can go elsewhere: kept only if nothing ends up worse off overall
        else if (trial(() => bumpPlan([s], () => (release(s), replan(s)), true), `bump any b${tasks[s].b}`)) any = true;
      }
      // prerequisite chains, with and without taking room
      for (const ti of seq) {
        if (late()) break;
        if (!succs[ti].length) continue;
        const g = chainOf(ti);
        if (!g.some(unpaid)) continue;
        if (trial(() => planBackward(g), `chain b${tasks[ti].b}`)) any = true;
        else if (trial(() => bumpPlan(g, () => planBackward(g)), `bump chain b${tasks[ti].b}`)) any = true;
      }
      if (!any) break;
      descent();
    }
  mark("moves", ts);
  Object.assign(phases, { dpCalls, moves, kept, rounds });

  // every column: the plan, its switches, commute shares, parts, running totals and the objective's slacks
  const values: Record<string, number> = {};
  tasks.forEach((t, ti) =>
    t.periods.forEach((q, i) => {
      const x = t.plan[i];
      values[q.v] = x;
      if (q.y) values[q.y] = x > 0 ? 1 : 0;
      const tk = took[ti][i];
      if (q.fixed === null && q.uses.length) resources[q.uses[0].res].pools.forEach((pl, j) => (tk.pools[j] ?? 0) > 0 && (values[pl.z.replace("{b}", String(t.b))] = tk.pools[j]));
    }),
  );
  for (const t of tasks)
    for (const pt of t.parts) {
      let left = t.plan[pt.p] - t.periods[pt.p].lo;
      for (const { v, cap } of pt.vars) {
        const z = Math.max(0, Math.min(cap, left));
        values[v] = z;
        left -= z;
      }
    }
  // where unpaid work with open days was squeezed: its open days' resources
  const pressure = new Map<number, { price: number; exempt: Set<number>; minQ: number }>();
  tasks.forEach((t, ti) => {
    if (!unpaid(ti) || !t.segs.length) return;
    const sw = Math.max(...t.segs.map((s) => s.sw));
    for (const q of t.periods) {
      if (q.fixed !== null || q.hi <= 0 || !q.uses.length) continue;
      const e = pressure.get(q.uses[0].res) ?? { price: 0, exempt: new Set<number>(), minQ: Infinity };
      e.price = Math.max(e.price, 0.5 * sw);
      e.minQ = Math.min(e.minQ, Math.max(q.minQ, q.lo));
      e.exempt.add(ti);
      pressure.set(q.uses[0].res, e);
    }
  });
  return { values, cost: total, pressure };
}

/**
 * The rest of a plan's columns from its x (and xr, xo, z): running totals and "done" switches of after-links,
 * review parts, and every slack the objective prices, each at its least cost. Fills `values` in place.
 */
export function completeValues(ir: ModelIR, values: Record<string, number>) {
  const { hi, bins } = index(ir);
  const val = (v: string) => values[v] ?? 0;
  for (const b of ir.bounds) if (b.v.startsWith("xr_")) values[b.v] = Math.max(b.lo, Math.min(val(`x_${b.v.slice(3)}`), b.hi));
  const need = new Map<string, number>();
  for (const r of ir.rows) if (fam(r.name) === "dn") need.set(r.terms[0][1], -r.terms[1][0]);
  const sumKnown = (ts: Term[], known: (v: string) => boolean) => ts.reduce((a, [c, v]) => (known(v) ? a + c * val(v) : a), 0);
  const isX = (v: string) => v.startsWith("x_") || v.startsWith("xr_");
  for (const r of ir.rows) {
    const f = fam(r.name);
    if (f === "cu0" || f === "cu") {
      // cu = rhs + Σ x (+ the previous cu)
      values[r.terms[0][1]] = r.rhs - sumKnown(r.terms.slice(1), () => true);
      const cu = r.terms[0][1];
      const dn = `dn${cu.slice(2)}`;
      const n = need.get(cu) ?? 0;
      const c = values[cu];
      values[dn] = n <= 0 ? 1 : bins.has(dn) ? (c >= n - 1e-9 ? 1 : 0) : Math.min(1, Math.max(0, c / n));
    } else if (f === "dv" || f === "sb" || f === "pc") {
      const d = sumKnown(r.terms, isX) - r.rhs;
      const up = r.terms.find(([c, v]) => c === -1 && !isX(v))![1];
      const down = r.terms.find(([c, v]) => c === 1 && !isX(v))![1];
      values[up] = Math.max(0, d);
      values[down] = Math.max(0, -d);
    } else if ((f === "dm" && !r.name.endsWith("_r")) || f === "dw") {
      const D = r.rhs - sumKnown(r.terms, isX);
      const col = (pre: string) => r.terms.find(([, v]) => v.startsWith(pre))?.[1];
      const [s, k, o, e] = ["s_", "k_", "o_", "e_"].map(col);
      if (D >= 0) {
        const kk = k ? Math.min(D, hi.get(k) ?? 0) : 0;
        if (k) values[k] = kk;
        if (s) values[s] = D - kk;
      } else {
        const ee = e ? Math.min(-D, hi.get(e) ?? 0) : 0;
        if (e) values[e] = ee;
        if (o) values[o] = -D - ee;
      }
    } else if (f === "rv") {
      const r0 = r.terms.find(([, v]) => v.startsWith("r_"))?.[1];
      if (r0) values[r0] = Math.max(0, r.rhs - sumKnown(r.terms, isX));
    }
  }
  return values;
}

/** The objective's value for these columns (missing ones count as 0). */
export function objectiveValue(ir: ModelIR, values: Record<string, number>): number {
  return ir.obj.reduce((a, [c, v]) => a + c * (values[v] ?? 0), 0);
}

/**
 * Every row, bound and whole-number column these values break (empty: a plan the MIP accepts). Values are
 * completed first (completeValues). Missing columns count as 0.
 */
export function checkModel(ir: ModelIR, values: Record<string, number>, tol = 1e-6): string[] {
  completeValues(ir, values);
  const bad: string[] = [];
  const val = (v: string) => values[v] ?? 0;
  for (const r of ir.rows) {
    const lhs = r.terms.reduce((a, [c, v]) => a + c * val(v), 0);
    const t = tol * Math.max(1, Math.abs(r.rhs));
    const ok = r.op === "<=" ? lhs <= r.rhs + t : r.op === ">=" ? lhs >= r.rhs - t : Math.abs(lhs - r.rhs) <= t;
    if (!ok && r.name !== "dummy") bad.push(`${r.name}: ${lhs} ${r.op} ${r.rhs}`);
  }
  const bounded = new Set<string>();
  for (const b of ir.bounds) {
    bounded.add(b.v);
    const x = val(b.v);
    if (x < b.lo - tol || x > b.hi + tol) bad.push(`${b.v} = ${x} outside ${b.lo}..${b.hi}`);
  }
  for (const [v, x] of Object.entries(values)) if (!bounded.has(v) && x < -tol) bad.push(`${v} = ${x} < 0`);
  for (const v of ir.ints) if (Math.abs(val(v) - Math.round(val(v))) > tol) bad.push(`${v} = ${val(v)} not whole`);
  for (const v of ir.bins) if (val(v) !== 0 && val(v) !== 1) bad.push(`${v} = ${val(v)} not 0/1`);
  return bad;
}
