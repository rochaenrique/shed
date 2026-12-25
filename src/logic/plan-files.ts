import { onWholePlan } from "@/core/archive";
import type { ISODate } from "@/core/dates";
import { EXAMPLES, emptyPlan } from "@/core/examples";
import { mergePlanFiles } from "@/core/handoff";
import type { VersionTree } from "@/core/history";
import { resolveHorizon } from "@/core/horizon";
import type { LogEntry } from "@/core/log";
import { exportPlanJSON, importPlanJSON, type PlanFile } from "@/core/plan-file";
import type { PlanInput } from "@/core/schema";
import { hoursTyped } from "./list-day";
import { confirmIt, tellIt, type AskFor } from "./questions";
import type { Update } from "./session";

/** What the File menu does with plans: a plan file opened, merged or written, an example loaded, the plan cleared. */

/** A plan as it's read: a rolling end computed from today (core/horizon.ts). The same object for the same plan and day. */
export const planAsRead = (inputs: PlanInput, today: ISODate): PlanInput => resolveHorizon(inputs, today);

/** A plan file's text (picked with Import, opened in the desktop app, or from its File menu). */
export function openPlanText(text: string, open: PlanFile, replacePlan: (t: VersionTree, log?: LogEntry[]) => void) {
  try {
    const file = importPlanJSON(text);
    // the same plan from another device merges (phone ↔ laptop handoff); a different plan replaces this one
    if (file.tree.planId === open.tree.planId) {
      const r = mergePlanFiles(open, file);
      replacePlan(r.file.tree, r.file.log);
      void tellIt("Plan merged", r.message);
    } else
      void confirmIt({ title: "Open this plan?", message: "The file is a different plan: it replaces the one open now. Undo brings this one back.", ok: "Open" }).then((ok) => ok && replacePlan(file.tree, file.log));
  } catch (err) {
    void tellIt("Can't open this file", (err as Error).message);
  }
}

/** The plan with every version, as its file has it. */
export const wholePlanText = (plan: PlanFile) => exportPlanJSON(plan);

/** The edit that puts an example in the plan's place (its undo brings the plan back); null for one that isn't there. */
export function exampleInPlace(id: string, start: ISODate) {
  const x = EXAMPLES.find((e) => e.id === id);
  return x ? onWholePlan(() => x.make(start)) : null;
}
/** The edit that starts a plan with only hours: every day a List day of this many, from today on, with no end. The routine stays there for later. */
export const hoursOnlyPlan = (today: ISODate, hours: number) =>
  onWholePlan(() => {
    const p = emptyPlan(today);
    return { ...p, name: "My days", dayKind: "list" as const, horizon: { ...p.horizon, rolling: true as const }, capacity: { ...p.capacity, weekday: Array.from({ length: 7 }, () => hours) }, modifiers: { ...p.modifiers, minSession: 0.25 } };
  });
/** Asks the one thing it takes: how many hours a day. */
export async function startWithHours({ ask, update, today }: { ask: AskFor; update: Update; today: ISODate }): Promise<boolean> {
  const v = await ask({
    title: "A new plan: about how many hours a day?",
    hint: "That is all it takes: every day gets an ordered list of tasks, with no clock times. Each day can have other hours, and a routine can come later. It replaces the plan open now; Undo brings that one back.",
    fields: [{ label: "Hours a day", value: "3h", placeholder: "3h" }],
    check: ([x]) => (hoursTyped(x) ? null : "A length: 3h, 2h30, 90m."),
    ok: "Start",
  });
  const h = v && hoursTyped(v[0]);
  if (!h) return false;
  update(hoursOnlyPlan(today, h));
  return true;
}
/** The edit that empties the plan (its undo brings it back). */
export const clearedPlan = (start: ISODate) => onWholePlan(() => emptyPlan(start));

/**
 * The current version's number: its place among all versions in the order
 * they were made (1 = the first). Fixed for each version, so undoing to an
 * older one gives its old number, and newer edits always get higher ones.
 */
export function versionNumber(tree: VersionTree): number {
  const head = tree.nodes[tree.head];
  return Object.values(tree.nodes).filter((n) => n.createdAt < head.createdAt || (n.createdAt === head.createdAt && n.id <= head.id)).length;
}

/** "My plan v23.shed.json" (with the branch when it isn't main), so saved files say which is newer. The desktop app saves ".shed" (it opens those). */
export function exportName(name: string, tree: VersionTree, ext = ".shed.json"): string {
  const n = versionNumber(tree);
  const branch = tree.currentBranch;
  const safe = (name || "plan").replace(/[\\/:*?"<>|]+/g, "-").trim() || "plan";
  return `${safe}${branch && branch !== "main" ? ` (${branch})` : ""} v${n}${ext}`;
}
