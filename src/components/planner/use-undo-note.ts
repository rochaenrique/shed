"use client";

import { useState } from "react";
import type { PlanInput } from "@/core/schema";

/**
 * What was just done, with its Undo beside it ("Deleted Lunch. Undo"). Undo takes back the last change of the
 * plan, so the note goes as soon as the plan changes again: by another edit, or by an undo from elsewhere.
 */
export function useUndoNote(inputs: PlanInput): [string | null, (text: string | null) => void] {
  // the plan when it was said (the change itself may come a render later), then the plan with the change
  const [note, setNote] = useState<{ text: string; before: PlanInput; after?: PlanInput } | null>(null);
  if (note && !note.after && inputs !== note.before) setNote({ ...note, after: inputs });
  else if (note?.after && inputs !== note.after) setNote(null);
  return [note?.text ?? null, (text) => setNote(text === null ? null : { text, before: inputs })];
}
