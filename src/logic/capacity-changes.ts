import type { CapacityException, PlanInput, StatRule } from "@/core/schema";
import { exceptionsToText, parseExceptionsText, parseStatsText, statsToText } from "@/core/text-format";
import { uid } from "./ids";

/**
 * What changes the typical week's time: known changes on dates ("Dec 24 −2h"), and approximate rules for what will
 * happen but not when ("3 family dinners of 2h").
 */

// ───────────── known changes ─────────────

/** Painted days are managed on the timeline, and kept apart from the typed changes. */
const painted = (e: CapacityException) => e.id.startsWith("paint-");
export const typedChanges = (inputs: PlanInput) => inputs.capacity.exceptions.filter((e) => !painted(e));
export const knownChangesText = (list: CapacityException[]) => exceptionsToText(list);
export const readKnownChanges = (text: string, existing: CapacityException[]) => parseExceptionsText(text, existing, uid);
/** The typed changes, then the painted days as they were. */
export const setTypedChanges = (d: PlanInput, list: CapacityException[]) => void (d.capacity.exceptions = [...list, ...d.capacity.exceptions.filter(painted)]);

export function editKnownChange(d: PlanInput, id: string, patch: Partial<CapacityException>) {
  const e = d.capacity.exceptions.find((x) => x.id === id);
  if (e) Object.assign(e, patch);
}
export const removeKnownChange = (d: PlanInput, id: string) => void (d.capacity.exceptions = d.capacity.exceptions.filter((x) => x.id !== id));
/** What it does (set, add, scale, windows), with a value to start from. */
export const changeDoes = (op: CapacityException["op"]): Partial<CapacityException> => ({ op, value: op === "mul" ? 0.5 : op === "add" ? -2 : 0, ...(op === "windows" && { windows: ["09:00-12:00"] }) });
/** "10:00-11:00, 21:00-23:00": the windows that can be read. */
export const readWindows = (text: string) =>
  text
    .split(",")
    .map((x) => x.trim().replace(/\s+/g, ""))
    .filter((x) => /^\d\d:\d\d-\d\d:\d\d$/.test(x) && x.slice(6) > x.slice(0, 5));

/** One end of its dates; the other goes with it when it would be past it. */
export const fromOn = (x: { to: string }, from: string) => ({ from, to: from > x.to ? from : x.to });
export const toOn = (x: { from: string }, to: string) => ({ to, from: to < x.from ? to : x.from });

// ───────────── approximate rules ─────────────

/** Two dinners of 2h, somewhere in the plan, to change from there. */
export const addEventsRule = (d: PlanInput) => void d.capacity.stats.push({ id: uid(), kind: "occurrences", count: 2, hoursEach: 2, from: d.horizon.start, to: d.horizon.end, label: "Dinners" });
/** 80% of days are full, the rest 3h, to change from there. */
export const addDaysRule = (d: PlanInput) => void d.capacity.stats.push({ id: uid(), kind: "fraction", fullFraction: 0.8, reducedHours: 3, from: d.horizon.start, to: d.horizon.end, label: "" });
export function editRule(d: PlanInput, id: string, patch: Partial<StatRule>) {
  const r = d.capacity.stats.find((x) => x.id === id);
  if (r) Object.assign(r, patch);
}
export const removeRule = (d: PlanInput, id: string) => void (d.capacity.stats = d.capacity.stats.filter((x) => x.id !== id));

/** A rule's one line: its name (or what it says) and what it costs. */
export const ruleLine = (r: StatRule) => {
  const cost = r.kind === "occurrences" ? `${r.count} × ${r.hoursEach}h` : `rest ${r.reducedHours}h`;
  return { name: r.label || (r.kind === "occurrences" ? cost : `${Math.round(r.fullFraction * 100)}% full days`), cost };
};

export const rulesText = (list: StatRule[], horizon: PlanInput["horizon"]) => statsToText(list, horizon);
export const readRules = (text: string, existing: StatRule[], horizon: PlanInput["horizon"]) => parseStatsText(text, existing, horizon, uid);
export const setRules = (d: PlanInput, list: StatRule[]) => void (d.capacity.stats = list);
