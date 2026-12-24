import { generatedWork } from "@/core/generate";
import type { PlanInput } from "@/core/schema";

/** The tasks that single events outside any project make, under the event each comes from, the first due first. */
export function singleEventTasks(inputs: PlanInput) {
  const once = new Map(inputs.events.filter((e) => e.date && !e.project && e.generates?.length).map((e) => [e.id, e]));
  if (!once.size) return [];
  const tasks = generatedWork(inputs).filter((w) => w.parent?.startsWith("gen:") && once.has(w.parent.slice(4)));
  return [...Map.groupBy(tasks, (w) => w.parent!.slice(4))].map(([id, list]) => ({ event: once.get(id)!, tasks: list.sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? "")) }));
}
