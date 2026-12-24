"use client";

import { useState } from "react";
import { Filter } from "lucide-react";
import type { CalendarEvent, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { routineCategories, routineProjects, showAllCategories, toggleCategory } from "@/logic/routine-filter";
import { useHiddenCategories } from "./use-stores";

/**
 * "Show": which categories the Routine calendar draws. A button opens a row of toggles (one per category of
 * the weekly events); every toggle is a button, so Tab and Space/Enter reach them. The palette has the same
 * choices ("Routine: hide lunch", "Routine: show all").
 */
export function RoutineFilter({ events, work = [] }: { events: CalendarEvent[]; work?: Work[] }) {
  const hidden = useHiddenCategories();
  const [open, setOpen] = useState(false);
  // kinds, then the projects the events belong to: one list of toggles, each hides its events
  const cats = [...routineCategories(events).map((c) => ({ ...c, label: c.key })), ...routineProjects(events, work).map((p) => ({ key: p.key, count: p.count, label: `#${p.name}` }))];
  if (!cats.length) return null;
  const off = cats.filter((c) => hidden.has(c.key)).length;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="routine-filter"
        onClick={() => setOpen((o) => !o)}
        title="Choose which kinds of event the calendar shows (only here, not in the plan)"
        className={cn("flex items-center gap-1 rounded-sm border px-2.5 py-1", off ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
      >
        <Filter className="size-3.5" />
        Show{off ? ` (${cats.length - off} of ${cats.length})` : ""}
      </button>
      {open && (
        <span id="routine-filter" role="group" aria-label="Show these kinds" className="flex flex-wrap items-center gap-1">
          {cats.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={!hidden.has(c.key)}
              onClick={() => toggleCategory(c.key)}
              title={hidden.has(c.key) ? `Show ${c.label}` : `Hide ${c.label}`}
              className={cn("rounded border px-1.5 py-0.5 text-[11px]", hidden.has(c.key) ? "border-border text-muted-foreground line-through" : "border-foreground/50 bg-muted text-foreground")}
            >
              {c.label} <span className="text-muted-foreground">{c.count}</span>
            </button>
          ))}
          {off > 0 && (
            <button type="button" onClick={showAllCategories} className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
              Show all
            </button>
          )}
        </span>
      )}
    </span>
  );
}
