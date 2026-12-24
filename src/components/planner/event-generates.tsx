"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CalendarEvent } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DurationField, InfoTip } from "./fields";
import { appendGenerator, changeGenerator, clearGenerators, generatorRows, removeGenerator, type GeneratorChange } from "@/logic/event-generates";
import type { Mutator } from "@/logic/session";

const sel = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs text-foreground";

/** A row's number of days. Emptied to type another number it waits: 0 on the way would lose "before" or "after". */
function DaysBox({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [empty, setEmpty] = useState(false);
  return (
    <input
      type="number"
      min={0}
      max={60}
      value={empty ? "" : value}
      aria-label="Days"
      className={cn(sel, "w-12")}
      onChange={(ev) => {
        setEmpty(ev.target.value === "");
        if (ev.target.value !== "") onChange(Math.max(0, Math.min(60, Math.round(Number(ev.target.value)) || 0)));
      }}
      onBlur={() => setEmpty(false)}
    />
  );
}

/**
 * "Generates tasks" in an event's editor: each row makes a task for every occurrence, with a name, a length and
 * an offset from the start or the end of the event ("Pack, 1h, 1 day before start"; "Review notes, 30m, 1 day
 * after end"). The tasks are not stored: planning makes them from the event, so moving or deleting it moves or
 * removes them, and each keeps its logged time under the row's id.
 */
export function GeneratesList({ e, update }: { e: CalendarEvent; update: (m: Mutator, key?: string) => void }) {
  const gens = generatorRows(e);
  return (
    <div className="flex flex-col gap-1.5 text-xs" role="group" aria-label={`Tasks ${e.title} generates`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 font-medium text-muted-foreground">
          Generates tasks
          <InfoTip>
            A task made for each time this happens, with its own window: &quot;Pack, 1h, 1 day before start&quot;. It follows the event when it moves and goes when it does; it is planned like any other task.
          </InfoTip>
        </span>
        <div className="flex gap-1">
          {gens.length > 0 && (
            <Button size="xs" variant="ghost" onClick={() => update((d) => clearGenerators(d, e.id))} title="Stop this event making tasks">
              Clear
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            onClick={(ev) => {
              const list = ev.currentTarget.closest("[role=group]");
              update((d) => appendGenerator(d, e.id));
              // its name, ready to type over
              requestAnimationFrame(() => [...(list?.querySelectorAll<HTMLInputElement>('[aria-label="Task name"]') ?? [])].at(-1)?.select());
            }}
          >
            <Plus /> Add a task
          </Button>
        </div>
      </div>
      {gens.map((g, k) => {
        const { tag, day, lands } = g;
        const row = (to: GeneratorChange, key?: string) => update((d) => changeGenerator(d, e.id, k, to), key && `${key}-${e.id}-${tag}`);
        return (
          <div key={tag} className="flex flex-wrap items-center gap-1" role="group" aria-label={`Task ${g.name || k + 1}`}>
            <Input className="h-7 min-w-24 flex-1 px-2 text-xs" value={g.name} placeholder="Pack" aria-label="Task name" onChange={(ev) => row({ name: ev.target.value }, "gen-n")} />
            <DurationField aria-label="Task length" value={g.hours} min={0} className="w-20" onChange={(v) => row({ hours: v }, "gen-h")} />
            {day ? (
              <>
                <DaysBox value={day.days} onChange={(n) => row({ days: n, on: day.on })} />
                <span className="text-muted-foreground">{day.days === 1 ? "day" : "days"}</span>
                {day.days > 0 && (
                  <select
                    aria-label="Before or after"
                    value={day.side}
                    className={sel}
                    onChange={(ev) => row({ side: ev.target.value as "before" | "after" })}
                  >
                    <option value="before">before</option>
                    <option value="after">after</option>
                  </select>
                )}
                {/* the same day: ahead of it starting, or once it is over */}
                <select aria-label="From the start or the end" value={day.edge} className={sel} onChange={(ev) => row({ edge: ev.target.value as "start" | "end" })}>
                  <option value="start">{day.days === 0 ? "before start" : "start"}</option>
                  <option value="end">{day.days === 0 ? "after end" : "end"}</option>
                </select>
              </>
            ) : (
              <span className="text-muted-foreground" title="A longer window or one that ends at the next occurrence: edit it in the events' text.">
                {g.window}
              </span>
            )}
            {lands && <span className="text-muted-foreground tabular-nums">→ {lands}</span>}
            <Button size="icon-xs" variant="ghost" aria-label={`Remove task ${g.name || k + 1}`} className="hover:text-red-300" onClick={() => update((d) => removeGenerator(d, e.id, k))}>
              <Trash2 />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
