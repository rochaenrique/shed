import { todayISO, type ISODate } from "@/core/dates";
import { presetRange, rangeTitle, rangeUnit, REVIEW_PRESETS, stepRange, type ReviewPreset, type ReviewRange } from "@/core/review";

export type { ReviewRange };
type Plan = { horizon: { start: ISODate; end: ISODate } };

/** The dates Review covers: this week, until others are asked for. */
export const reviewedRange = (chosen: ReviewRange | null, { horizon }: Plan) => chosen ?? presetRange("this-week", todayISO(), horizon);
/** The dates asked for by name, or those next to the ones shown. */
export const askedRange = (ask: string, now: ReviewRange, { horizon }: Plan) => (ask === "next" || ask === "prev" ? stepRange(now, ask === "next" ? 1 : -1) : presetRange(ask as ReviewPreset, todayISO(), horizon));

/** The dates with another first or last day; the other end comes along when they'd cross. */
export const fromDay = (r: ReviewRange, from: ISODate): ReviewRange => ({ from, to: from > r.to ? from : r.to });
export const toDay = (r: ReviewRange, to: ISODate): ReviewRange => ({ from: to < r.from ? to : r.from, to });

/** What Review says of its dates: their title, the ones a press away and which of them it is, and how the lists call them. */
export function reviewDates(range: ReviewRange, today: ISODate, horizon: Plan["horizon"]) {
  const presets = REVIEW_PRESETS.map((p) => ({ ...p, range: presetRange(p.key, today, horizon) }));
  const preset = presets.find((p) => p.range.from === range.from && p.range.to === range.to);
  const unit = rangeUnit(range);
  // "Done this week", "Done last month"; other dates by their own name
  const when = preset ? (preset.key === "whole-plan" ? "in the whole plan" : preset.key === "last-4-weeks" ? "in the last 4 weeks" : preset.label.toLowerCase()) : `in ${unit === "week" ? "that week" : unit === "month" ? rangeTitle(range) : "these days"}`;
  return { title: rangeTitle(range), unit, presets, preset, when };
}
