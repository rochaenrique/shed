"use client";

import { todayISO } from "@/core/dates";
import type { GeneratedSource } from "@/core/gen-name";
import type { PlanInput } from "@/core/schema";
import { shownTag, splitGenName } from "@/logic/labels";
import { madeBy } from "@/logic/made-by";

/**
 * A generated task's name, split: the base name, and the ↻ chip (with its date
 * or week) that opens what made it: the class in the Calendar, or the
 * repeating task in Projects. Renders the plain name for other tasks.
 */
export function genNameParts(inputs: Pick<PlanInput, "events" | "work">, id: string | undefined, name: string, onSource?: (s: GeneratedSource) => void) {
  const parts = splitGenName(name);
  if (!parts) return { base: name, chip: null };
  const { source: src, title } = madeBy(inputs, id);
  // a week shows as how far from this one ("next week")
  const shown = shownTag(parts.tag, todayISO());
  const chip = (
    <button
      type="button"
      disabled={!src || !onSource}
      onClick={(e) => {
        e.stopPropagation();
        if (src && onSource) onSource(src);
      }}
      title={shown !== parts.tag ? `${title} (${parts.tag})` : title}
      aria-label={`${title} (${shown || "generated"})`}
      className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-500/10 px-1 text-[11px] font-normal text-sky-300 hover:bg-sky-500/20 disabled:hover:bg-sky-500/10"
    >
      <span aria-hidden>↻</span>
      {shown && <span className="tabular-nums">{shown}</span>}
    </button>
  );
  return { base: parts.base, chip };
}
