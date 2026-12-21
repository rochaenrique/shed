"use client";

import { CalendarClock } from "lucide-react";
import { formatShort } from "@/core/dates";
import { generatedWork } from "@/core/generate";
import { fmtH } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { genNameParts } from "./gen-source";

/**
 * The tasks single events make ("Pack" before a trip), under the outline: each is its own task (planned, shown in
 * Today and the task browser with the ↻ chip that opens its event), kept here only to be seen. Repeating events'
 * tasks are one line per project instead (work-panel's GeneratedLine), and tasks of an event in a project sit in it.
 * Not stored: delete or move the event and they follow.
 */
export function EventTasks({ inputs, onShowDay, onOpenEvent }: { inputs: PlanInput; onShowDay?: (date: string, workId: string) => void; onOpenEvent?: () => void }) {
  const once = new Map(inputs.events.filter((e) => e.date && !e.project && e.generates?.length).map((e) => [e.id, e]));
  if (!once.size) return null;
  const tasks = generatedWork(inputs).filter((w) => w.parent?.startsWith("gen:") && once.has(w.parent.slice(4)));
  if (!tasks.length) return null;
  const byEvent = Map.groupBy(tasks, (w) => w.parent!.slice(4));
  return (
    <div className="mt-2 flex flex-col gap-0.5" aria-label="Tasks made by events">
      <div className="px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase" title="Tasks that single events make; they follow the event when it moves">
        Made by events
      </div>
      {[...byEvent].map(([id, list]) => {
        const e = once.get(id)!;
        return (
          <div key={id} className="flex flex-col">
            <button type="button" onClick={onOpenEvent} disabled={!onOpenEvent} className="flex items-center gap-1.5 px-1 py-0.5 text-left text-xs text-muted-foreground hover:text-foreground" title="Open its events in Setup">
              <CalendarClock className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{e.title}</span>
              <span className="tabular-nums">{formatShort(e.date!)}</span>
            </button>
            {list
              .sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""))
              .map((w) => {
                const { base, chip } = genNameParts(inputs, w.id, w.name);
                // the ↻ chip is a button of its own, so the row can't be one
                return (
                  <div key={w.id} className="flex items-center gap-1.5 rounded-md py-0.5 pr-1 pl-5 text-xs hover:bg-muted/40">
                    <button type="button" onClick={() => w.deadline && onShowDay?.(w.deadline, w.id)} className="min-w-0 flex-1 truncate text-left" title="Show it in the calendar">
                      {base}
                    </button>
                    {chip}
                    <span className="shrink-0 text-muted-foreground tabular-nums">{w.demand.kind === "fixed" ? fmtH(w.demand.hours) : ""}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{w.deadline ? `due ${formatShort(w.deadline)}` : ""}</span>
                  </div>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}
