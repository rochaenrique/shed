"use client";

import { setUsualKind } from "@/logic/list-day";
import { TimeField } from "./pickers";
import { Luggage, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatShort, type ISODate } from "@/core/dates";
import type { ScheduleEdit } from "@/core/schedule-edits";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DateField, InfoTip } from "./fields";
import { uid } from "@/logic/ids";
import { actionOf } from "@/logic/keymap";
import { routineName } from "@/logic/labels";
import { addRoutine, changeRange, changeRoutine, DEFAULT_ROUTINE, defaultSettings, deleteRoutine, followDefaultWeek, giveToRoutine, isZone, nameDefaultRoutine, otherRoutineNamed, pauseIn, removeRange, reorderRoutine, routineColor, routineNamed, routineOfEvent, routineQuestions, routineRows, routineSettings, routineUpdate, routineView, SHARED, type Range, type RangeOverlap, type Routine } from "@/logic/routines";
import type { Mutator } from "@/logic/session";
import { WeekPattern } from "./week-pattern";

const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

const span = (a: ISODate, b: ISODate) => (a === b ? formatShort(a) : `${formatShort(a)} – ${formatShort(b)}`);

/**
 * Setup → Routine: the routines, Default first, each one's week on the week grid. Days follow a routine
 * when you pick them on Dates ("Follows routine…"); here you name it, set its place, zone and what it
 * pauses, and see its dates.
 */
export function RoutinesPanel({
  inputs,
  update,
  focus,
  pick,
}: {
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  focus?: { eventId: string; n: number } | null;
  /** show this routine (the Routine view's "Open its week"); `n` changes on each request */
  pick?: { routine: string; n: number } | null;
}) {
  const list = routineRows(inputs);
  const [picked, setPicked] = useState(pick?.routine ?? DEFAULT_ROUTINE);
  const [seenPick, setSeenPick] = useState(pick?.n);
  if (pick && pick.n !== seenPick) {
    setSeenPick(pick.n);
    setPicked(pick.routine);
  }
  // a focused event opens its routine
  const focusRoutine = focus ? routineOfEvent(inputs, focus.eventId) : DEFAULT_ROUTINE;
  const [seen, setSeen] = useState(focus?.n);
  if (focus && focus.n !== seen) {
    setSeen(focus.n);
    setPicked(focusRoutine);
  }
  const cur = list.find((r) => r.id === picked) ?? list[0];
  const [newName, setNewName] = useState("");
  const focusTab = (id: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-routine-tab="${CSS.escape(id)}"]`)?.focus());
  const tabKeys = (e: React.KeyboardEvent, i: number) => {
    const a = actionOf(e.nativeEvent, "grid");
    const go = (j: number) => {
      const r = list[Math.max(0, Math.min(list.length - 1, j))];
      setPicked(r.id);
      focusTab(r.id);
    };
    if (a === "grid-left") go(i - 1);
    else if (a === "grid-right") go(i + 1);
    else if (a === "grid-start") go(0);
    else if (a === "grid-end") go(list.length - 1);
    else if ((a === "grid-move-left" || a === "grid-move-right") && i > 0) {
      // reorder (Default stays first): the order of the list and of the text
      const j = i - 1 + (a === "grid-move-left" ? -1 : 1);
      if (j < 0 || j >= list.length - 1) return void e.preventDefault();
      update((d) => reorderRoutine(d, i - 1, j));
      focusTab(list[i].id);
    } else return;
    e.preventDefault();
  };
  const add = () => {
    const name = newName.trim();
    if (!name || routineNamed(inputs, name)) return;
    const id = uid();
    update((d) => addRoutine(d, id, name));
    setNewName("");
    setPicked(id);
  };
  return (
    <div className="flex flex-col gap-3">
      {list.length > 1 || inputs.routines ? (
        <div className="flex flex-wrap items-center gap-1 text-xs" role="tablist" aria-label="Routines">
          {list.map((r, i) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              data-routine-tab={r.id}
              aria-selected={r.id === cur.id}
              // one tab stop: the arrows move between routines, as in a grid (keymap "grid" scope)
              tabIndex={r.id === cur.id ? 0 : -1}
              onKeyDown={(e) => tabKeys(e, i)}
              onClick={() => setPicked(r.id)}
              className={cn("flex items-center gap-1.5 rounded border border-border px-2 py-1", r.id === cur.id ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {!r.isDefault && <span className="inline-block size-2 rounded-full" style={{ background: r.color }} />}
              {r.name}
              <span className="text-muted-foreground">{r.isDefault ? "days no range covers" : `${r.ranges} ranges`}</span>
            </button>
          ))}
          <NewRoutine value={newName} onChange={setNewName} onAdd={add} />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            This is your <span className="text-foreground">Default</span> routine. Other routines (a trip, holidays, next semester) are weeks of their own that dates follow.
          </span>
          <NewRoutine value={newName} onChange={setNewName} onAdd={add} />
        </div>
      )}
      {cur.isDefault && (inputs.routines?.length ?? 0) > 0 && <DefaultSettings key={inputs.defaultRoutineName ?? ""} inputs={inputs} update={update} />}
      {/* each sibling its own key: RoutineSettings and WeekPattern both keyed by the routine's id left a stale
          copy of the settings card behind after a range edit (two cards, the old one frozen with its picker open) */}
      {!cur.isDefault && <RoutineSettings key={`settings-${cur.id}`} inputs={inputs} id={cur.id} update={update} onDeleted={() => setPicked(DEFAULT_ROUTINE)} />}
      <WeekPattern key={`week-${cur.id}`} inputs={routineView(inputs, cur.id)} update={routineUpdate(update, cur.id)} focus={focus && focusRoutine === cur.id ? focus : null} belongs={{ inputs, current: cur.id }} />
    </div>
  );
}

function NewRoutine({ value, onChange, onAdd }: { value: string; onChange: (v: string) => void; onAdd: () => void }) {
  return (
    <span className="flex items-center gap-1">
      <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onAdd()} placeholder="New routine" aria-label="New routine name" className={cn(input, "w-32")} />
      <Button size="xs" variant="outline" disabled={!value.trim()} onClick={onAdd} aria-label="Add routine">
        <Plus /> Add
      </Button>
    </span>
  );
}

/** The Default routine: its name, and which events happen only on its days (not on a trip's or another routine's). */
export function DefaultSettings({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const { events, others } = defaultSettings(inputs);
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border/70 p-2 text-xs" aria-label="Default routine">
      <label className="flex items-center gap-1 text-muted-foreground">
        Name
        <input
          defaultValue={inputs.defaultRoutineName ?? "Default"}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && otherRoutineNamed(inputs, v)) return;
            update((d) => nameDefaultRoutine(d, v));
          }}
          className={cn(input, "w-36")}
          aria-label="Default routine name"
        />
        <span>days no range covers</span>
      </label>
      <label className="flex items-center gap-1 text-muted-foreground">
        The plan&apos;s days are usually
        <select value={inputs.dayKind ?? "timeline"} onChange={(e) => update((d) => setUsualKind(d, e.target.value as "list" | "timeline"))} className={input} aria-label="Usual kind of day">
          <option value="timeline">Timeline days</option>
          <option value="list">List days</option>
        </select>
        <InfoTip>A Timeline day is planned at clock times. A List day has about how many hours, and an ordered list of tasks. A routine can have its own kind, and any day can be switched.</InfoTip>
      </label>
      {events.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Only on these days (not during {others}):</span>
          {events.map((e) => (
            <label key={e.id} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={e.only}
                onChange={(ev) => update((d) => giveToRoutine(d, e.id, ev.target.checked ? DEFAULT_ROUTINE : SHARED))}
              />
              {e.title}
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

export function RoutineSettings({ inputs, id, update, onDeleted }: { inputs: PlanInput; id: string; update: (m: Mutator, key?: string) => void; onDeleted: () => void }) {
  const { routine: r, ranges, skipped, categories } = routineSettings(inputs, id);
  const set = (patch: Parameters<typeof changeRoutine>[2], key: keyof Routine) => update((d) => changeRoutine(d, id, patch), `routine-${id}-${key}`);
  const pause = (what: string, on: boolean) => update((d) => pauseIn(d, id, what, on), `routine-${id}-pauses`);
  const [tz, setTz] = useState(r.tz ?? "");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border/70 p-2 text-xs" aria-label={`Routine ${r.name}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-muted-foreground">
          Name
          <input defaultValue={r.name} onBlur={(e) => e.target.value.trim() && set({ name: e.target.value.trim() }, "name")} className={cn(input, "w-36")} aria-label="Routine name" />
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          Where
          <input defaultValue={r.place ?? ""} placeholder="(as around it)" onBlur={(e) => set({ place: e.target.value.trim() || undefined }, "place")} className={cn(input, "w-32")} aria-label="Place" />
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          Time zone
          <input
            value={tz}
            onChange={(e) => setTz(e.target.value)}
            placeholder="e.g. America/Sao_Paulo"
            onBlur={() => (!tz.trim() || isZone(tz.trim())) && set({ tz: tz.trim() || undefined }, "tz")}
            className={cn(input, "w-44", tz.trim() && !isZone(tz.trim()) && "border-red-400")}
            aria-label="Time zone"
          />
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          <input type="checkbox" checked={!r.week} onChange={(e) => update((d) => followDefaultWeek(d, inputs, id, e.target.checked), `routine-${id}-week`)} />
          Default&apos;s week
          <InfoTip>Its days use the Default routine&apos;s work window. Painting its week below gives it its own.</InfoTip>
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          Its days are
          <select value={r.dayKind ?? ""} onChange={(e) => set({ dayKind: (e.target.value || undefined) as Routine["dayKind"] }, "dayKind")} className={input} aria-label="Kind of its days">
            <option value="">as the plan has them ({inputs.dayKind === "list" ? "List days" : "Timeline days"})</option>
            <option value="timeline">Timeline days</option>
            <option value="list">List days</option>
          </select>
        </label>
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto hover:text-red-300"
          onClick={() => {
            update((d) => deleteRoutine(d, id));
            onDeleted();
          }}
        >
          <Trash2 /> Delete routine
        </Button>
      </div>
      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Pauses</span>
          {categories.map((c) => (
            <label key={c.name} className="flex items-center gap-1">
              <input type="checkbox" checked={c.paused} onChange={(e) => pause(c.name, e.target.checked)} />
              no {c.name}
            </label>
          ))}
        </div>
      )}
      {skipped.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted-foreground">Left out</span>
          {skipped.map((e) => (
            <span key={e.id} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5">
              {e.title}
              <button
                type="button"
                aria-label={`Bring back ${e.title}`}
                title="Back on this routine's days"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => pause(e.id, false)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-muted-foreground">Dates</span>
        {ranges.length === 0 && <span className="text-muted-foreground">none yet: select days on Dates, then “Follows routine…”.</span>}
        {ranges.map((g) => (
          <span key={g.id} className={cn("flex items-center gap-1 rounded border px-1.5 py-0.5", open === g.id ? "border-foreground/60" : "border-border")} style={{ borderLeft: `3px solid ${routineColor(inputs, id)}` }}>
            <button type="button" aria-expanded={open === g.id} aria-label={`Edit ${span(g.from, g.to)}`} onClick={() => setOpen(open === g.id ? null : g.id)} className="hover:underline">
              {span(g.from, g.to)}
            </button>
            {g.label && <span className="text-muted-foreground">{g.label}</span>}
            {(g.arrive || g.leave) && <span className="text-muted-foreground">{[g.arrive && `from ${g.arrive}`, g.leave && `until ${g.leave}`].filter(Boolean).join(", ")}</span>}
            <button type="button" aria-label={`Remove ${span(g.from, g.to)}`} className="text-muted-foreground hover:text-red-300" onClick={() => update((d) => removeRange(d, g.id))}>
              ×
            </button>
          </span>
        ))}
      </div>
      {ranges.some((g) => g.id === open) && <RangeEditor key={open} range={ranges.find((g) => g.id === open)!} update={update} />}
    </section>
  );
}

/**
 * One range's dates and travel days: from / to, a label, arrive / leave times (free time on the first day
 * only from arriving, on the last only until leaving) and whether a packing task is wanted.
 */
export function RangeEditor({ range, update }: { range: Range; update: (m: Mutator, key?: string) => void }) {
  const set = (patch: Parameters<typeof changeRange>[2], key: string) => update((d) => changeRange(d, range.id, patch), `range-${range.id}-${key}`);
  const time = (k: "arrive" | "leave", label: string) => (
    <label className="flex items-center gap-1 text-muted-foreground">
      {label}
      <TimeField step={900} value={range[k] ?? ""} onChange={(e) => set({ [k]: e.target.value || undefined }, k)} className={input} aria-label={label} />
    </label>
  );
  return (
    <div role="group" aria-label={`Range ${span(range.from, range.to)}`} className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 p-2">
      <label className="flex items-center gap-1 text-muted-foreground">
        From
        <DateField className="w-36" value={range.from} onChange={(v) => v && v <= range.to && set({ from: v }, "from")} aria-label="Range from" />
      </label>
      <label className="flex items-center gap-1 text-muted-foreground">
        To
        <DateField className="w-36" value={range.to} onChange={(v) => v && v >= range.from && set({ to: v }, "to")} aria-label="Range to" />
      </label>
      <label className="flex items-center gap-1 text-muted-foreground">
        Label
        <input defaultValue={range.label ?? ""} onBlur={(e) => set({ label: e.target.value.trim() || undefined }, "label")} className={cn(input, "w-28")} aria-label="Range label" />
      </label>
      {time("arrive", "Arrive")}
      {time("leave", "Leave")}
      <label className="flex items-center gap-1 text-muted-foreground">
        <input type="checkbox" checked={!range.noPacking} onChange={(e) => set({ noPacking: e.target.checked ? undefined : true }, "pack")} />
        Offer a packing task
      </label>
    </div>
  );
}

/** "Brazil and Semester overlap on Dec 28 – Jan 6. Those days follow: Brazil · Semester · Neither". */
export function OverlapPrompt({ inputs, overlap, onAsk }: { inputs: PlanInput; overlap: RangeOverlap; onAsk: (e: ScheduleEdit[]) => void }) {
  const [a, b] = [routineName(inputs, overlap.first.routine), routineName(inputs, overlap.second.routine)];
  const choose = (pick: "first" | "second" | "neither") => onAsk([{ kind: "overlap", a: overlap.first.id, b: overlap.second.id, pick }]);
  return (
    <div role="group" aria-label={`Overlap of ${a} and ${b}`} className={cn("flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5 text-xs", overlap.pick ? "border-border" : "border-red-400/60 bg-red-500/10")}>
      <span>
        <span className="font-medium">{a}</span> ({span(overlap.first.from, overlap.first.to)}) and <span className="font-medium">{b}</span> ({span(overlap.second.from, overlap.second.to)}) overlap on {span(overlap.from, overlap.to)}.
        {!overlap.pick && " Those days follow Default until you pick."} Those days follow:
      </span>
      {(["first", "second", "neither"] as const).map((p) => (
        <Button key={p} size="xs" variant={overlap.pick === p ? "secondary" : "outline"} aria-pressed={overlap.pick === p} onClick={() => choose(p)}>
          {p === "first" ? a : p === "second" ? b : "Neither"}
        </Button>
      ))}
    </div>
  );
}

/** At the top of Dates: overlaps still to decide, and trips that may want a packing task. */
export function RoutinePrompts({ inputs, onAsk }: { inputs: PlanInput; onAsk: (e: ScheduleEdit[]) => void }) {
  const { overlaps: open, packing: packs } = routineQuestions(inputs);
  if (!open.length && !packs.length) return null;
  return (
    <div className="flex flex-col gap-1.5" aria-label="Routines to sort out">
      {open.map((o) => (
        <OverlapPrompt key={`${o.first.id}|${o.second.id}`} inputs={inputs} overlap={o} onAsk={onAsk} />
      ))}
      {packs.map((p) => (
        <div key={p.range.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2 py-1.5 text-xs" role="group" aria-label={`Packing for ${p.name}`}>
          <Luggage className="size-3.5 text-muted-foreground" />
          <span>
            {routineName(inputs, p.range.routine)} starts {formatShort(p.range.from)}. Add “{p.name}”, due {formatShort(p.due)}?
          </span>
          <Button size="xs" variant="outline" onClick={() => onAsk([{ kind: "packing", rangeId: p.range.id, name: p.name, due: p.due, hours: 1 }])}>
            Add it
          </Button>
          <Button size="xs" variant="ghost" onClick={() => onAsk([{ kind: "packing", rangeId: p.range.id }])}>
            Not needed
          </Button>
        </div>
      ))}
    </div>
  );
}
