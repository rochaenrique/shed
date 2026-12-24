import { generatedSource, type GeneratedSource } from "@/core/gen-name";
import type { PlanInput } from "@/core/schema";

/** What made a generated task (an event's rule, or a repeating task), and how its ↻ chip says it; no source for one that isn't there any more. */
export function madeBy(inputs: Pick<PlanInput, "events" | "work">, id: string | undefined): { source: GeneratedSource | null; title: string } {
  const source = id ? generatedSource(inputs, id) : null;
  return { source, title: source?.kind === "event" ? "Made by a class or event: open it in Schedule" : source?.kind === "work" ? "A repeating task: open it in Projects" : "Generated" };
}
