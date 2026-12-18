// The models the speed study runs on, built the way schedule() builds them (planning/speed/README.md).
//   long     the 8-week fixture (src/core/fixtures/long-run.json), today Dec 11 15:00, whole model
//   jan24    the January draft (outside the repo: JAN or the default path), end Jan 24, whole model
//   feb28c   the January draft, end Feb 28, coarse with main's defaults (near = latest deadline, capped)
//   mar31c   the same at Mar 31
// The January draft's task names never leave this process: scripts print ids, counts and times only.
import { readFileSync } from "node:fs";
import longRun from "../../src/core/fixtures/long-run.json";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile, type CompiledPlan } from "../../src/core/compile";
import { buildModel, type BuiltModel } from "../../src/core/model";
import { coarseLayout, type CoarseLayout, type CoarseOptions } from "../../src/core/coarse";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import type { LogEntry } from "../../src/core/log";

export const JAN = process.env.JAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
export const NOW = { date: "2026-12-11", minute: 15 * 60 };

export interface Case {
  name: string;
  input: PlanInput;
  log: LogEntry[];
  coarse?: CoarseOptions;
  plan: CompiledPlan;
  layout: CoarseLayout | null;
  model: BuiltModel;
}

let jan: { base: PlanInput; log: LogEntry[] } | null = null;
function january() {
  if (jan) return jan;
  const f = importPlanJSON(readFileSync(JAN, "utf8"), { trusted: true });
  jan = { base: headNode(f.tree).inputs, log: branchLog(f.tree, f.log) };
  return jan;
}

/** compile + buildModel exactly as schedule() does */
export function build(name: string, input: PlanInput, log: LogEntry[], coarse?: CoarseOptions, now = NOW): Case {
  const parsed = PlanInputSchema.parse(input) as PlanInput;
  const si = solveInput(parsed, log, now);
  const today = now.date > si.horizon.start ? now.date : si.horizon.start;
  const plan = compile(si, coarse ? { lazy: { coarse, today }, fromToday: coarse.fromToday !== false } : {});
  const layout = coarse ? coarseLayout(plan, coarse, today, plan.lazy?.nearEnd) : null;
  const model = buildModel(plan, { coarse: layout });
  return { name, input: parsed, log, coarse, plan, layout, model };
}

export function makeCase(name: string): Case {
  if (name === "long") return build(name, structuredClone(longRun) as unknown as PlanInput, []);
  const { base, log } = january();
  const end = (e: string) => ({ ...structuredClone(base), horizon: { ...base.horizon, end: e } });
  if (name === "jan24") return build(name, end("2027-01-24"), log);
  if (name === "feb28c") return build(name, end("2027-02-28"), log, { near: "deadline" });
  if (name === "mar31c") return build(name, end("2027-03-31"), log, { near: "deadline" });
  if (name === "jun30c") return build(name, end("2027-06-30"), log, { near: "deadline" });
  throw new Error(`unknown case ${name}`);
}

export const CASES = (process.env.CASES ?? "long,jan24,mar31c").split(",");

type Highs = { solve(lp: string, o: object): { Status: string; ObjectiveValue: number; Columns: Record<string, { Primal?: number }> } };
/** a HiGHS instance whose log lines (when output_flag is on) are collected */
export async function highsWithLog(): Promise<{ highs: Highs; take(): string[] }> {
  let lines: string[] = [];
  const highs = await ((await import("highs")).default as unknown as (o: object) => Promise<Highs>)({
    print: (s: string) => lines.push(s),
    printErr: (s: string) => lines.push(s),
  });
  return {
    highs,
    take() {
      const l = lines;
      lines = [];
      return l;
    },
  };
}

export const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
