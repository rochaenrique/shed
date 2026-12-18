// A plan without the MIP solver (planning/speed/README.md, "The heuristic"). It reads the model
// buildModel wrote (the LP text), so it prices plans exactly as the MIP does, and exploits the
// structure the MIP hides: once the other tasks' hours are known, a task's whole share of the
// objective (pace per day, the weekly pace rows, its day-used switches, minimum sessions, stability,
// shortfall / shrink / overshoot of its demand, after-links) depends only on its own hours per day.
// So each task is planned exactly by a dynamic program over its days, with the cumulative quanta
// as the state, inside the capacity the others leave. Then:
//   1. construct: tasks in priority, deadline and dependency order, each planned by its DP;
//   2. coordinate descent: re-plan each task alone with everyone else fixed (never worse);
//   3. pair moves: release two tasks that compete (one left short, one using its days; or an
//      after-link), re-plan them in the other order, keep it if the sum is lower.
// The objective is separable by task (capacity, pools and after-links carry no cost), so the sum of
// the DP costs is the MIP's objective for that plan, up to far cells' continuous hours.
import { parseLP, type ParsedLP } from "./parse";

interface Gate {
  pred: number; // task index
  step: string; // the dn column
  U: number;
  rhs: number;
  far: boolean;
}
interface Period {
  v: string;
  day: number;
  res: number; // resource: near day d -> its cap row; far cell -> its capc row
  fixed: number | null;
  lo: number;
  hi: number;
  minQ: number;
  y: string | null;
  yCost: number;
  dvW: number;
  t: number;
  xCoef: number;
  stab: { acc: number; w: number } | null;
  weekEnd: { T: number; w: number }[];
  gates: Gate[];
}
interface Step {
  name: string;
  upTo: number; // how many of the predecessor's periods it sums
  far: boolean;
}
interface Task {
  b: number;
  periods: Period[];
  demand: { R: number; sw: number; kmax: number; kw: number; emax: number; ow: number } | null;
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
}
interface Resource {
  g: number; // general residual (quanta)
  pools: { left: number; elig: Set<number> }[]; // by task index
}

export interface HeurResult {
  values: Record<string, number>; // x, y, near dn: the integers of the MIP (and far x)
  cost: number; // the heuristic's own objective (exact for near days)
  ms: number;
  phases: Record<string, number>;
  rounds: number;
}

export interface HeurOptions {
  rounds?: number;
  pairs?: boolean;
  /** stop improving after this many ms (construct always runs) */
  budgetMs?: number;
  /** the last plan, by column: each task keeps it where it still fits, else is planned afresh */
  start?: Record<string, number>;
  /** false: no second, priced construct */
  prices?: boolean;
}

export function buildTasks(p: ParsedLP) {
  const tasks: Task[] = [];
  const taskOf = new Map<number, number>(); // bucket -> task index
  const periodOf = new Map<string, { t: number; p: number }>();
  const resources: Resource[] = [];
  const resOf = new Map<string, number>(); // x column -> resource
  // tasks: one per demand row dm_<b>; x columns of buckets without one (elastic) get their own task
  const xsOfBucket = new Map<number, string[]>();
  for (const v of new Set([...p.lo.keys(), ...p.obj.keys()])) {
    const m = /^x_(\d+)_(c?\d+)$/.exec(v);
    if (m) xsOfBucket.set(Number(m[1]), [...(xsOfBucket.get(Number(m[1])) ?? []), v]);
  }
  for (const row of p.rows) {
    const m = /^(cap|capc)_(\d+)$/.exec(row.name);
    if (!m) continue;
    const r = resources.length;
    resources.push({ g: row.rhs, pools: [] });
    for (const [, v] of row.terms) if (v.startsWith("x_")) resOf.set(v, r);
    if (m[1] === "cap") {
      // pools of this day: pl_<d>_<k>
      for (let k = 0; ; k++) {
        const pl = p.byName.get(`pl_${m[2]}_${k}`);
        if (!pl) break;
        resources[r].pools.push({ left: pl.rhs, elig: new Set(pl.terms.map(([, z]) => Number(z.split("_")[1]))) });
      }
    }
  }
  const dayOf = (v: string, cellFirst: Map<string, number>) => {
    const s = v.split("_")[2];
    return s.startsWith("c") ? cellFirst.get(v) ?? 1e6 + Number(s.slice(1)) : Number(s);
  };
  // far cells' first day, from the dn step names in gt rows if any; else their order after near days
  const cellFirst = new Map<string, number>();
  for (const [b, xs] of xsOfBucket) {
    const dm = p.byName.get(`dm_${b}`);
    const ti = tasks.length;
    taskOf.set(b, ti);
    const periods: Period[] = xs
      .map((v) => {
        const lo = p.lo.get(v) ?? 0;
        const hi = p.hi.get(v) ?? Infinity;
        const d = v.split("_")[2];
        const y = p.bins.has(`y_${b}_${d}`) ? `y_${b}_${d}` : null;
        const ms = p.byName.get(`ms_${b}_${d}`);
        const dv = p.byName.get(`dv_${b}_${d}`);
        const sb = p.byName.get(`sb_${b}_${d}`);
        return {
          v,
          day: dayOf(v, cellFirst),
          res: resOf.get(v) ?? -1,
          fixed: lo === hi ? lo : null,
          lo,
          hi: y ? Math.min(hi, -(p.byName.get(`mx_${b}_${d}`)?.terms.find(([, n]) => n === y)?.[0] ?? -hi)) : hi,
          minQ: ms ? -(ms.terms.find(([, n]) => n === y)?.[0] ?? -1) : 1,
          y,
          yCost: y ? (p.obj.get(y) ?? 0) : 0,
          dvW: dv ? (p.obj.get(`u_${b}_${d}`) ?? 0) : 0,
          t: dv ? dv.rhs : 0,
          xCoef: p.obj.get(v) ?? 0,
          stab: sb ? { acc: sb.rhs, w: p.obj.get(`su_${b}_${d}`) ?? 0 } : null,
          weekEnd: [],
          gates: [],
        } satisfies Period;
      })
      .sort((a, c) => a.day - c.day);
    periods.forEach((q, i) => periodOf.set(q.v, { t: ti, p: i }));
    let demand: Task["demand"] = null;
    if (dm) {
      const coef = (pre: string) => dm.terms.find(([, n]) => n === `${pre}_${b}`);
      demand = {
        R: dm.rhs,
        sw: p.obj.get(`s_${b}`) ?? 0,
        kmax: coef("k") ? (p.hi.get(`k_${b}`) ?? 0) : 0,
        kw: p.obj.get(`k_${b}`) ?? 0,
        emax: coef("e") ? (p.hi.get(`e_${b}`) ?? 0) : 0,
        ow: p.obj.get(`o_${b}`) ?? 0,
      };
    }
    const fixedTotal = periods.reduce((a, q) => a + (q.fixed ?? 0), 0);
    tasks.push({
      b,
      periods,
      demand,
      need: 0,
      before: 0,
      steps: new Map(),
      succGates: [],
      fixedTotal,
      maxMin: periods.reduce((a, q) => Math.max(a, q.minQ), 1),
      plan: new Int32Array(periods.length),
      cost: Infinity,
      prio: demand ? Math.max(demand.sw, demand.kw) : 0,
      last: periods.filter((q) => q.fixed === null && q.hi > 0).reduce((a, q) => Math.max(a, q.day), -1),
    });
  }
  // weekly pace rows: pc_<b>_<d> sums a prefix of the task's periods
  for (const row of p.rows) {
    if (!row.name.startsWith("pc_")) continue;
    const b = Number(row.name.split("_")[1]);
    const t = tasks[taskOf.get(b)!];
    const idx = row.terms.filter(([, v]) => v.startsWith("x_")).map(([, v]) => periodOf.get(v)!.p);
    const end = Math.max(...idx);
    if (idx.length !== end + 1) throw new Error(`${row.name}: not a prefix`);
    const pu = row.terms.find(([, v]) => v.startsWith("pu_"))![1];
    t.periods[end].weekEnd.push({ T: row.rhs, w: p.obj.get(pu) ?? 0 });
  }
  // after-links: cu0_<a>, cu_<a>_<s>_r, dn_<a>_<s>_r, gt_<s>_<d>_<a>
  for (const row of p.rows) {
    let m: RegExpExecArray | null;
    if ((m = /^cu0_(\d+)$/.exec(row.name))) {
      const t = tasks[taskOf.get(Number(m[1]))!];
      t.before = row.rhs;
    }
  }
  for (const row of p.rows) {
    let m: RegExpExecArray | null;
    if ((m = /^dn_(\d+)_(\d+)_r$/.exec(row.name))) {
      const t = tasks[taskOf.get(Number(m[1]))!];
      const dn = `dn_${m[1]}_${m[2]}`;
      t.need = -(row.terms.find(([, v]) => v === dn)?.[0] ?? 0);
      // the x columns summed up to this step: cu0 and the cu_r rows up to it
      const cu = `cu_${m[1]}_${m[2]}`;
      const upTo = (name: string): number => {
        const r0 = p.byName.get(`cu0_${m![1]}`)!;
        if (r0.terms.some(([, v]) => v === name)) return idxMax(r0.terms);
        const r = p.byName.get(`${name}_r`)!;
        const prev = r.terms.find(([c, v]) => v.startsWith("cu_") && c < 0)![1];
        return Math.max(upTo(prev), idxMax(r.terms));
      };
      const idxMax = (ts: [number, string][]) => ts.filter(([, v]) => v.startsWith("x_")).reduce((a, [, v]) => Math.max(a, periodOf.get(v)!.p + 1), 0);
      t.steps.set(dn, { name: dn, upTo: upTo(cu), far: !p.bins.has(dn) });
    }
  }
  for (const row of p.rows) {
    if (!row.name.startsWith("gt_")) continue;
    const xv = row.terms.find(([, v]) => v.startsWith("x_"))![1];
    const [c, dn] = row.terms.find(([, v]) => v.startsWith("dn_"))!;
    const pred = taskOf.get(Number(dn.split("_")[1]))!;
    const at = periodOf.get(xv)!;
    const g: Gate = { pred, step: dn, U: -c, rhs: row.rhs, far: !p.bins.has(dn) };
    tasks[at.t].periods[at.p].gates.push(g);
    tasks[pred].succGates.push({ succ: at.t, p: at.p, gate: g });
  }
  return { tasks, resources, taskOf };
}

const TRACE = process.env.HEUR_TRACE ? Number(process.env.HEUR_TRACE) : null;

export function heuristic(lp: string, o: HeurOptions = {}): HeurResult {
  const t0 = performance.now();
  const phases: Record<string, number> = {};
  const mark = (k: string, from: number) => (phases[k] = (phases[k] ?? 0) + performance.now() - from);
  let ts = performance.now();
  const parsed = parseLP(lp);
  mark("parse", ts);
  ts = performance.now();
  const { tasks, resources } = buildTasks(parsed);
  mark("structure", ts);
  // congestion prices: when the first pass leaves work unpaid that had open days, the construct is run
  // again with those days priced for everyone else (half the unpaid work's cost per quarter hour), so
  // flexible work goes elsewhere first; descent and moves then use the true costs. The better plan wins.
  const pristine = resources.map((r) => ({ g: r.g, pools: r.pools.map((pl) => ({ left: pl.left, elig: pl.elig })) }));
  const fresh = () => pristine.map((r) => ({ g: r.g, pools: r.pools.map((pl) => ({ left: pl.left, elig: pl.elig })) }));
  const first = run(tasks, fresh(), o, null, t0, phases);
  let best = first;
  if (o.prices !== false && first.pressure.size && performance.now() - t0 < (o.budgetMs ?? Infinity)) {
    const second = run(tasks, fresh(), o, first.pressure, t0, phases);
    if (second.cost < first.cost - 1e-6) best = second;
    phases.priced = second.cost < first.cost - 1e-6 ? 1 : 0;
  }
  return { values: best.values, cost: best.cost, ms: performance.now() - t0, phases, rounds: best.rounds };
}

function run(tasks: Task[], resources: Resource[], o: HeurOptions, prices: Map<number, { price: number; exempt: Set<number> }> | null, t0: number, phases: Record<string, number>) {
  const mark = (k: string, from: number) => (phases[k] = (phases[k] ?? 0) + performance.now() - from);
  let ts = performance.now();
  for (const t of tasks) {
    t.plan = new Int32Array(t.periods.length);
    t.cost = Infinity;
  }
  let pricesOn = prices !== null;
  const budget = o.budgetMs ?? Infinity;
  const late = () => performance.now() - t0 > budget;

  // what each task took from each resource: from pools by k, and from the general part
  let took = tasks.map((t) => t.periods.map(() => ({ g: 0, pools: [] as number[] })));
  const reserved = tasks.map((t) => t.periods.map((q) => (q.fixed === null ? q.lo : 0)));
  let planned = new Uint8Array(tasks.length);
  // fixed hours and floors first: they're in the plan whatever happens
  tasks.forEach((t, ti) =>
    t.periods.forEach((q, i) => {
      if (q.res >= 0) resources[q.res].g -= q.fixed ?? reserved[ti][i];
    }),
  );
  const initG = resources.map((r) => r.g);
  // who can use each resource (free periods)
  const users: [number, number][][] = resources.map(() => []);
  tasks.forEach((t, ti) => t.periods.forEach((q, pi) => q.fixed === null && q.res >= 0 && users[q.res].push([ti, pi])));
  /** while set: capacity used by these tasks' free hours counts as available (they get re-planned after) */
  let bump: { prio: number; except: Set<number> } | null = null;
  const bumpable = (ti: number) => bump !== null && planned[ti] === 1 && !bump.except.has(ti) && tasks[ti].prio <= bump.prio;
  /** room for a task on a period: what's free, and with bump also what others' bumpable hours hold */
  const room = (ti: number, pi: number): [number, number] => {
    const q = tasks[ti].periods[pi];
    if (q.res < 0) return [q.hi, q.hi];
    const r = resources[q.res];
    let free = Math.max(0, r.g) + reserved[ti][pi];
    for (const pl of r.pools) if (pl.elig.has(tasks[ti].b)) free += Math.max(0, pl.left);
    if (!bump) return [free, free];
    let g = r.g;
    for (const [tj, pj] of users[q.res]) if (bumpable(tj)) g += took[tj][pj].g;
    return [free, free + Math.max(0, g) - Math.max(0, r.g)];
  };
  /** per quantum taken from others under bump: above any pace or day cost, far below unpaid work */
  const BUMP_PRICE = 50;
  const take = (ti: number, pi: number, x: number) => {
    const q = tasks[ti].periods[pi];
    if (q.fixed !== null || q.res < 0) return;
    const r = resources[q.res];
    let need = x - reserved[ti][pi];
    const tk = took[ti][pi];
    tk.pools = r.pools.map(() => 0);
    r.pools.forEach((pl, k) => {
      if (need <= 0 || !pl.elig.has(tasks[ti].b)) return;
      const z = Math.min(need, Math.max(0, pl.left));
      pl.left -= z;
      tk.pools[k] = z;
      need -= z;
    });
    tk.g = Math.max(0, need);
    r.g -= tk.g;
  };
  const give = (ti: number, pi: number) => {
    const q = tasks[ti].periods[pi];
    if (q.fixed !== null || q.res < 0) return;
    const r = resources[q.res];
    const tk = took[ti][pi];
    r.g += tk.g;
    tk.pools.forEach((z, k) => (r.pools[k].left += z));
    tk.g = 0;
    tk.pools = [];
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
    let cum = a.before;
    for (let i = 0; i < st.upTo; i++) cum += a.plan[i];
    if (a.need <= 0) return 1;
    return g.far ? Math.min(1, cum / a.need) : cum >= a.need - 1e-9 ? 1 : 0;
  };

  /** a task's share of the objective for a plan (what the DP minimises, without bump prices) */
  const planCost = (t: Task, plan: Int32Array) => {
    let v = 0;
    let c = 0;
    t.periods.forEach((q, i) => {
      const x = plan[i];
      c += x;
      if (q.fixed === null) v += q.dvW * Math.abs(x - q.t) + (x > 0 && q.y ? q.yCost : 0) + q.xCoef * x + (q.stab ? q.stab.w * Math.abs(x - q.stab.acc) : 0);
      for (const w of q.weekEnd) v += w.w * Math.abs(c - w.T);
    });
    if (t.demand) {
      const d = t.demand;
      if (c <= d.R) {
        const k = Math.min(d.R - c, d.kmax);
        v += k * d.kw + (d.R - c - k) * d.sw;
      } else v += Math.max(0, c - d.R - d.emax) * d.ow;
    }
    return v;
  };
  // the DP for one task, inside what the others leave
  let dpCalls = 0;
  const dp = (ti: number): { plan: Int32Array; cost: number } | null => {
    dpCalls++;
    const t = tasks[ti];
    const P = t.periods.length;
    const R = t.demand?.R ?? 0;
    const sumHi = t.periods.reduce((a, q) => a + (q.fixed ?? (Number.isFinite(q.hi) ? q.hi : 0)), 0);
    // states: up to the demand and a session over it; pinned hours on top when it must be done before them
    const S = Math.min(sumHi, t.demand ? Math.max(R + t.demand.emax, t.need - t.before) + (t.succGates.length ? t.fixedTotal : 0) + t.maxMin : sumHi) + 1;
    // per period: the most it may take (capacity, gates), and the least cumulative after it (as a predecessor)
    const hiEff = new Int32Array(P);
    const freeAt = new Int32Array(P);
    const loAfter = new Float64Array(P).fill(-Infinity);
    t.periods.forEach((q, i) => {
      if (q.fixed !== null) return;
      const [free, all] = room(ti, i);
      freeAt[i] = Math.floor(free + 1e-9);
      let h = Math.min(q.hi, all);
      for (const g of q.gates) h = Math.min(h, Math.floor(g.rhs + g.U * doneAt(g) + 1e-9));
      hiEff[i] = Math.max(Math.floor(h + 1e-9), q.lo);
    });
    for (const sg of t.succGates) {
      if (!planned[sg.succ]) continue;
      const xs = tasks[sg.succ].plan[sg.p];
      if (xs <= sg.gate.rhs + 1e-9) continue;
      const st = t.steps.get(sg.gate.step)!;
      if (st.upTo === 0) continue;
      const need = sg.gate.far ? (t.need * (xs - sg.gate.rhs)) / sg.gate.U : t.need;
      loAfter[st.upTo - 1] = Math.max(loAfter[st.upTo - 1], need - t.before - 1e-9);
    }
    let cur = new Float64Array(S).fill(Infinity);
    let nxt = new Float64Array(S);
    cur[0] = 0;
    const choice = new Int16Array(P * S);
    let reach = 0; // highest reachable state
    for (let i = 0; i < P; i++) {
      const q = t.periods[i];
      nxt.fill(Infinity, 0, Math.min(S, reach + 1 + Math.max(q.fixed ?? 0, hiEff[i])));
      let opts: number[];
      if (q.fixed !== null) opts = [q.fixed];
      else {
        opts = q.lo <= 0 ? [0] : [];
        for (let x = Math.max(q.lo, q.minQ, 1); x <= hiEff[i]; x++) opts.push(x);
        if (!opts.length) opts = [q.lo];
      }
      const bumped = (x: number) => (bump && q.fixed === null ? BUMP_PRICE * Math.max(0, x - freeAt[i]) : 0);
      const pr = pricesOn && q.fixed === null && q.res >= 0 ? prices!.get(q.res) : undefined;
      const price = pr && !pr.exempt.has(ti) ? pr.price : 0;
      const costs = opts.map((x) => q.dvW * Math.abs(x - q.t) + (x > 0 && q.y ? q.yCost : 0) + q.xCoef * x + (q.stab ? q.stab.w * Math.abs(x - q.stab.acc) : 0) + bumped(x) + price * x);
      let newReach = 0;
      for (let c = 0; c <= reach; c++) {
        const base = cur[c];
        if (base === Infinity) continue;
        for (let k = 0; k < opts.length; k++) {
          const c2 = c + opts[k];
          if (c2 >= S) break;
          const v = base + costs[k];
          if (v < nxt[c2]) {
            nxt[c2] = v;
            choice[i * S + c2] = opts[k];
            if (c2 > newReach) newReach = c2;
          }
        }
      }
      if (q.weekEnd.length || loAfter[i] > -Infinity)
        for (let c = 0; c <= newReach; c++) {
          if (nxt[c] === Infinity) continue;
          if (c < loAfter[i]) {
            nxt[c] = Infinity;
            continue;
          }
          for (const w of q.weekEnd) nxt[c] += w.w * Math.abs(c - w.T);
        }
      [cur, nxt] = [nxt, cur];
      reach = newReach;
    }
    let best = -1;
    let bestV = Infinity;
    for (let c = 0; c <= reach; c++) {
      if (cur[c] === Infinity) continue;
      let v = cur[c];
      if (t.demand) {
        const d = t.demand;
        if (c <= d.R) {
          const k = Math.min(d.R - c, d.kmax);
          v += k * d.kw + (d.R - c - k) * d.sw;
        } else v += Math.max(0, c - d.R - d.emax) * d.ow;
      }
      if (v < bestV) {
        bestV = v;
        best = c;
      }
    }
    if (best < 0) return null;
    const plan = new Int32Array(P);
    for (let i = P - 1, c = best; i >= 0; i--) {
      plan[i] = choice[i * S + c];
      c -= plan[i];
    }
    return { plan, cost: bump || pricesOn ? planCost(t, plan) : bestV };
  };
  const replan = (ti: number) => {
    const r = dp(ti);
    if (!r && TRACE) console.log(`    no plan for b${tasks[ti].b}${bump ? " (bump)" : ""}: succs planned ${succs[ti].filter((s) => planned[s]).map((s) => "b" + tasks[s].b).join(",")}`);
    if (!r) return false;
    commit(ti, r.plan, r.cost);
    return true;
  };

  /** the start's plan for a task, if it still fits: bounds, minimum sessions, capacity, gates */
  const keepStart = (ti: number) => {
    const t = tasks[ti];
    const plan = new Int32Array(t.periods.length);
    for (let i = 0; i < t.periods.length; i++) {
      const q = t.periods[i];
      const x = o.start![q.v];
      if (x === undefined) return false;
      const xi = Math.round(x);
      if (q.fixed !== null) {
        if (xi !== q.fixed) return false;
      } else {
        if (xi < q.lo || xi > q.hi || xi > room(ti, i)[0] + 1e-9) return false;
        if (xi > 0 && xi < Math.max(q.lo, q.minQ)) return false;
        for (const g of q.gates) if (xi > Math.floor(g.rhs + g.U * doneAt(g) + 1e-9)) return false;
      }
      plan[i] = xi;
    }
    commit(ti, plan, planCost(t, plan));
    return true;
  };
  // 1. construct: by priority, then the earliest last day; each task after its prerequisites
  ts = performance.now();
  const byPrio = [...tasks.keys()].sort((a, b) => tasks[b].prio - tasks[a].prio || tasks[a].last - tasks[b].last);
  const seen = new Uint8Array(tasks.length);
  const preds = tasks.map(() => new Set<number>());
  tasks.forEach((t, ti) => t.periods.forEach((q) => q.gates.forEach((g) => preds[ti].add(g.pred))));
  const succs = tasks.map((t) => [...new Set(t.succGates.map((s) => s.succ))]);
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
    if (!replan(ti)) throw new Error(`no plan for task ${tasks[ti].b}`);
  }
  mark("construct", ts);
  pricesOn = false;
  phases.startKept = kept0;
  let total = tasks.reduce((a, t) => a + t.cost, 0);
  const sum = () => tasks.reduce((a, t) => a + t.cost, 0);

  // a move changes any number of tasks; it's kept only if the total drops and no capacity is overdrawn
  const snap = () => ({
    plans: tasks.map((t) => t.plan),
    costs: tasks.map((t) => t.cost),
    took: took.map((a) => a.map((x) => ({ g: x.g, pools: x.pools.slice() }))),
    res: resources.map((r) => ({ g: r.g, pools: r.pools.map((p) => p.left) })),
    planned: planned.slice(),
  });
  const restore = (s: ReturnType<typeof snap>) => {
    tasks.forEach((t, i) => ((t.plan = s.plans[i]), (t.cost = s.costs[i])));
    took = s.took;
    resources.forEach((r, i) => ((r.g = s.res[i].g), r.pools.forEach((p, k) => (p.left = s.res[i].pools[k]))));
    planned = s.planned;
  };
  let moves = 0;
  let kept = 0;
  const trial = (fn: () => boolean, label = "") => {
    moves++;
    const s = snap();
    const ok = fn();
    const after = sum();
    if (TRACE) console.log(`  ${label}: ok ${ok} ${total.toFixed(1)} -> ${after.toFixed(1)} planned ${planned.every((x) => x === 1)} res ${resources.every((r, i) => r.g >= Math.min(0, initG[i]) - 1e-9)}`);
    if (ok && after < total - 1e-6 && planned.every((x) => x === 1) && resources.every((r, i) => r.g >= Math.min(0, initG[i]) - 1e-9)) {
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
    const days = new Set(tasks[s].periods.filter((q) => q.fixed === null && q.hi > 0).map((q) => q.res));
    const out = new Set<number>(preds[s]);
    for (const ri of days) for (const [tj, pj] of users[ri]) if (tj !== s && tasks[tj].plan[pj] > 0) out.add(tj);
    return out;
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
  const settle = (protect: Set<number>) => {
    const over = new Set(resources.flatMap((r, i) => (r.g < Math.min(0, initG[i]) - 1e-9 ? [i] : [])));
    if (!over.size) return true;
    // per overdrawn day, only as many as cover it: work nothing waits on first, the least important first
    const victims = new Set<number>();
    for (const ri of over) {
      let short = Math.min(0, initG[ri]) - resources[ri].g;
      for (const [tj, pj] of users[ri]) if (victims.has(tj)) short -= took[tj][pj].g;
      const cands = users[ri]
        .filter(([tj, pj]) => !protect.has(tj) && !victims.has(tj) && took[tj][pj].g > 0)
        .sort(([a, pa], [b, pb]) => (succs[a].length ? 1 : 0) - (succs[b].length ? 1 : 0) || tasks[a].prio - tasks[b].prio || took[b][pb].g - took[a][pa].g);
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
    const was = order.map((ti) => tasks[ti].cost);
    order.forEach(release);
    if (!order.every(replan)) return false;
    repair(order, protect);
    if (TRACE) console.log(`    settle: ${over.size} days over, ${order.length} re-planned: ${order.map((ti, k) => `b${tasks[ti].b} ${was[k].toFixed(0)}->${tasks[ti].cost.toFixed(0)}`).filter((x) => !/ (\S+)->\1$/.test(x)).join(", ")}; group ${[...protect].map((ti) => `b${tasks[ti].b} ${tasks[ti].cost.toFixed(0)}`).join(", ")}`);
    return true;
  };
  const unpaid = (ti: number) => {
    const t = tasks[ti];
    if (!t.demand) return false;
    const c = t.plan.reduce((a, x) => a + x, 0);
    return c < t.demand.R - 1e-9 || c > t.demand.R + t.demand.emax + 1e-9;
  };

  // 2. coordinate descent: each task alone, everyone else fixed
  ts = performance.now();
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
  ts = performance.now();
  /** a task (or group) planned with the capacity of no-more-important work open to it; that work re-planned after */
  const bumpPlan = (group: number[], fn: () => boolean) => {
    const protect = new Set(group);
    bump = { prio: Math.max(...group.map((ti) => tasks[ti].prio)), except: protect };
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
  Object.assign(phases, { dpCalls, moves, kept });

  // the MIP's integers: x, y, near dn
  const values: Record<string, number> = {};
  for (const t of tasks)
    t.periods.forEach((q, i) => {
      values[q.v] = t.plan[i];
      if (q.y) values[q.y] = t.plan[i] > 0 ? 1 : 0;
    });
  for (const t of tasks)
    for (const st of t.steps.values()) {
      if (st.far) continue;
      let cum = t.before;
      for (let i = 0; i < st.upTo; i++) cum += t.plan[i];
      values[st.name] = cum >= t.need - 1e-9 ? 1 : 0;
    }
  // where unpaid work with open days was squeezed: its open days' resources
  const pressure = new Map<number, { price: number; exempt: Set<number> }>();
  tasks.forEach((t, ti) => {
    if (!unpaid(ti) || !t.demand) return;
    const c = t.plan.reduce((a, x) => a + x, 0);
    if (c > t.demand.R) return;
    for (const q of t.periods) {
      if (q.fixed !== null || q.hi <= 0 || q.res < 0) continue;
      const e = pressure.get(q.res) ?? { price: 0, exempt: new Set<number>() };
      e.price = Math.max(e.price, 0.5 * t.demand.sw);
      e.exempt.add(ti);
      pressure.set(q.res, e);
    }
  });
  return { values, cost: total, rounds, pressure };
}

