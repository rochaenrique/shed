import { todayISO, type ISODate } from "@/core/dates";
import { presetRange, stepRange, type ReviewPreset, type ReviewRange } from "@/core/review";

export type { ReviewRange };
type Plan = { horizon: { start: ISODate; end: ISODate } };

/** The dates Review covers: this week, until others are asked for. */
export const reviewedRange = (chosen: ReviewRange | null, { horizon }: Plan) => chosen ?? presetRange("this-week", todayISO(), horizon);
/** The dates asked for by name, or those next to the ones shown. */
export const askedRange = (ask: string, now: ReviewRange, { horizon }: Plan) => (ask === "next" || ask === "prev" ? stepRange(now, ask === "next" ? 1 : -1) : presetRange(ask as ReviewPreset, todayISO(), horizon));
