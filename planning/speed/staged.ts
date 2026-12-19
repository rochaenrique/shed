// The app's re-plan with Instant plan on, in Node (schedule.ts scheduleStaged, as the worker runs it): per case,
// the plan before an edit (its final plan, as the screen would have it), then each edit planned from it.
// For each: time to the first plan (compile + model + heuristic + layout), the solver's refinement time, whether
// its plan replaced the quick one, unpaid work and objective of both, hours moved by the swap; and schedule()
// (today: the solver only) for the same edit. Far days by week as the app decides (coarseFor, Auto).
//   npx jiti planning/speed/staged.ts [cases] > planning/speed/staged.tsv  (the committed one: long,jan24,jan31,mar31,finals,release,overload,semester,routines)
//   cases: long,jan24,jan31,mar31 (default), or examples
import { performance } from "node:perf_hooks";
import { existsSync, readFileSync } from "node:fs";
import longRun from "../../src/core/fixtures/long-run.json";
import { EXAMPLES } from "../../src/core/examples";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { coarseFor } from "../../src/core/coarse";
import { schedule, scheduleStaged, startPlan, type Schedule } from "../../src/core/schedule";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import { createNodeSolver } from "../../src/core/solver-node";
import type { LogEntry } from "../../src/core/log";
import { JAN } from "./cases";

const solver = createNodeSolver();
const NOW = { date: "2026-12-11", minute: 15 * 60 };
const which = (process.argv[2] ?? "long,jan24,jan31,mar31").split(",");

function base(name: string): { input: PlanInput; log: LogEntry[]; now: typeof NOW } | null {
  if (name === "long") return { input: structuredClone(longRun) as unknown as PlanInput, log: [], now: NOW };
  const ex = EXAMPLES.find((e) => e.id === name);
  if (ex) return { input: ex.make("2026-12-07"), log: [], now: { date: "2026-12-07", minute: 9 * 60 } };
  if (!existsSync(JAN)) return null;
  const f = importPlanJSON(readFileSync(JAN, "utf8"), { trusted: true });
  const b = headNode(f.tree).inputs;
  const end = { jan24: "2027-01-24", jan31: "2027-01-31", mar31: "2027-03-31" }[name];
  if (!end) return null;
  return { input: { ...structuredClone(b), horizon: { ...b.horizon, end } }, log: branchLog(f.tree, f.log), now: NOW };
}

function edit(kind: string, p: PlanInput, today: string): PlanInput {
  const q = structuredClone(p);
  const leaves = q.work.filter((w) => w.demand?.kind === "fixed" && (w.demand as { hours: number }).hours >= 2 && !q.work.some((c) => c.parent === w.id) && (!w.deadline || w.deadline > today) && !w.id.includes("@"));
  const later = (days: number) => {
    const d = new Date(today + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  if (kind === "more") {
    const w = leaves[0] ?? q.work.find((x) => x.demand?.kind === "fixed");
    if (!w) return q;
    w.demand = { kind: "fixed", hours: (w.demand as { hours: number }).hours + 2 } as typeof w.demand;
  } else if (kind === "dayoff") q.capacity.exceptions = [...(q.capacity.exceptions ?? []), { id: "xoff", from: later(5), to: later(5), op: "set", value: 0, label: "" } as never];
  else if (kind === "newtask") q.work.push({ id: "wnew", name: "New", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: later(9) } as never);
  else if (kind === "earlier") {
    const w = leaves.filter((x) => x.deadline && x.deadline >= later(9)).sort((a, b) => (b.demand as { hours: number }).hours - (a.demand as { hours: number }).hours)[0] ?? leaves[0];
    if (!w) return q;
    const d = new Date((w.deadline ?? later(20)) + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 4);
    w.deadline = d.toISOString().slice(0, 10);
  }
  return q;
}

/** the staged re-plan as the app runs it: the first plan's time, then the refinement */
async function staged(input: PlanInput, log: LogEntry[], now: typeof NOW, start?: Schedule) {
  const coarse = coarseFor(input, now.date);
  const t0 = performance.now();
  const st = await scheduleStaged(input, solver, log, { now, ...(coarse && { coarse }), ...(start && { start: startPlan(start) }) });
  const firstMs = performance.now() - t0;
  const r = st.instant ? await st.refine() : null;
  return { first: st.first, final: r?.sched ?? st.first, firstMs, r, instant: st.instant, coarse: !!coarse };
}

const fmt = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : "–");
console.log(["case", "edit", "far by week", "today: schedule() ms", "first plan ms", "refine ms", "swapped", "unpaid quick / solver", "objective quick − solver", "hours the solver's plan moves"].join("\t"));
for (const name of which) {
  const b = base(name);
  if (!b) continue;
  const input = PlanInputSchema.parse(b.input) as PlanInput;
  // warm the solver, then the plan before the edits
  await schedule(input, solver, b.log, { now: b.now });
  const before = await staged(input, b.log, b.now);
  for (const e of ["none", "more", "dayoff", "newtask", "earlier"]) {
    const ed = e === "none" ? input : (PlanInputSchema.parse(edit(e, input, b.now.date)) as PlanInput);
    const coarse = coarseFor(ed, b.now.date);
    const t = performance.now();
    await schedule(ed, solver, b.log, { now: b.now, ...(coarse && { coarse }) });
    const todayMs = performance.now() - t;
    const s = await staged(ed, b.log, b.now, before.final);
    const d = s.r?.detail;
    console.log(
      [name, e, s.coarse ? "yes" : "no", fmt(todayMs), fmt(s.firstMs), fmt(d?.solver?.ms ?? NaN), s.instant ? (d?.swapped ? "yes" : "no") : "declined", d ? `${fmt(d.heuristic.unpaid)} / ${fmt(d.solver?.unpaid ?? NaN)}` : "", d ? fmt(d.heuristic.objective - (d.solver?.objective ?? NaN), 1) : "", d && d.moved ? fmt(d.moved, 2) : ""].join("\t"),
    );
  }
}
