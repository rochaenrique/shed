import { parsePlanText, planToText } from "@/core/plan-text";
import type { PlanInput } from "@/core/schema";
import { PALETTE, uid } from "./ids";

/** The whole plan as one text (core/plan-text.ts), to read, change and load back. */

export const planText = (inputs: PlanInput) => planToText(inputs);
/** The plan a text says, or what is wrong with it by line. What the text doesn't have is kept from `inputs`. */
export const readPlan = (text: string, inputs: PlanInput) => parsePlanText(text, { base: inputs, palette: PALETTE, newId: uid });
/** Whether what was read is another plan than the one `source` is the text of. */
export const isOtherPlan = (read: ReturnType<typeof readPlan>, source: string) => read.ok && planToText(read.value) !== source;

/** The text's sections: the line each "# name" header is on, and how many lines it holds. */
export function textSections(text: string): { name: string; at: number; lines: number }[] {
  const out: { name: string; at: number; lines: number }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const m = /^#\s*(.+?)\s*$/.exec(line);
    if (m) out.push({ name: m[1], at, lines: 0 });
    else if (out.length && line.trim()) out[out.length - 1].lines++;
    at += line.length + 1;
  }
  return out;
}
