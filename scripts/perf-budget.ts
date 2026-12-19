/**
 * Performance budgets (planning/replan-perf.md §9, P6): times the paths that were measured as
 * slow and fixed, on the real plan fixture, and fails if one goes over its budget. Budgets
 * are about 3× today's numbers, so a slower machine or a noisy run passes and a regression
 * (an O(n²) loop, a lost cache) does not. Scaling checks time the same work at n and 4n
 * and fail if it grows like n² (ratio > 8).
 *
 *   npm run perf:check            all checks
 *   npm run perf:check -- --json  numbers only, as JSON
 */
import { performance } from "node:perf_hooks";
import realRun from "../src/core/fixtures/real-run.json";
// the January draft (8 weeks, two trips, five exams), names and places replaced (planning/jan/scrub.ts)
import longRun from "../src/core/fixtures/long-run.json";
import * as H from "../src/core/history";
import { exportPlanJSON, importPlanJSON } from "../src/core/plan-file";
import { cachedSolver, planNow } from "../src/core/replan";
import { schedule, scheduleStaged } from "../src/core/schedule";
import { PlanInputSchema, type PlanInput, type Work } from "../src/core/schema";
import { runHighs } from "../src/core/solver";
import { workToText } from "../src/core/text-format";
import { flattenWork } from "../src/core/work";

type Highs = Parameters<typeof runHighs>[0];

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
async function time(fn: () => unknown, reps = 7): Promise<number> {
  await fn(); // warm-up
  const xs: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    await fn();
    xs.push(performance.now() - t);
  }
  return median(xs);
}

const plan = () => PlanInputSchema.parse(structuredClone(realRun)) as PlanInput;

/** a history like a long-used plan: `n` small edits on one line */
function history(n: number) {
  let t = H.createTree(plan());
  for (let i = 0; i < n; i++) {
    const h = H.headNode(t).inputs;
    t = H.commit(t, { ...h, work: h.work.map((w, j) => (j === i % h.work.length ? { ...w, name: `${w.name.replace(/ \d+$/, "")} ${i}` } : w)) }, { now: 1000 + i * 5000 });
  }
  return t;
}

/** the plan's tasks copied `k` times (fresh ids, same shape) */
function widened(k: number): Work[] {
  const base = plan().work;
  const out: Work[] = [];
  for (let c = 0; c < k; c++) for (const w of base) out.push({ ...w, id: `${w.id}~${c}`, ...(w.parent !== undefined && { parent: `${w.parent}~${c}` }), ...(w.after && { after: w.after.map((a) => `${a}~${c}`) }) });
  return out;
}

async function main() {
  const json = process.argv.includes("--json");
  const highs = await ((await import("highs")).default as unknown as () => Promise<Highs>)();
  const raw = { name: "highs-node", solve: async (lp: string, o?: object) => runHighs(highs, lp, o) };
  const input = plan();
  const now = planNow(input.horizon.start, 9 * 60);

  const results: { name: string; ms: number; budget: number; note?: string }[] = [];
  const check = (name: string, ms: number, budget: number, note?: string) => results.push({ name, ms, budget, note });

  // the engine (runs in a worker in the app)
  check("replan, solver warm, no cache", await time(() => schedule(plan(), raw, [], { now })), 300);
  // a long plan (TODO "Before more days" C5): about 1 s today; past 2.5 s something got slower
  const long = PlanInputSchema.parse(structuredClone(longRun)) as PlanInput;
  check("replan, 8-week plan, no cache", await time(() => schedule(long, raw, [], { now: { date: "2026-12-11", minute: 15 * 60 } }), 3), 2500); // relax-and-fix: ~1 s (whole: ~1.3 s)
  // Instant plan (planning/speed/README.md §6): the same plan's first plan, by the heuristic, before the solver refines it
  check("replan, 8-week plan, instant first plan", await time(() => scheduleStaged(long, raw, [], { now: { date: "2026-12-11", minute: 15 * 60 } }), 5), 600); // ~150 ms
  const cached = cachedSolver(raw, 16);
  await schedule(input, cached, [], { now });
  const renamed = { ...input, work: input.work.map((w, i) => (i === 0 ? { ...w, name: `${w.name}x` } : w)) };
  check("replan, LP unchanged (a rename)", await time(() => schedule(renamed, cached, [], { now })), 150, "the LP cache answers");

  // saving and loading (608 versions in the measured plan)
  const tree = history(600);
  check("save, first (encode 600 versions)", await time(() => exportPlanJSON({ tree: structuredClone(tree), log: [] }), 3), 600);
  exportPlanJSON({ tree, log: [] });
  const more = H.commit(tree, { ...H.headNode(tree).inputs, name: "one more" }, { now: 9e9 });
  check("save, after one edit", await time(() => exportPlanJSON({ tree: more, log: [] })), 60, "encoded versions are cached");
  const text = exportPlanJSON({ tree: more, log: [] });
  check("load, own copy (trusted)", await time(() => importPlanJSON(text, { trusted: true })), 150);
  check("load, imported file (full check)", await time(() => importPlanJSON(text), 3), 1500);

  // scaling: the same work at n and 4n tasks; quadratic code grows ~16×
  for (const [name, fn] of [
    ["flattenWork", (w: Work[]) => flattenWork(w)],
    ["workToText", (w: Work[]) => workToText(w)],
  ] as const) {
    const [small, big] = [widened(2), widened(8)];
    const a = await time(() => fn(small));
    const b = await time(() => fn(big));
    check(`scaling: ${name} (4× tasks)`, b / Math.max(a, 0.01), 8, `${a.toFixed(1)} → ${b.toFixed(1)} ms; ratio, not ms`);
  }

  const over = results.filter((r) => r.ms > r.budget);
  if (json) console.log(JSON.stringify(results, null, 1));
  else
    for (const r of results)
      console.log(`${r.ms > r.budget ? "OVER" : "ok  "}  ${r.name.padEnd(40)} ${r.ms.toFixed(1).padStart(8)}  (budget ${r.budget})${r.note ? `  ${r.note}` : ""}`);
  if (over.length) {
    console.error(`\n${over.length} over budget`);
    process.exit(1);
  }
}

void main();
