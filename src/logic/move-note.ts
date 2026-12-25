import { moveNote } from "@/core/move-note";
import type { PlanInput } from "@/core/schema";

/** The plan as a view saw it, and how many edits had been made by then. */
export interface Seen {
  inputs: PlanInput;
  edits: number;
}
/** What to say of a move that leaves something at odds; null when nothing is, or when it wasn't an edit (an undo, a sync). */
export const moveSays = (was: Seen, now: Seen): string | null => (was.edits !== now.edits ? moveNote(was.inputs, now.inputs) : null);
