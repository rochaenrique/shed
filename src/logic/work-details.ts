import type { LogEntry } from "@/core/log";
import type { Lock, PlanInput, Work } from "@/core/schema";
import { fixedBlocks, loggedOn } from "./task-facts";

/** What a task's details (the Selection view: task-fields.tsx) show and change: its repeat, the rules of its sessions, and where it is held in place. */

// ───────────────────────── its repeat and its parts ─────────────────────────

/** It comes back every week, or no more. */
export const setRepeating = (b: Work, on: boolean) => void (on ? (b.repeat = { every: 7 }) : delete b.repeat);
/** When an occurrence can be done: until the next one, on its day, or within some days (3, to start with). */
export function setRepeatWindow(b: Work, to: "next" | "day" | "within") {
  const next = { ...b.repeat! };
  if (to === "next") delete next.window;
  else next.window = to === "day" ? 0 : Math.min(3, next.every - 1);
  b.repeat = next;
}
/** Its parts one after the other; without that, occurrences can't overlap either. */
export const setInOrder = (b: Work, on: boolean) => void (on ? (b.inOrder = true) : (delete b.inOrder, delete b.overlap));

// ───────────────────────── the rules of its sessions ─────────────────────────

const RULES = ["minSession", "maxPerDay", "spread", "mixing", "when", "sitting"] as const;
/** Whether it has session rules of its own (else it takes its groups', or the plan's). */
export const hasSessionRules = (w: Work) => RULES.some((k) => w[k] !== undefined);
export function clearSessionRules(b: Work) {
  for (const k of RULES) delete b[k];
}
/** One end of how long a sitting is: the other follows when it must, and 0 clears both. */
export const setSitting = (b: Work, end: "min" | "max", v: number) =>
  void (b.sitting = v > 0 ? (end === "min" ? { min: v, max: Math.max(v, b.sitting?.max ?? v) } : { min: Math.min(v, b.sitting?.min ?? v), max: v }) : undefined);

// ───────────────────────── where it is held in place ─────────────────────────

/** Its fixed blocks (each with its place among the plan's, as they come there) and the time logged on it. */
export function heldAndLogged(locks: Lock[], log: LogEntry[], id: string) {
  const shown = new Set(fixedBlocks(locks, id));
  return { pins: locks.map((l, i) => ({ l, i })).filter(({ l }) => shown.has(l)), logged: loggedOn(log, id).filter((a) => a.hours > 0) };
}
/** All its blocks let go; those a time range made stay with it. */
export const unfixAll = (d: PlanInput, id: string) => void (d.locks = d.locks.filter((l) => l.workId !== id || !!l.slot));
