"use client";

import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, todayISO, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { addCycleEvent, cyclesOf, cycleDate, moveCycleEvent, newCycle, removeEvents, renameCycle, setCycleLength, setCycleStart, type Cycle } from "@/core/cycle";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DateField, InfoTip, uid } from "./fields";
import { actionOf } from "@/logic/keymap";
import { TimeField } from "./pickers";
import type { Mutator } from "@/logic/session";
import { useToday } from "./use-now";

const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

const focusSoon = (selector: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());
/** The name box of the cycle an event starts (a new one's: the id is made before the edit, which may run later). */
export const focusCycleName = (id: string) => focusSoon(`[data-cycle-name="${CSS.escape(id)}"]`);

/** Where a new cycle starts: today, or the plan's start when that is later. */
export const newCycleStart = (inputs: Pick<PlanInput, "horizon">): ISODate => (todayISO() > inputs.horizon.start ? todayISO() : inputs.horizon.start);

/**
 * The Weekly routine: cycles of N days (core/cycle.ts). Each day of a cycle holds
 * its own times, or is rest. Alt+Up / Alt+Down on a row puts it a day earlier
 * or later, as they move things elsewhere.
 */
export function CyclesPanel({ inputs, update, onOpen }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; onOpen: (eventId: string) => void }) {
  const cycles = cyclesOf(inputs.events);
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border/70 p-2 text-xs" aria-label="Cycles" data-jump="cycles">
      <div className="flex items-center gap-2">
        <span className="text-sm">Cycles</span>
        <InfoTip>
          For what repeats every so many days instead of each week: bike two days, rest two. Days with nothing are rest. It counts calendar days: cancel or move one date on the Calendar, and limit it to dates with From and to on its times.
        </InfoTip>
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          data-cycle-new
          onClick={() => {
            const id = uid();
            update((d) => void newCycle(d, newCycleStart(inputs), () => id));
            focusCycleName(id);
          }}
        >
          <Plus /> New cycle
        </Button>
      </div>
      {cycles.length === 0 && <p className="text-muted-foreground">None. Make one for weeks without classes: a few days that come round again.</p>}
      {cycles.map((c) => (
        <CycleCard key={c.ids.join()} c={c} update={update} onOpen={onOpen} />
      ))}
    </section>
  );
}

export function CycleCard({ c, update, onOpen }: { c: Cycle; update: (m: Mutator, key?: string) => void; onOpen: (eventId: string) => void }) {
  const today = useToday();
  const lastUsed = c.days.reduce((n, d, i) => (d.length ? i + 1 : n), 0);
  // the name being typed: kept here, so an empty box or a space in the middle of typing is not lost
  const [name, setName] = useState<string | null>(null);
  const set = (fn: (d: PlanInput) => void, key?: string) => update((d) => fn(d), key);
  const commitName = () => {
    if (name !== null && name.trim() && name.trim() !== c.name) set((d) => renameCycle(d, c.ids, name.trim()));
    setName(null);
  };
  return (
    <div className="flex flex-col gap-1 border-t border-border/60 pt-2" role="group" aria-label={`Cycle ${c.name}`}>
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <input
          data-cycle-name={c.ids[0]}
          value={name ?? c.name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === "Enter" && commitName()}
          className={cn(input, "w-36 text-sm")}
          aria-label="Cycle name"
        />
        <label className="flex items-center gap-1">
          every
          <input
            type="number"
            min={Math.max(1, lastUsed)}
            max={365}
            value={c.length}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (n >= lastUsed) set((d) => void setCycleLength(d, c.ids, n), `cycle-n-${c.ids[0]}`);
            }}
            className={cn(input, "w-14")}
            aria-label="Days in the cycle"
            title={`Days in one turn (at least ${lastUsed}: the last day with something on it)`}
          />
          days
        </label>
        <span className="flex items-center gap-1">
          from
          <DateField className="w-36" value={c.start} onChange={(v) => set((d) => setCycleStart(d, c.ids, v), `cycle-s-${c.ids[0]}`)} aria-label="Day 1 is on" />
        </span>
        <Button size="icon-xs" variant="ghost" className="ml-auto hover:text-red-300" aria-label={`Delete cycle ${c.name}`} title="Delete the cycle and its times" onClick={() => update((d) => removeEvents(d, c.ids))}>
          <Trash2 />
        </Button>
      </div>
      <ol className="flex flex-col">
        {c.days.map((list, day) => {
          const next = cycleDate(c, day, today);
          return (
            <li key={day} className="flex gap-2 border-t border-border/30 py-1" aria-label={`Day ${day + 1}`}>
              <span className="w-28 shrink-0 pt-1 text-muted-foreground tabular-nums" title={`Next on ${formatShort(next)}`}>
                Day {day + 1} <span className="text-[10px]">· {WEEKDAY_SHORT[weekdayIndex(next)]} {Number(next.slice(8))}</span>
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {list.length === 0 && <span className="pt-1 text-muted-foreground/70">rest</span>}
                {list.map((e) => (
                  <Slot key={e.id} e={e} day={day} c={c} update={update} onOpen={onOpen} />
                ))}
              </div>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Add to day ${day + 1} of ${c.name}`}
                title="Add something on this day"
                data-cycle-add={`${c.name}|${day}`}
                onClick={() => {
                  // the id is made here: the mutator may run more than once
                  const id = uid();
                  update((d) => void addCycleEvent(d, c.ids, day, () => id));
                  focusSoon(`[data-slot-title="${CSS.escape(id)}"]`);
                }}
              >
                <Plus />
              </Button>
            </li>
          );
        })}
      </ol>
      <p className="text-muted-foreground/70">
        Next turn starts {formatShort(cycleDate(c, 0, addDays(today, 1)))}.
      </p>
    </div>
  );
}

function Slot({ e, day, c, update, onOpen }: { e: CalendarEvent; day: number; c: Cycle; update: (m: Mutator, key?: string) => void; onOpen: (eventId: string) => void }) {
  const set = (fn: (x: CalendarEvent) => void, key: string) =>
    update((d) => {
      const x = d.events.find((y) => y.id === e.id);
      if (x) fn(x);
    }, key);
  const move = (delta: number) => {
    if (day + delta < 0 || day + delta >= c.length) return;
    // where the focus was, to put it back once the row is on its new day
    const at = (document.activeElement as HTMLElement | null)?.getAttribute("aria-label");
    update((d) => void moveCycleEvent(d, e.id, delta));
    if (at) requestAnimationFrame(() => focusSoon(`[data-slot="${CSS.escape(e.id)}"] [aria-label="${CSS.escape(at)}"]`));
  };
  return (
    <div
      data-slot={e.id}
      className="flex flex-wrap items-center gap-1"
      onKeyDown={(ev) => {
        const a = actionOf(ev.nativeEvent, "grid");
        if (a !== "grid-move-up" && a !== "grid-move-down") return;
        ev.preventDefault();
        ev.stopPropagation();
        move(a === "grid-move-up" ? -1 : 1);
      }}
    >
      <input data-slot-title={e.id} value={e.title} onChange={(ev) => set((x) => void (x.title = ev.target.value), `cy-t-${e.id}`)} className={cn(input, "min-w-24 max-w-80 flex-1")} aria-label="Title" />
      <TimeField step={900} value={e.start} onChange={(ev) => ev.target.value && ev.target.value < e.end && set((x) => void (x.start = ev.target.value), `cy-s-${e.id}`)} className={input} aria-label="Starts" />
      <TimeField step={900} value={e.end} onChange={(ev) => ev.target.value && ev.target.value > e.start && set((x) => void (x.end = ev.target.value), `cy-e-${e.id}`)} className={input} aria-label="Ends" />
      <Button size="icon-xs" variant="ghost" aria-label="A day earlier" title="A day earlier (Alt+Up)" disabled={day === 0} onClick={() => move(-1)}>
        <ArrowUp />
      </Button>
      <Button size="icon-xs" variant="ghost" aria-label="A day later" title="A day later (Alt+Down)" disabled={day === c.length - 1} onClick={() => move(1)}>
        <ArrowDown />
      </Button>
      <Button size="xs" variant="ghost" aria-label={`Open ${e.title}`} title="Category, place, flexibility, dates and more" onClick={() => onOpen(e.id)}>
        More
      </Button>
      <Button size="icon-xs" variant="ghost" aria-label={`Remove ${e.title} from day ${day + 1}`} title={c.ids.length === 1 ? "Remove (the cycle's last: removes the cycle)" : "Remove"} onClick={() => update((d) => removeEvents(d, [e.id]))}>
        <X />
      </Button>
    </div>
  );
}
