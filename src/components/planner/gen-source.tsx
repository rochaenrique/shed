"use client";

import { generatedSource, shownTag, splitGenName, type GeneratedSource } from "@/core/gen-name";
import { todayISO } from "@/core/dates";
import type { PlanInput } from "@/core/schema";

/**
 * A generated task's name, split: the base name, and the ↻ chip (with its date
 * or week) that opens what made it: the class in Setup → Dates, or the
 * repeating task in Projects. Renders the plain name for other tasks.
 */
export function genNameParts(inputs: Pick<PlanInput, "events" | "work">, id: string | undefined, name: string, onSource?: (s: GeneratedSource) => void) {
  const parts = splitGenName(name);
  const src = id ? generatedSource(inputs, id) : null;
  if (!parts) return { base: name, chip: null };
  // a week shows as how far from this one ("next week")
  const shown = shownTag(parts.tag, todayISO());
  const title = src?.kind === "event" ? "Made by a class or event: open it in Schedule" : src?.kind === "work" ? "A repeating task: open it in Projects" : "Generated";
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
