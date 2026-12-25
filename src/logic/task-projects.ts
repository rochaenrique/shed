import type { LogEntry } from "@/core/log";
import { ensureProject, moveToProject, planSplit } from "@/core/projects";
import type { PlanInput, Work } from "@/core/schema";
import { projectRows, taskRows } from "@/core/task-rows";
import { PALETTE, uid } from "./ids";
import { confirmIt, type AskFor } from "./questions";
import type { Mutator, RecordLog } from "./session";

/** A task and the projects: which there are to pick from, moving it to one, and splitting it over several. */

/** The projects with their open tasks and hours, for a picker that needs no schedule. */
export const projectsToPick = (inputs: PlanInput, log: LogEntry[]) => projectRows(inputs, taskRows(inputs, null, log, inputs.horizon.start));

/** Into a project, last (null: in none). */
export const putInProject = (d: PlanInput, id: string, projectId: string | null) => moveToProject(d, id, projectId);
/** Into the project of that name, made when there is none. */
export const putInNewProject = (d: PlanInput, id: string, name: string) => moveToProject(d, id, ensureProject(d, name, uid, PALETTE).id);

/** Asks for projects and makes one copy of the task in each, after saying what each copy gets. */
export async function splitByProject(w: Work, { inputs, log, ask, update, record }: { inputs: PlanInput; log: LogEntry[]; ask: AskFor; update: (m: Mutator) => void; record: RecordLog }) {
  const a = await ask({
    title: `Split ${w.name} by project`,
    hint: "One task in each project; each keeps its own time and progress.",
    fields: [{ label: "Projects (comma separated)", value: (w.name.match(/[([]([^)\]]+)[)\]]\s*$/)?.[1] ?? "").trim(), placeholder: "SO, IRM" }],
    check: ([v]) => (v.split(",").some((x) => x.trim()) ? null : "Name at least one project."),
    ok: "Next",
  });
  const names = a?.[0].split(",").map((x) => x.trim()).filter(Boolean) ?? [];
  if (names.length === 0) return;
  // what each copy gets: its share of the time, and the logged hours, pins and accepted blocks in order (TODO 28)
  const plan = planSplit(inputs, log, w.id, names, uid, PALETTE);
  if (!(await confirmIt({ title: `Split “${w.name}” into one task per project?`, message: plan.summary.join("\n"), ok: "Split" }))) return;
  update((d) => plan.apply(d));
  if (plan.logEntries.length) record(plan.logEntries);
}
