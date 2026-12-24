"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays, formatShort } from "@/core/dates";
import { generatorWindowText } from "@/core/gen-text";
import { spanDays } from "@/core/events";
import { genTag, withGenIds, type Generator } from "@/core/generate";
import type { CalendarEvent } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DurationField, InfoTip } from "./fields";
import { uid } from "@/logic/ids";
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

/** A new row: "Pack", an hour, the day before the event starts. */
export const newGenerator = (): Generator => ({ id: `g${uid()}`, name: "Pack", hours: 1, from: -1, to: -1, edge: "start" });

/**
 * Add a task to an event (a generator), keeping the ids of the ones it has. A plan from before generators had ids
 * names them by position; naming them now keeps each one's logged time and pins when another row goes.
 * Shared by the editor's rows and the palette's actions.
 */
export const addGenerator = (e: CalendarEvent, g: Generator = newGenerator()) => void (e.generates = [...withGenIds(e.generates), { ...g, id: g.id ?? `g${uid()}` }]);

/**
 * "Generates tasks" in an event's editor: each row makes a task for every occurrence, with a name, a length and
 * an offset from the start or the end of the event ("Pack, 1h, 1 day before start"; "Review notes, 30m, 1 day
 * after end"). The tasks are not stored: planning makes them from the event, so moving or deleting it moves or
 * removes them, and each keeps its logged time under the row's id.
 */
export function GeneratesList({ e, update }: { e: CalendarEvent; update: (m: Mutator, key?: string) => void }) {
  const gens = e.generates ?? [];
  const mutate = (fn: (gens: Generator[]) => void, key?: string) =>
    update((d) => {
      const x = d.events.find((y) => y.id === e.id);
      if (!x) return;
      x.generates = withGenIds(x.generates);
      fn(x.generates);
      if (!x.generates.length) delete x.generates;
    }, key);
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
            <Button size="xs" variant="ghost" onClick={() => update((d) => void delete d.events.find((y) => y.id === e.id)?.generates)} title="Stop this event making tasks">
              Clear
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            onClick={(ev) => {
              const list = ev.currentTarget.closest("[role=group]");
              mutate((g) => void g.push(newGenerator()));
              // its name, ready to type over
              requestAnimationFrame(() => [...(list?.querySelectorAll<HTMLInputElement>('[aria-label="Task name"]') ?? [])].at(-1)?.select());
            }}
          >
            <Plus /> Add a task
          </Button>
        </div>
      </div>
      {gens.map((g, k) => {
        const tag = genTag(g, k);
        const row = (fn: (x: Generator) => void, key?: string) => mutate((all) => void (all[k] && fn(all[k])), key && `${key}-${e.id}-${tag}`);
        const simple = !g.until && g.from === g.to;
        const days = Math.abs(g.from);
        const edge = g.edge ?? "start";
        // where it lands, for a one-off event (its end may be on a later day)
        const lands = e.date && simple ? addDays(e.date, g.from + (edge === "end" ? spanDays(e) : 0)) : null;
        return (
          <div key={tag} className="flex flex-wrap items-center gap-1" role="group" aria-label={`Task ${g.name || k + 1}`}>
            <Input className="h-7 min-w-24 flex-1 px-2 text-xs" value={g.name} placeholder="Pack" aria-label="Task name" onChange={(ev) => row((x) => void (x.name = ev.target.value), "gen-n")} />
            <DurationField aria-label="Task length" value={g.hours} min={0} className="w-20" onChange={(v) => row((x) => void ((x.hours = v), delete x.min, delete x.max), "gen-h")} />
            {simple ? (
              <>
                {/* from 0, "after end" counts on and "before start" back */}
                <DaysBox value={days} onChange={(n) => row((x) => void (x.from = x.to = (g.from > 0 || (g.from === 0 && edge === "end") ? n : -n) || 0))} />
                <span className="text-muted-foreground">{days === 1 ? "day" : "days"}</span>
                {days > 0 && (
                  <select
                    aria-label="Before or after"
                    value={g.from > 0 ? "after" : "before"}
                    className={sel}
                    onChange={(ev) => row((x) => void (x.from = x.to = (ev.target.value === "after" ? 1 : -1) * Math.abs(x.from)))}
                  >
                    <option value="before">before</option>
                    <option value="after">after</option>
                  </select>
                )}
                {/* the same day: ahead of it starting, or once it is over */}
                <select aria-label="From the start or the end" value={edge} className={sel} onChange={(ev) => row((x) => void (x.edge = ev.target.value as "start" | "end"))}>
                  <option value="start">{days === 0 ? "before start" : "start"}</option>
                  <option value="end">{days === 0 ? "after end" : "end"}</option>
                </select>
              </>
            ) : (
              <span className="text-muted-foreground" title="A longer window or one that ends at the next occurrence: edit it in the events' text.">
                {generatorWindowText(g)}
              </span>
            )}
            {lands && <span className="text-muted-foreground tabular-nums">→ {formatShort(lands)}</span>}
            <Button size="icon-xs" variant="ghost" aria-label={`Remove task ${g.name || k + 1}`} className="hover:text-red-300" onClick={() => mutate((all) => void all.splice(k, 1))}>
              <Trash2 />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
