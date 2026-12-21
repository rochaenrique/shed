"use client";

import { TimeField } from "./pickers";
import { Luggage, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatShort, type ISODate } from "@/core/dates";
import { DEFAULT_ROUTINE, packingSuggestions, rangeOverlaps, routineList, routineName, type RangeOverlap } from "@/core/routines";
import type { ScheduleEdit } from "@/core/schedule-edits";
import type { PlanInput, Week } from "@/core/schema";
import { validZone } from "@/core/text-format";
import { cn } from "@/lib/utils";
import { DateField, InfoTip, uid } from "./fields";
import { actionOf } from "./keymap";
import type { Mutator } from "./use-planner";
import { WeekPattern } from "./week-pattern";

const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";
const ROUTINE_COLORS = ["#38bdf8", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb923c", "#2dd4bf", "#f87171"];

/** A routine's colour for its bands (the same routine, the same colour everywhere). */
export function routineColor(inputs: Pick<PlanInput, "routines">, id: string): string {
  const i = (inputs.routines ?? []).findIndex((r) => r.id === id);
  return i < 0 ? "#94a3b8" : ROUTINE_COLORS[i % ROUTINE_COLORS.length];
}

const span = (a: ISODate, b: ISODate) => (a === b ? formatShort(a) : `${formatShort(a)} – ${formatShort(b)}`);

/**
 * The plan seen as one routine's week: its week in place of the typical one, its own events and the
 * plan-wide ones it doesn't pause. WeekPattern edits this view; `routineUpdate` writes it back.
 */
export function routineView(inputs: PlanInput, id: string): PlanInput {
  // Default: the plan-wide events and its own ones
  if (id === DEFAULT_ROUTINE) return { ...inputs, events: inputs.events.filter((e) => e.routine === undefined || e.routine === DEFAULT_ROUTINE).map(({ routine: _r, ...e }) => (void _r, e)) };
  const r = (inputs.routines ?? []).find((x) => x.id === id);
  const week: Week = r?.week ?? { weekday: inputs.capacity.weekday, ...(inputs.capacity.weekGrid && { weekGrid: inputs.capacity.weekGrid }), ...(inputs.capacity.workCap && { workCap: inputs.capacity.workCap }) };
  const pauses = new Set((r?.pauses ?? []).map((p) => p.toLowerCase()));
  const { weekGrid: _g, workCap: _c, ...cap } = inputs.capacity;
  void _g;
  void _c;
  return {
    ...inputs,
    capacity: { ...cap, ...week },
    // the routine's events show as every week's (their days are its ranges)
    events: inputs.events.filter((e) => (e.routine === id || (e.routine === undefined && !pauses.has(e.category.toLowerCase()) && !pauses.has(e.id.toLowerCase())))).map(({ routine: _r, ...e }) => (void _r, e)),
  };
}

/** Edits made on a routine's view: its week goes to the routine, new events belong to it. */
export function routineUpdate(update: (m: Mutator, key?: string) => void, id: string): (m: Mutator, key?: string) => void {
  if (id === DEFAULT_ROUTINE) return update;
  return (m, key) =>
    update((d) => {
      const r = d.routines?.find((x) => x.id === id);
      if (!r) return;
      const base: Week = r.week ?? { weekday: d.capacity.weekday, ...(d.capacity.weekGrid && { weekGrid: d.capacity.weekGrid }), ...(d.capacity.workCap && { workCap: d.capacity.workCap }) };
      const cap: PlanInput["capacity"] = {
        weekday: [...base.weekday],
        ...(base.weekGrid && { weekGrid: [...base.weekGrid] }),
        ...(base.workCap && { workCap: [...base.workCap] }),
        exceptions: d.capacity.exceptions,
        stats: d.capacity.stats,
      };
      const before = new Set(d.events.map((e) => e.id));
      const view = new Proxy(d, {
        get: (t, k) => (k === "capacity" ? cap : Reflect.get(t, k)),
        set: (t, k, v) => (k === "capacity" ? (Object.assign(cap, v), true) : Reflect.set(t, k, v)),
      });
      m(view);
      const week: Week = { weekday: cap.weekday, ...(cap.weekGrid && { weekGrid: cap.weekGrid }), ...(cap.workCap && { workCap: cap.workCap }) };
      if (r.week || JSON.stringify(week) !== JSON.stringify({ weekday: [...base.weekday], ...(base.weekGrid && { weekGrid: [...base.weekGrid] }), ...(base.workCap && { workCap: [...base.workCap] }) })) r.week = week;
      for (const e of d.events) if (!before.has(e.id) && e.routine === undefined) e.routine = id;
    }, key && `${id}:${key}`);
}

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
  const list = routineList(inputs);
  const [picked, setPicked] = useState(pick?.routine ?? DEFAULT_ROUTINE);
  const [seenPick, setSeenPick] = useState(pick?.n);
  if (pick && pick.n !== seenPick) {
    setSeenPick(pick.n);
    setPicked(pick.routine);
  }
  // a focused event opens its routine
  const focusRoutine = focus ? inputs.events.find((e) => e.id === focus.eventId)?.routine : undefined;
  const [seen, setSeen] = useState(focus?.n);
  if (focus && focus.n !== seen) {
    setSeen(focus.n);
    setPicked(focusRoutine ?? DEFAULT_ROUTINE);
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
      update((d) => {
        const rs = d.routines!;
        const [x] = rs.splice(i - 1, 1);
        rs.splice(j, 0, x);
      });
      focusTab(list[i].id);
    } else return;
    e.preventDefault();
  };
  const add = () => {
    const name = newName.trim();
    if (!name || list.some((r) => r.name.toLowerCase() === name.toLowerCase())) return;
    const id = uid();
    update((d) => void (d.routines ??= []).push({ id, name }));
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
              {!r.isDefault && <span className="inline-block size-2 rounded-full" style={{ background: routineColor(inputs, r.id) }} />}
              {r.name}
              <span className="text-muted-foreground">{r.isDefault ? "days no range covers" : `${(inputs.ranges ?? []).filter((g) => g.routine === r.id).length} ranges`}</span>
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
      <WeekPattern key={`week-${cur.id}`} inputs={routineView(inputs, cur.id)} update={routineUpdate(update, cur.id)} focus={focus && (focusRoutine ?? DEFAULT_ROUTINE) === cur.id ? focus : null} belongs={{ inputs, current: cur.id }} />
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
  const events = inputs.events.filter((e) => !e.project && !e.date && (e.routine === undefined || e.routine === DEFAULT_ROUTINE));
  const others = routineList(inputs).filter((r) => !r.isDefault).map((r) => r.name).join(", ");
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border/70 p-2 text-xs" aria-label="Default routine">
      <label className="flex items-center gap-1 text-muted-foreground">
        Name
        <input
          defaultValue={inputs.defaultRoutineName ?? "Default"}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && routineList(inputs).some((r) => !r.isDefault && r.name.toLowerCase() === v.toLowerCase())) return;
            update((d) => void (v && v.toLowerCase() !== "default" ? (d.defaultRoutineName = v) : delete d.defaultRoutineName));
          }}
          className={cn(input, "w-36")}
          aria-label="Default routine name"
        />
        <span>days no range covers</span>
      </label>
      {events.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Only on these days (not during {others}):</span>
          {events.map((e) => (
            <label key={e.id} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={e.routine === DEFAULT_ROUTINE}
                onChange={(ev) =>
                  update((d) => {
                    const x = d.events.find((y) => y.id === e.id);
                    if (!x) return;
                    if (ev.target.checked) x.routine = DEFAULT_ROUTINE;
                    else delete x.routine;
                  })
                }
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
  const r = (inputs.routines ?? []).find((x) => x.id === id)!;
  const set = (f: (x: NonNullable<PlanInput["routines"]>[number]) => void, key: string) =>
    update((d) => {
      const x = d.routines?.find((y) => y.id === id);
      if (x) f(x);
    }, `routine-${id}-${key}`);
  const ranges = (inputs.ranges ?? []).filter((g) => g.routine === id);
  // shared events skipped one by one ("Skip here" in an event's editor): their ids among the pauses
  // (a pause naming a category is the category's, as in the text: routines-text.ts)
  const isCategory = (p: string) => inputs.events.some((e) => e.category.trim().toLowerCase() === p.trim().toLowerCase());
  const skipped = inputs.events.filter((e) => e.routine === undefined && (r.pauses ?? []).some((p) => !isCategory(p) && p.toLowerCase() === e.id.toLowerCase()));
  const cats = [...new Set(inputs.events.filter((e) => e.routine === undefined).map((e) => e.category).filter(Boolean))];
  const [tz, setTz] = useState(r.tz ?? "");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border/70 p-2 text-xs" aria-label={`Routine ${r.name}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-muted-foreground">
          Name
          <input defaultValue={r.name} onBlur={(e) => e.target.value.trim() && set((x) => void (x.name = e.target.value.trim()), "name")} className={cn(input, "w-36")} aria-label="Routine name" />
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          Where
          <input defaultValue={r.place ?? ""} placeholder="(as around it)" onBlur={(e) => set((x) => void (e.target.value.trim() ? (x.place = e.target.value.trim()) : delete x.place), "place")} className={cn(input, "w-32")} aria-label="Place" />
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          Time zone
          <input
            value={tz}
            onChange={(e) => setTz(e.target.value)}
            placeholder="e.g. America/Sao_Paulo"
            onBlur={() => (!tz.trim() || validZone(tz.trim())) && set((x) => void (tz.trim() ? (x.tz = tz.trim()) : delete x.tz), "tz")}
            className={cn(input, "w-44", tz.trim() && !validZone(tz.trim()) && "border-red-400")}
            aria-label="Time zone"
          />
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          <input type="checkbox" checked={!r.week} onChange={(e) => set((x) => void (e.target.checked ? delete x.week : (x.week = { weekday: [...inputs.capacity.weekday], ...(inputs.capacity.weekGrid && { weekGrid: [...inputs.capacity.weekGrid] }) })), "week")} />
          Default&apos;s week
          <InfoTip>Its days use the Default routine&apos;s work window. Painting its week below gives it its own.</InfoTip>
        </label>
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto hover:text-red-300"
          onClick={() => {
            update((d) => {
              const gone = new Set((d.ranges ?? []).filter((g) => g.routine === id).map((g) => g.id));
              d.routines = (d.routines ?? []).filter((x) => x.id !== id);
              d.ranges = (d.ranges ?? []).filter((g) => g.routine !== id);
              d.overlaps = (d.overlaps ?? []).filter((o) => !gone.has(o.a) && !gone.has(o.b));
              const evs = new Set(d.events.filter((e) => e.routine === id).map((e) => e.id));
              d.events = d.events.filter((e) => !evs.has(e.id));
              d.eventChanges = d.eventChanges.filter((c) => !evs.has(c.eventId));
              for (const k of ["routines", "ranges", "overlaps"] as const) if (!d[k]?.length) delete d[k];
            });
            onDeleted();
          }}
        >
          <Trash2 /> Delete routine
        </Button>
      </div>
      {cats.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Pauses</span>
          {cats.map((c) => (
            <label key={c} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={(r.pauses ?? []).some((p) => p.toLowerCase() === c.toLowerCase())}
                onChange={(e) =>
                  set((x) => {
                    const next = e.target.checked ? [...(x.pauses ?? []), c] : (x.pauses ?? []).filter((p) => p.toLowerCase() !== c.toLowerCase());
                    if (next.length) x.pauses = next;
                    else delete x.pauses;
                  }, "pauses")
                }
              />
              no {c}
            </label>
          ))}
        </div>
      )}
      {skipped.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted-foreground">Skips</span>
          {skipped.map((e) => (
            <span key={e.id} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5">
              {e.title}
              <button
                type="button"
                aria-label={`Bring back ${e.title}`}
                title="Back on this routine's days"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => set((x) => {
                  const next = (x.pauses ?? []).filter((p) => p.toLowerCase() !== e.id.toLowerCase());
                  if (next.length) x.pauses = next;
                  else delete x.pauses;
                }, "pauses")}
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
            <button type="button" aria-label={`Remove ${span(g.from, g.to)}`} className="text-muted-foreground hover:text-red-300" onClick={() => update((d) => void ((d.ranges = (d.ranges ?? []).filter((x) => x.id !== g.id)), (d.overlaps = (d.overlaps ?? []).filter((o) => o.a !== g.id && o.b !== g.id))))}>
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
export function RangeEditor({ range, update }: { range: NonNullable<PlanInput["ranges"]>[number]; update: (m: Mutator, key?: string) => void }) {
  const set = (f: (g: NonNullable<PlanInput["ranges"]>[number]) => void, key: string) =>
    update((d) => {
      const g = d.ranges?.find((x) => x.id === range.id);
      if (g) f(g);
    }, `range-${range.id}-${key}`);
  const time = (k: "arrive" | "leave", label: string) => (
    <label className="flex items-center gap-1 text-muted-foreground">
      {label}
      <TimeField step={900} value={range[k] ?? ""} onChange={(e) => set((g) => void (e.target.value ? (g[k] = e.target.value) : delete g[k]), k)} className={input} aria-label={label} />
    </label>
  );
  return (
    <div role="group" aria-label={`Range ${span(range.from, range.to)}`} className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 p-2">
      <label className="flex items-center gap-1 text-muted-foreground">
        From
        <DateField className="w-36" value={range.from} onChange={(v) => v && v <= range.to && set((g) => void (g.from = v), "from")} aria-label="Range from" />
      </label>
      <label className="flex items-center gap-1 text-muted-foreground">
        To
        <DateField className="w-36" value={range.to} onChange={(v) => v && v >= range.from && set((g) => void (g.to = v), "to")} aria-label="Range to" />
      </label>
      <label className="flex items-center gap-1 text-muted-foreground">
        Label
        <input defaultValue={range.label ?? ""} onBlur={(e) => set((g) => void (e.target.value.trim() ? (g.label = e.target.value.trim()) : delete g.label), "label")} className={cn(input, "w-28")} aria-label="Range label" />
      </label>
      {time("arrive", "Arrive")}
      {time("leave", "Leave")}
      <label className="flex items-center gap-1 text-muted-foreground">
        <input type="checkbox" checked={!range.noPacking} onChange={(e) => set((g) => void (e.target.checked ? delete g.noPacking : (g.noPacking = true)), "pack")} />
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
  const open = rangeOverlaps(inputs).filter((o) => o.pick === null);
  const packs = packingSuggestions(inputs);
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
