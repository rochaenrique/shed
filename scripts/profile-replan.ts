// Profiles a re-plan, stage by stage, over a fixed list of edits (and the app's per-edit costs).
// Usage: npm run profile -- [plan.shed.json] [--reps 5] [--scale 1,2,3] [--json out.json]
// Without a file it uses src/core/fixtures/real-run.json (a bare plan, no history).
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { branchLog } from "../src/core/branches";
import * as H from "../src/core/history";
import type { LogEntry } from "../src/core/log";
import { exportPlanJSON, validatePlan } from "../src/core/plan-file";
import { profEnable, profTake } from "../src/core/prof";
import { schedule, solveInput } from "../src/core/schedule";
import { compile } from "../src/core/compile";
import { buildModel } from "../src/core/model";
import { PlanInputSchema, type PlanInput, type Work } from "../src/core/schema";
import { runHighs } from "../src/core/solver";
import { addDays } from "../src/core/dates";

type Highs = Parameters<typeof runHighs>[0];
const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "src/core/fixtures/real-run.json";
const REPS = Number(opt("--reps") ?? 5);
const SCALES = (opt("--scale") ?? "1").split(",").map(Number);
const NOW = { date: opt("--today") ?? "2026-12-09", minute: 12 * 60 };

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ms = (x: number) => (x < 10 ? x.toFixed(2) : x.toFixed(0));

// ---- the plan ----------------------------------------------------------------
const raw = JSON.parse(readFileSync(file, "utf8"));
let tree: H.VersionTree | null = null;
let log: LogEntry[] = [];
let base: PlanInput;
if (raw.tree) {
  const f = validatePlan(raw.tree, raw.log ?? []);
  tree = f.tree;
  log = branchLog(f.tree, f.log);
  base = H.headNode(f.tree).inputs;
} else base = PlanInputSchema.parse(raw);

/** k back-to-back copies of the plan: horizon k× as long, k× the work (copy i shifted i horizons later). */
function scaled(p: PlanInput, k: number): PlanInput {
  if (k === 1) return p;
  const len = (Date.parse(p.horizon.end) - Date.parse(p.horizon.start)) / 864e5 + 1;
  const shift = (d: string | undefined, i: number) => (d ? addDays(d, i * len) : d);
  const work: Work[] = [];
  for (let i = 0; i < k; i++)
    for (const w of p.work) {
      const id = (x: string) => (i === 0 ? x : `${x}~${i}`);
      work.push({
        ...structuredClone(w),
        id: id(w.id),
        ...(w.parent && { parent: id(w.parent) }),
        ...(w.after && { after: w.after.map(id) }),
        ...(w.start && { start: shift(w.start, i) }),
        ...(w.deadline && { deadline: shift(w.deadline, i) }),
        ...(w.today && i > 0 && { today: undefined }),
        ...(w.deadlineMarker && i > 0 && { deadlineMarker: undefined }),
      });
    }
  return { ...p, horizon: { ...p.horizon, end: addDays(p.horizon.start, k * len - 1) }, work };
}

// ---- the cases ---------------------------------------------------------------
type Case = { name: string; kind: "cosmetic" | "model" | "log" | "none"; edit?: (p: PlanInput) => void; log?: (l: LogEntry[], p: PlanInput) => LogEntry[] };
const leaf = (p: PlanInput) => {
  const parents = new Set(p.work.map((w) => w.parent).filter(Boolean));
  return p.work.find((w) => !parents.has(w.id) && (w.status ?? "next") === "next" && w.demand.kind === "fixed" && !w.repeat && !w.reminder) ?? p.work[0];
};
const at = (p: PlanInput, i: number) => p.work.filter((w) => (w.status ?? "next") === "next" && !w.reminder)[i];
const CASES: Case[] = [
  { name: "no change (re-solve same input)", kind: "none" },
  { name: "rename a task (one keystroke)", kind: "cosmetic", edit: (p) => void (leaf(p).name += "x") },
  { name: "edit a task's notes", kind: "cosmetic", edit: (p) => void (leaf(p).notes = (leaf(p).notes ?? "") + "x") },
  { name: "change a task's color", kind: "cosmetic", edit: (p) => void (leaf(p).color = "#123456") },
  { name: "estimate +1h", kind: "model", edit: (p) => void ((leaf(p).demand as { hours: number }).hours += 1) },
  { name: "deadline -2 days", kind: "model", edit: (p) => void (leaf(p).deadline = addDays(leaf(p).deadline ?? p.horizon.end, -2)) },
  { name: "add a dependency", kind: "model", edit: (p) => void (at(p, 3).after = [...(at(p, 3).after ?? []), at(p, 1).id]) },
  {
    name: "add a new 2h task",
    kind: "model",
    edit: (p) => void p.work.push({ id: "prof-new", name: "New", color: "#888888", demand: { kind: "fixed", hours: 2 }, deadline: addDays(NOW.date, 5) } as Work),
  },
  { name: "Big 3: mark for today", kind: "model", edit: (p) => void (at(p, 2).today = NOW.date) },
  { name: "pin 1h today", kind: "model", edit: (p) => void p.locks.push({ workId: leaf(p).id, date: NOW.date, hours: 1 }) },
  {
    name: "day hours: set today to 8h",
    kind: "model",
    edit: (p) => void p.capacity.exceptions.push({ id: "prof-ex", from: NOW.date, to: NOW.date, op: "set", value: 8, label: "" }),
  },
  { name: "plan option: mixing 0.5 -> 0.8", kind: "model", edit: (p) => void (p.modifiers.mixing = 0.8) },
  { name: "check in 30m today (log)", kind: "log", log: (l, p) => [...l, { kind: "checkin", workId: leaf(p).id, date: NOW.date, block: "day", hours: 0.5, id: "prof-c", at: Date.now() } as unknown as LogEntry] },
  { name: "mark a task done (log)", kind: "log", log: (l, p) => [...l, { kind: "done", workId: leaf(p).id, date: NOW.date, at: Date.now(), id: "prof-d" } as unknown as LogEntry] },
];

// ---- runner ------------------------------------------------------------------
async function main() {
  const t0 = performance.now();
  const highsMod = (await import("highs")).default as unknown as () => Promise<Highs>;
  const tImport = performance.now() - t0;
  const t1 = performance.now();
  const highs = await highsMod();
  const tInit = performance.now() - t1;
  const solver = { name: "highs-node", solve: async (lp: string, o?: object) => runHighs(highs, lp, o) };

  console.log(`plan: ${file}`);
  console.log(`HiGHS cold start: import ${ms(tImport)} ms + instantiate ${ms(tInit)} ms (the worker pays this again after every cancel)\n`);

  const results: Record<string, unknown>[] = [];
  for (const k of SCALES) {
    const p0 = scaled(base, k);
    // size of the problem
    const plan = compile(solveInput(PlanInputSchema.parse(p0), log, NOW));
    const model = buildModel(plan);
    const cells = plan.buckets.reduce((s, b) => s + b.days.length, 0);
    const relax = model.lp.replace(/\nGeneral[\s\S]*?(?=\nBinary|\nEnd)/, "").replace(/\nBinary[\s\S]*?(?=\nEnd)/, "");
    runHighs(highs, relax); // warm-up: the first calls run before the WASM is optimized
    const tr = performance.now();
    runHighs(highs, relax);
    const tRelax = performance.now() - tr;
    console.log(
      `== scale ${k}: ${plan.days.length} days, ${plan.buckets.length} buckets, ${cells} window cells, ${model.freeCells} free cells, ${model.binaries} binaries, LP ${(model.lp.length / 1024).toFixed(0)} KB, ${model.lp.split("\n").length} lines`,
    );
    console.log(`   root LP relaxation alone (no integers): ${ms(tRelax)} ms`);

    const rows: { case: string; kind: string; total: number; stages: Record<string, number> }[] = [];
    for (const c of CASES) {
      const runs: Map<string, number[]> = new Map();
      const totals: number[] = [];
      for (let r = 0; r < REPS + 1; r++) {
        const p = structuredClone(p0);
        c.edit?.(p);
        const l = c.log ? c.log(log, p) : log;
        profEnable();
        const ts = performance.now();
        const s = await schedule(p, solver, l, { now: NOW });
        const total = performance.now() - ts;
        const st = profTake();
        profEnable(false);
        if (r === 0) {
          if (s.status === "failed") console.log(`   ! ${c.name}: ${s.solverStatus}`);
          continue; // warm-up
        }
        totals.push(total);
        for (const [n, e] of st) runs.set(n, [...(runs.get(n) ?? []), e.ms]);
      }
      const stages = Object.fromEntries([...runs].map(([n, xs]) => [n, median(xs)]));
      rows.push({ case: c.name, kind: c.kind, total: median(totals), stages });
    }
    // table: total, then the big stages
    const cols = ["parse", "solveInput", "compile", "buildModel", "solve", "post.layout", "post.overcommit", "post.explain"];
    console.log(`   ${"case".padEnd(34)} ${"kind".padEnd(8)} ${"total".padStart(7)} ${cols.map((c) => c.replace("post.", "").padStart(10)).join(" ")}`);
    for (const r of rows) console.log(`   ${r.case.padEnd(34)} ${r.kind.padEnd(8)} ${ms(r.total).padStart(7)} ${cols.map((c) => ms(r.stages[c] ?? 0).padStart(10)).join(" ")}`);
    // all stages of the "no change" case, the floor of any re-plan
    const floor = rows[0].stages;
    console.log(`   stages of "${rows[0].case}":`);
    for (const [n, v] of Object.entries(floor).sort((a, b) => b[1] - a[1])) console.log(`     ${n.padEnd(26)} ${ms(v).padStart(8)} ms`);
    results.push({ scale: k, days: plan.days.length, buckets: plan.buckets.length, cells, freeCells: model.freeCells, binaries: model.binaries, lpBytes: model.lp.length, relaxMs: tRelax, rows });
    console.log();
  }

  // ---- what the app does on every edit, besides the re-plan ----
  if (tree) {
    const t = tree;
    const head = H.headNode(t).inputs;
    const rep = (f: () => unknown) => {
      const xs: number[] = [];
      for (let i = 0; i < REPS; i++) {
        const s = performance.now();
        f();
        xs.push(performance.now() - s);
      }
      return median(xs);
    };
    let text = "";
    const app = {
      nodes: Object.keys(t.nodes).length,
      "structuredClone(head inputs)": rep(() => structuredClone(head)),
      "H.commit (new version)": rep(() => H.commit(t, structuredClone(head))),
      "branchLog (viewed log)": rep(() => branchLog(t, log)),
      "save: exportPlanJSON(tree+log)": rep(() => (text = exportPlanJSON({ tree: t, log }))),
      "save: bytes": text.length,
      "load: JSON.parse(file)": rep(() => JSON.parse(text)),
      "load: validatePlan": rep(() => validatePlan(JSON.parse(text).tree, log)),
    };
    console.log("== per edit, outside the re-plan (main thread)");
    for (const [k2, v] of Object.entries(app)) console.log(`   ${k2.padEnd(34)} ${typeof v === "number" && !k2.includes("bytes") && k2 !== "nodes" ? ms(v) + " ms" : v}`);
    results.push({ app });
  }
  const out = opt("--json");
  if (out) writeFileSync(out, JSON.stringify(results, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
