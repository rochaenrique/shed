// How much a re-plan moves away from the accepted plan after a small edit (planning/two-level.md "A stable
// boundary", "The accepted plan per cell"), on the January draft with its end moved. The plan is accepted once
// (per variant), then each edit is re-planned on its own against it. Prints, per edit and variant: the near
// window's end, hours moved per task-day in the accepted plan's near window (from the re-plan's today), hours
// moved per task-day over all days, and "changes since accepted" (far cells by their totals). Counts only.
// Usage: NOW=2026-12-11 npx jiti planning/two-level/churn.ts [end] [variants] [edits]
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule, type Schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import { acceptEntry, changesSinceAccepted } from "../../src/core/accept";
import { addDays } from "../../src/core/dates";
import type { CoarseOptions } from "../../src/core/coarse";
import type { LogEntry } from "../../src/core/log";
import type { PlanInput } from "../../src/core/schema";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const now = { date: process.env.NOW ?? "2026-12-11", minute: 900 };
const end = process.argv[2] ?? "2027-03-31";
const base: PlanInput = { ...structuredClone(headNode(f.tree).inputs), horizon: { ...headNode(f.tree).inputs.horizon, end } };
const solver = createNodeSolver();
const limit = Number(process.env.LIMIT ?? 20);
const B: CoarseOptions = { near: "deadline", relaxFix: false };
const variants: Record<string, CoarseOptions> = { before: { ...B, hold: 0 }, hold: B };
const own = base.work.filter((w) => w.deadline && w.deadline >= now.date && !w.id.includes("@") && w.demand.kind === "fixed" && !w.repeat);
const latest = own.reduce((a, w) => (w.deadline! > a.deadline! ? w : a));
const plain = (id: string, hours: number, deadline: string): PlanInput["work"][number] => ({ id, name: id, color: "#60a5fa", demand: { kind: "fixed", hours }, deadline });
type Edit = { plan: PlanInput; now: typeof now };
const edits: Record<string, (nearEnd: string) => Edit> = {
  same: () => ({ plan: base, now }),
  // a new task due a week inside the near window's end / five days past it
  addInside: (ne) => ({ plan: { ...base, work: [...base.work, plain("new-in", 3, addDays(ne, -7))] }, now }),
  addLater: (ne) => ({ plan: { ...base, work: [...base.work, plain("new-late", 3, addDays(ne, 5))] }, now }),
  // the latest own deadline a week earlier, or that task gone
  earlier: () => ({ plan: { ...base, work: base.work.map((w) => (w.id === latest.id ? { ...w, deadline: addDays(w.deadline!, -7) } : w)) }, now }),
  gone: () => ({ plan: { ...base, work: base.work.map((w) => (w.id === latest.id ? { ...w, status: "dropped" as const } : w)) }, now }),
  // today moves on
  day1: () => ({ plan: base, now: { ...now, date: addDays(now.date, 1) } }),
  day3: () => ({ plan: base, now: { ...now, date: addDays(now.date, 3) } }),
  day7: () => ({ plan: base, now: { ...now, date: addDays(now.date, 7) } }),
};
const which = (process.argv[4] ?? Object.keys(edits).join(",")).split(",");
const vs = (process.argv[3] ?? "before,hold").split(",");

function moved(s: Schedule, acc: Extract<LogEntry, { kind: "accept" }>, from: string, to: string) {
  const was = new Map<string, number>();
  for (const a of acc.alloc) was.set(`${a.workId}|${a.date}`, (was.get(`${a.workId}|${a.date}`) ?? 0) + a.hours);
  let h = 0;
  s.buckets.forEach((b, i) =>
    s.days.forEach((d, j) => {
      if (d.date < from || d.date > to) return;
      const k = `${b.id}|${d.date}`;
      h += Math.abs(s.alloc[i][j] - (was.get(k) ?? 0));
      was.delete(k);
    }),
  );
  for (const [k, x] of was) if (k.split("|")[1] >= from && k.split("|")[1] <= to) h += x;
  return h;
}

const accepted: Record<string, { s: Schedule; acc: Extract<LogEntry, { kind: "accept" }> }> = {};
for (const v of vs) {
  const s = await schedule(base, solver, log, { now, coarse: variants[v], solve: { timeLimitSec: limit } });
  accepted[v] = { s, acc: acceptEntry(s, now.date) as Extract<LogEntry, { kind: "accept" }> };
  console.log(`# ${v}: accepted, near to ${s.stats.coarse?.nearEnd}, ${s.solverStatus}`);
}
for (const e of which)
  for (const v of vs) {
    const { acc } = accepted[v];
    const { plan, now: at } = edits[e](acc.near!);
    const t = performance.now();
    const s = await schedule(plan, solver, [...log, acc], { now: at, coarse: variants[v], solve: { timeLimitSec: limit } });
    const ms = performance.now() - t;
    const near = moved(s, acc, at.date, acc.near!);
    const all = moved(s, acc, at.date, end);
    const ch = changesSinceAccepted(s, acc, at.date).flatMap((c) => [...c.less, ...c.more]);
    console.log([e, v, `near to ${s.stats.coarse?.nearEnd}`, `near moved ${near.toFixed(2)}`, `all days moved ${all.toFixed(2)}`, `changes ${ch.length} (${ch.reduce((a, x) => a + x.hours, 0).toFixed(2)} h)`, s.solverStatus, `${(ms / 1000).toFixed(1)} s`].join("\t"));
  }
