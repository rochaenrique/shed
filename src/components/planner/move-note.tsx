"use client";

import { X } from "lucide-react";
import { useCallback, useState } from "react";
import { moveNote } from "@/core/move-note";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { useUndoNote } from "./use-undo-note";
import type { Update } from "@/logic/session";

/** `update`, and how many edits it made: a move is read from the plan before and after one, whatever made it (an undo or a sync isn't one). */
export function useEdits(update: Update): [Update, number] {
  const [edits, setEdits] = useState(0);
  const edit = useCallback<Update>(
    (...a) => {
      setEdits((n) => n + 1);
      update(...a);
    },
    [update],
  );
  return [edit, edits];
}

/**
 * "Moved to Chores. It keeps its own place, Library; Chores is at Home. Undo" (core/move-note.ts), after any edit
 * that moved a task: a drag, Move to…, the project list, a key, a command. `inline`: a line in the palette's tree,
 * which is over the page and its note.
 */
export function MoveNote({ inputs, edits, onUndo, inline = false }: { inputs: PlanInput; edits: number; onUndo: () => void; inline?: boolean }) {
  // the plan as last seen: the note is told of a change with the plan from before it
  const [was, setWas] = useState({ inputs, edits });
  const [text, setText] = useUndoNote(was.inputs);
  if (was.inputs !== inputs || was.edits !== edits) {
    setWas({ inputs, edits });
    const say = was.edits !== edits ? moveNote(was.inputs, inputs) : null;
    if (say) setText(say);
  }
  if (!text) return null;
  return (
    <div
      role="status"
      data-testid="move-note"
      className={cn("flex items-start gap-3 text-xs", !inline && "fixed inset-x-2 bottom-32 z-40 mx-auto w-fit max-w-[min(40rem,calc(100vw-1rem))] rounded-lg border border-border bg-popover px-3 py-2 shadow-xl")}
    >
      <span className="min-w-0">{text}</span>
      <button type="button" className="shrink-0 font-medium text-sky-300 underline-offset-2 hover:underline" onClick={onUndo}>
        Undo
      </button>
      <button type="button" aria-label="Close the note" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setText(null)}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}
