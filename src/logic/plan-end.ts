import { COARSE_AUTO_DAYS, coarseOn, type CoarseMode } from "@/core/coarse";
import { daysBetweenInclusive, formatShort, todayISO, type ISODate } from "@/core/dates";
import { applyEndMove, endMoveReview, rollingKeep, suggestedEnds, type EndMove } from "@/core/end-move";
import { fixedEndFor, rollingEnd } from "@/core/horizon";
import type { PlanInput } from "@/core/schema";

export type { CoarseMode };

/**
 * The plan's end (Plan settings): a date, or rolling (two years from today, always). Moving it later asks first what
 * should stay with the old end (TODO "Before more days" A4). And how far days are planned, which a long plan needs.
 */

/** The review of a later end: what changes, and what to keep to the old end. Nothing moves until it's applied. */
export type EndMoveState = { m: EndMove; drifting: boolean; repeats: boolean; classes: boolean; rolling?: boolean };

/** What an end on `date` has to ask, keeping what was chosen for another date; null when there is nothing to ask. */
export function reviewEnd(inputs: PlanInput, date: ISODate): ((prev: EndMoveState | null) => EndMoveState) | null {
  const m = endMoveReview(inputs, date);
  return m && ((prev) => ({ m, drifting: prev?.drifting ?? true, repeats: prev?.repeats ?? false, classes: prev?.classes ?? false }));
}
/** A rolling end (horizon.ts) goes through the same review, once: at its date two years out. */
export function reviewRolling(inputs: PlanInput): EndMoveState | null {
  const today = todayISO();
  const m = endMoveReview(inputs, rollingEnd(today, inputs.horizon.start));
  return m && { m, rolling: true, ...rollingKeep(m, today) };
}

/** A date picked makes the end fixed (also from a rolling one). */
export const endOn = (d: PlanInput, date: ISODate) => void ((d.horizon.end = date), delete d.horizon.rolling);
/** The end reviewed, with what was chosen to keep. */
export const applyEnd = (d: PlanInput, s: EndMoveState) => applyEndMove(d, s.m, s, s.rolling);
/** A rolling end back on a date of its own. */
export const stopRolling = (d: PlanInput) => endOn(d, fixedEndFor(d, todayISO()));
export const startRolling = (d: PlanInput) => void (d.horizon.rolling = true);

/** Longer plans (TODO "Before more days"): the ends worth taking, and what a long one costs. `end`: the one being looked at. */
export function endChoices(inputs: PlanInput, end: ISODate, today: ISODate) {
  const ends = suggestedEnds(inputs);
  const weeks = Math.round(daysBetweenInclusive(inputs.horizon.start, end) / 7);
  const long = weeks > 8;
  return { ends, weeks, long, byWeek: long && coarseOn({ ...inputs, horizon: { ...inputs.horizon, end } }, today) };
}

/** What the review says: the title, each thing that can stay with the old end, and what is planned too from then on. */
export function endMoveText({ m, rolling }: EndMoveState) {
  const names = (xs: { name: string }[]) => `${xs.slice(0, 4).map((x) => x.name).join(", ")}${xs.length > 4 ? `, and ${xs.length - 4} more` : ""}`;
  const old = formatShort(m.oldEnd);
  const choice = (key: "drifting" | "repeats" | "classes", xs: { name: string }[], text: string) => (xs.length ? [{ key, text, names: names(xs) }] : []);
  return {
    title: rolling ? `Making the end rolling: ${old} now, two years ahead from then on` : `Moving the end from ${old} to ${formatShort(m.newEnd)}`,
    choices: [
      ...choice("drifting", m.drifting, `Keep ${m.drifting.length === 1 ? "the task" : `${m.drifting.length} tasks`} with no deadline due ${old}, instead of the new end`),
      ...choice("repeats", m.openRepeats, `End ${m.openRepeats.length === 1 ? "the repeating or weekly task" : `${m.openRepeats.length} repeating or weekly tasks`} at ${old}`),
      ...choice("classes", m.openClasses, `End ${m.openClasses.length === 1 ? "the class" : `${m.openClasses.length} classes`} at ${old} (their prep and review too)`),
    ],
    nowPlanned: m.nowCounted.length > 0 ? names(m.nowCounted.map((x) => ({ name: `${x.name} (${formatShort(x.date)})` }))) : null,
  };
}

// ───────────── far days by week (core/coarse.ts) ─────────────

/** Auto plans far days by week in plans over this many weeks. */
export const AUTO_WEEKS = COARSE_AUTO_DAYS / 7;
export const farDays = (inputs: PlanInput, today: ISODate): { mode: CoarseMode; on: boolean } => ({ mode: inputs.coarse ?? "auto", on: coarseOn(inputs, today) });
export const setFarDays = (d: PlanInput, v: CoarseMode) => void (v === "auto" ? delete d.coarse : (d.coarse = v));
