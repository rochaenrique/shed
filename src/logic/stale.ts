import { archiveWork, onWholePlan, readArchiveAfter } from "@/core/archive";
import type { ISODate } from "@/core/dates";
import { ancestry } from "@/core/history";
import type { PlanInput } from "@/core/schema";
import { STALE_DAYS, staleTasks, type StaleTask } from "@/core/stale";
import type { InsightsOf } from "./insights";
import type { Mutator } from "./session";

/** Going stale (core/stale.ts, DESIGN §3.14): the list in Review, and what can be done with each task of it. */
export const reviewStale = (o: Pick<InsightsOf, "inputs" | "log" | "tree" | "today">): StaleTask[] => staleTasks(o.inputs, o.log, o.tree && ancestry(o.tree, o.tree.head).map((n) => ({ at: n.createdAt, inputs: n.inputs })), o.today);

const daysOf = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
/** "3 tasks going stale: untouched for 15 days or more" */
export const staleLine = (n: number, inputs: PlanInput) => `${n} ${n === 1 ? "task" : "tasks"} going stale: untouched for ${daysOf(Number(staleAfter(inputs)))} or more`;
export const untouched = (x: Pick<StaleTask, "days">) => `untouched for ${daysOf(x.days)}`;
export const staleEmpty = (inputs: PlanInput) => (staleAfter(inputs) === "never" ? "Off (Settings, List untouched tasks)." : `Nothing: every open task was edited, worked on or kept in the last ${daysOf(Number(staleAfter(inputs)))}.`);

/** Still wanted as it is: its days count from today again. */
export function keepTask(d: PlanInput, id: string, today: ISODate) {
  const w = d.work.find((x) => x.id === id);
  if (w) w.kept = today;
}

/** Let go: dropped, and out of the views at once. A part of a project is only dropped; it leaves with its project. */
export const letGo = (ids: string[], today: ISODate): Mutator =>
  onWholePlan((d: PlanInput) => {
    for (const w of d.work) {
      if (!ids.includes(w.id)) continue;
      w.status = "dropped";
      if (!w.parent) archiveWork(d, w.id, today);
    }
  });
export const letGoText = (name: string, part: boolean) => (part ? `“${name}” is dropped. It is archived with its project.` : `“${name}” is dropped and archived. Undo brings it back.`);

// ---- the setting

export const staleAfter = (inputs: Pick<PlanInput, "staleAfter">): number | "never" => inputs.staleAfter ?? STALE_DAYS;
/** The usual number isn't written down. */
export function setStaleAfter(d: PlanInput, v: number | "never") {
  if (v === STALE_DAYS) delete d.staleAfter;
  else d.staleAfter = v;
}
/** List them after the usual number of days, or never. */
export const listUntouched = (d: PlanInput, on: boolean) => setStaleAfter(d, on ? STALE_DAYS : "never");
/** "15", "15 days", "never"; null: can't be read. */
export const readStaleAfter = readArchiveAfter;
