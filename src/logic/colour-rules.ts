import { colourWords } from "@/core/color-rules";
import type { CalendarEvent, ColorRule, Marker, PlanInput } from "@/core/schema";
import { RULE_COLORS } from "./colors";

/** The Calendar's colour rules, "exams are red" (core/color-rules.ts): the first that matches wins. */

/** The kinds a rule can match: those of the plan's events and markers. */
export const kindsToColour = (events: CalendarEvent[], markers: Marker[]) => colourWords(events, markers);

function editRules(d: PlanInput, fn: (list: ColorRule[]) => ColorRule[]) {
  const next = fn(d.colorRules ?? []);
  if (next.length) d.colorRules = next;
  else delete d.colorRules;
}

/** One for exams, in the next colour, to change from there. */
export const addColourRule = (d: PlanInput, id: string) => editRules(d, (list) => [...list, { id, by: "kind", match: "exam", color: RULE_COLORS[list.length % RULE_COLORS.length][1] }]);
export const changeColourRule = (d: PlanInput, id: string, patch: Partial<ColorRule>) => editRules(d, (list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
export const removeColourRule = (d: PlanInput, id: string) => editRules(d, (list) => list.filter((x) => x.id !== id));
/** The rules at two places swapped. */
export const swapColourRules = (d: PlanInput, i: number, j: number) =>
  editRules(d, (list) => {
    const out = [...list];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
