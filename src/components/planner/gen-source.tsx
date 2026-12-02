"use client";

import { generatedSource, splitGenName, type GeneratedSource } from "@/core/gen-name";
import type { PlanInput } from "@/core/schema";

/**
 * A generated task's name, split: the base name, and the ↻ chip (with its date
 * or week) that opens what made it: the class in Schedule → Dates, or the
 * repeating task in Projects. Renders the plain name for other tasks.
 */
export function genNameParts(inputs: Pick<PlanInput, "events" | "work">, id: string | undefined, name: string, onSource?: (s: GeneratedSource) => void) {
  const parts = splitGenName(name);
  const src = id ? generatedSource(inputs, id) : null;
  if (!parts) return { base: name, chip: null };
  const title = src?.kind === "event" ? "Made by a class or event: open it in Schedule" : src?.kind === "work" ? "A repeating task: open it in Projects" : "Generated";
  const chip = (
    <button
      type="button"
      disabled={!src || !onSource}
      onClick={(e) => {
        e.stopPropagation();
        if (src && onSource) onSource(src);
      }}
      title={title}
      aria-label={`${title} (${parts.tag || "generated"})`}
      className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-500/10 px-1 text-[11px] font-normal text-sky-300 hover:bg-sky-500/20 disabled:hover:bg-sky-500/10"
    >
      <span aria-hidden>↻</span>
      {parts.tag && <span className="tabular-nums">{parts.tag}</span>}
    </button>
  );
  return { base: parts.base, chip };
}
