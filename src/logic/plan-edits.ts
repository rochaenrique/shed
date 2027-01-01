import { todayISO, type ISODate } from "@/core/dates";
import { editsTogether } from "@/core/archive";
import { applyFix, type Fix } from "@/core/overcommit";
import type { PlanInput } from "@/core/schema";

/** Small edits of the plan, the same from a view and from a command. */

/** Several edits as one, for one Undo. */
export { editsTogether };

/** Where a new cycle starts: today, or the plan's start when that is still to come. */
export const newCycleStart = (inputs: Pick<PlanInput, "horizon">): ISODate => (todayISO() > inputs.horizon.start ? todayISO() : inputs.horizon.start);

/** One of the ways to fit a plan with more work than time. */
export const fixPlan = (d: PlanInput, fix: Fix) => applyFix(d, fix);
