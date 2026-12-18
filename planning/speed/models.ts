// Every model the speed work checks against: each example, both fixtures and (when its file is there) the January
// draft, day by day and with far days by week (the app's options), as schedule() builds them. Names never printed.
import { existsSync, readFileSync } from "node:fs";
import longRun from "../../src/core/fixtures/long-run.json";
import realRun from "../../src/core/fixtures/real-run.json";
import { EXAMPLES } from "../../src/core/examples";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { APP_COARSE, type CoarseOptions } from "../../src/core/coarse";
import type { PlanInput } from "../../src/core/schema";
import type { LogEntry } from "../../src/core/log";
import { JAN, build, type Case } from "./cases";

export interface ModelCase {
  name: string;
  input: PlanInput;
  log: LogEntry[];
  now: { date: string; minute: number };
  coarse?: CoarseOptions;
}

export function modelCases(o: { jan?: boolean } = {}): ModelCase[] {
  const out: ModelCase[] = [];
  const now = { date: "2026-12-07", minute: 9 * 60 };
  for (const e of EXAMPLES) {
    out.push({ name: e.id, input: e.make("2026-12-07"), log: [], now });
    out.push({ name: `${e.id}+coarse`, input: { ...e.make("2026-12-07"), coarse: "always" }, log: [], now, coarse: APP_COARSE });
  }
  const real = structuredClone(realRun) as unknown as PlanInput;
  out.push({ name: "real-run", input: real, log: [], now: { date: real.horizon.start, minute: 9 * 60 } });
  out.push({ name: "real-run+coarse", input: real, log: [], now: { date: real.horizon.start, minute: 9 * 60 }, coarse: APP_COARSE });
  const long = structuredClone(longRun) as unknown as PlanInput;
  const nowL = { date: "2026-12-11", minute: 15 * 60 };
  out.push({ name: "long", input: long, log: [], now: nowL });
  out.push({ name: "long+coarse", input: long, log: [], now: nowL, coarse: APP_COARSE });
  if (o.jan !== false && existsSync(JAN)) {
    const f = importPlanJSON(readFileSync(JAN, "utf8"), { trusted: true });
    const base = headNode(f.tree).inputs;
    const log = branchLog(f.tree, f.log);
    for (const end of ["2027-01-24", "2027-01-31", "2027-03-31"]) {
      const input = { ...structuredClone(base), horizon: { ...base.horizon, end } };
      out.push({ name: `jan-${end.slice(5)}`, input, log, now: nowL });
      out.push({ name: `jan-${end.slice(5)}+coarse`, input, log, now: nowL, coarse: APP_COARSE });
    }
  }
  return out;
}

/** compile + buildModel as schedule() does, at the case's own time */
export const buildCase = (c: ModelCase): Case => build(c.name, c.input, c.log, c.coarse, c.now);
