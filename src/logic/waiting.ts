import type { ISODate } from "@/core/dates";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { letOverlap, waitingGroups, type WaitingGroup } from "@/core/waiting";

export type { WaitingGroup };

/** The repeating groups held up by an occurrence that was missed. */
export const heldGroups = (inputs: Pick<PlanInput, "work">, sched: Schedule | null, today: ISODate): WaitingGroup[] => waitingGroups(inputs, sched, today);
/** Lets one go on: each of its occurrences starts without waiting for the one before. */
export const letGoOn = (d: PlanInput, g: WaitingGroup) => letOverlap(d, [g.id]);
