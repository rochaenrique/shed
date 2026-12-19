import { describe, expect, it } from "vitest";
import longRun from "./fixtures/long-run.json";
import realRun from "./fixtures/real-run.json";
import { acceptEntry } from "./accept";
import { APP_COARSE, type CoarseOptions } from "./coarse";
import { EXAMPLES, emptyPlan, studentExample } from "./examples";
import { checkModel, heuristic, objectiveValue } from "./heuristic";
import type { LogEntry } from "./log";
import { prepareModel, schedule, startPlan } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { highsOptions, runHighs } from "./solver";
import { createNodeSolver } from "./solver-node";
import type { ModelIR } from "./model";

/**
 * The heuristic (heuristic.ts, planning/speed/README.md §5–7) on every example, both fixtures and plans made to
 * have each row family the model can emit: it plans, and its plan is one the MIP accepts (its own row check,
 * and HiGHS with the plan's whole numbers and far cells fixed finds it Optimal, at the same objective).
 */
type Highs = Parameters<typeof runHighs>[0];
let highs: Highs | null = null;
const getHighs = async () => (highs ??= (await ((await import("highs")).default as unknown as () => Promise<Highs>)()));
const solver = createNodeSolver();
const NOW = { date: "2026-12-07", minute: 9 * 60 };

interface Case {
  name: string;
  input: PlanInput;
  log?: LogEntry[];
  now?: { date: string; minute: number };
  coarse?: CoarseOptions;
}

const later = (p: PlanInput, end: string): PlanInput => ({ ...p, horizon: { ...p.horizon, end }, coarse: "always" });

function cases(): Case[] {
  const out: Case[] = [];
  for (const e of EXAMPLES) {
    out.push({ name: e.id, input: e.make(NOW.date) });
    // far days by week, the end four months on: far cells, the rows inside them, summed repeats
    out.push({ name: `${e.id}, far days by week`, input: later(e.make(NOW.date), "2027-04-30"), coarse: APP_COARSE });
  }
  // review time (rv), day by day and in far cells (review parts)
  const review = (p: PlanInput) => ({ ...p, modifiers: { ...p.modifiers, review: { enabled: true, days: 3, extra: 0.3 } } });
  out.push({ name: "review", input: review(studentExample(NOW.date)) });
  // (a deadline mid-week far out: its review days are only some of its cell's, the cell's review part)
  const far = later(studentExample(NOW.date), "2027-04-30");
  far.work = [...far.work, { id: "late", name: "Late paper", color: "#60a5fa", demand: { kind: "fixed", hours: 10 }, deadline: "2027-03-12" }];
  out.push({ name: "review, far days by week", input: review(far), coarse: APP_COARSE });
  // spread (sp), with a logged day taking up its window
  const sp = emptyPlan(NOW.date);
  sp.horizon.end = "2026-12-20";
  sp.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete sp.capacity.weekGrid;
  sp.work = [
    { id: "rev", name: "Flashcards", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, maxPerDay: 0.5, minSession: 0.25, spread: 3 },
    { id: "rev2", name: "Vocabulary", color: "#60a5fa", demand: { kind: "fixed", hours: 2 }, minSession: 0.25, spread: 2 },
    { id: "big", name: "Essay", color: "#f472b6", demand: { kind: "fixed", hours: 30 } },
  ];
  sp.locks = [{ workId: "rev2", date: "2026-12-09", hours: 0.5 }];
  out.push({ name: "spread", input: sp });
  // fixtures: commute pools, many after-links, overdue work
  out.push({ name: "real-run", input: structuredClone(realRun) as unknown as PlanInput, now: { date: (realRun as { horizon: { start: string } }).horizon.start, minute: 9 * 60 } });
  out.push({ name: "long-run", input: structuredClone(longRun) as unknown as PlanInput, now: { date: "2026-12-11", minute: 15 * 60 } });
  out.push({ name: "long-run, far days by week", input: structuredClone(longRun) as unknown as PlanInput, now: { date: "2026-12-11", minute: 15 * 60 }, coarse: APP_COARSE });
  return out;
}

/**
 * a plan accepted at `NOW`, planned again later: pulls toward accepted days and far cells (sb rows); six weeks on,
 * near days inside a cell accepted far (sb_…_a rows)
 */
async function acceptedCase(on: string): Promise<Case> {
  const input = later(studentExample(NOW.date), "2027-03-31");
  const s = await schedule(input, solver, [], { now: NOW, coarse: APP_COARSE });
  return { name: `accepted, planned on ${on}`, input, log: [acceptEntry(s, NOW.date)], now: { date: on, minute: 9 * 60 }, coarse: APP_COARSE };
}

async function fixedLP(ir: ModelIR, lp: string, values: Record<string, number>) {
  const fix = new Set([...ir.ints, ...ir.bins, ...ir.bounds.filter((b) => /^x_\d+_c\d+$/.test(b.v)).map((b) => b.v)]);
  const cut = lp.indexOf("\nGeneral");
  const end = lp.lastIndexOf("\nEnd");
  const body = lp.slice(0, cut >= 0 ? cut : lp.indexOf("\nBinary") >= 0 ? lp.indexOf("\nBinary") : end);
  const text = `${body}\n${[...fix].map((v) => ` ${v} = ${values[v] ?? 0}`).join("\n")}\nEnd`;
  return runHighs(await getHighs(), text, {});
}

const families = new Set<string>();
async function checkCase(c: Case) {
  const p = prepareModel(c.input, c.log ?? [], { now: c.now ?? NOW, ...(c.coarse && { coarse: c.coarse }) });
  for (const r of p.model.ir.rows) families.add(/^sb_\d+_a/.test(r.name) ? "sb_a" : /^sb_\d+_c/.test(r.name) ? "sb_c" : r.name.slice(0, r.name.indexOf("_")));
  const h = heuristic(p.model.ir);
  if (!h.ok) throw new Error(`${c.name}: ${h.reason}`);
  expect(checkModel(p.model.ir, { ...h.values }), c.name).toEqual([]);
  const lp = await fixedLP(p.model.ir, p.model.lp, h.values);
  expect(lp.status, c.name).toBe("Optimal");
  expect(Math.abs(lp.objective - h.objective), c.name).toBeLessThan(1e-3 * Math.max(1, Math.abs(h.objective)));
  return { p, h };
}

describe("heuristic: a plan the MIP accepts", () => {
  for (const c of cases())
    it(c.name, async () => {
      await checkCase(c);
    }, 60_000);
  for (const on of ["2026-12-21", "2027-01-18"])
    it(`accepted, planned again on ${on}`, async () => {
      await checkCase(await acceptedCase(on));
    }, 60_000);
  it("covered every row family the model emits", () => {
    if (process.env.FAMILIES) console.log([...families].sort().join(" "));
    for (const f of ["cap", "capc", "ic", "pl", "lk", "ms", "mx", "dv", "sb", "sb_c", "sp", "cu0", "cu", "dn", "gt", "dm", "dw", "rv", "pc", "rl", "od", "oc", "sb_a"]) expect(families, f).toContain(f);
  });
});

describe("heuristic: quality and starts", () => {
  it("on the 8-week fixture, within twice the solver's stop gap of the solver's plan, same unpaid work", async () => {
    const p = prepareModel(structuredClone(longRun) as unknown as PlanInput, [], { now: { date: "2026-12-11", minute: 15 * 60 } });
    const h = heuristic(p.model.ir);
    if (!h.ok) throw new Error(h.reason);
    const res = (await getHighs()).solve(p.model.lp, highsOptions({ mipAbsGap: p.model.absGap }));
    const mip: Record<string, number> = {};
    for (const [k, v] of Object.entries(res.Columns)) mip[k] = v.Primal ?? 0;
    expect(p.model.unpaidCost(h.values)).toBeCloseTo(p.model.unpaidCost(mip), 3);
    expect(h.objective - objectiveValue(p.model.ir, mip)).toBeLessThan(2 * p.model.absGap);
  }, 60_000);

  it("after an edit, starting from the plan on screen: feasible, and keeps the tasks the edit didn't touch", async () => {
    const input = PlanInputSchema.parse(studentExample(NOW.date));
    const before = await schedule(input, solver, [], { now: NOW });
    // edits: more hours on one task, a new task, a day off
    const edits: PlanInput[] = [
      { ...input, work: input.work.map((w, i) => (i === 0 && w.demand?.kind === "fixed" ? { ...w, demand: { ...w.demand, hours: w.demand.hours + 2 } } : w)) },
      { ...input, work: [...input.work, { id: "new", name: "New", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: "2026-12-14" }] },
      { ...input, capacity: { ...input.capacity, exceptions: [...input.capacity.exceptions, { id: "off", from: "2026-12-09", to: "2026-12-09", op: "set", value: 0, label: "Day off" }] } },
    ];
    for (const e of edits) {
      const p = prepareModel(PlanInputSchema.parse(e), [], { now: NOW });
      const start: Record<string, number> = {};
      const sp = startPlan(before);
      for (const b of p.plan.buckets) if (sp.ids.includes(b.bucket.id)) for (const d of b.days) start[`x_${b.index}_${d}`] = Math.round((sp.hours[`${b.bucket.id}|${p.plan.days[d].date}`] ?? 0) * 4);
      const h = heuristic(p.model.ir, { start });
      if (!h.ok) throw new Error(h.reason);
      expect(checkModel(p.model.ir, { ...h.values })).toEqual([]);
      expect(h.phases.startKept).toBeGreaterThan(0);
    }
  }, 60_000);

  it("declines a model shape it doesn't know, instead of guessing", () => {
    const h = heuristic({ obj: [], rows: [{ name: "zz_1", terms: [[1, "x_0_0"]], op: "<=", rhs: 1 }], bounds: [{ v: "x_0_0", lo: 0, hi: 4 }], ints: ["x_0_0"], bins: [] });
    expect(h.ok).toBe(false);
  });
});
