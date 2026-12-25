import { addDays, todayISO } from "@/core/dates";
import { DEFAULT_ROUTINE, packingSuggestions, rangeOverlaps, removeRoutine, routineList, type RangeOverlap } from "@/core/routines";
import type { PlanInput, Week } from "@/core/schema";
import { validZone } from "@/core/text-format";
import type { Mutator } from "./session";

/** The id of the routine that days no range covers follow. */
export { DEFAULT_ROUTINE };
export type { RangeOverlap };
export type Routine = NonNullable<PlanInput["routines"]>[number];
export type Range = NonNullable<PlanInput["ranges"]>[number];

/** Routines (core/routines.ts) as the Weekly routine and the lists show and edit them. */

const ROUTINE_COLORS = ["#38bdf8", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb923c", "#2dd4bf", "#f87171"];

/** A routine's colour for its bands (the same routine, the same colour everywhere). */
export function routineColor(inputs: Pick<PlanInput, "routines">, id: string): string {
  const i = (inputs.routines ?? []).findIndex((r) => r.id === id);
  return i < 0 ? "#94a3b8" : ROUTINE_COLORS[i % ROUTINE_COLORS.length];
}

/** Every routine, Default first (it has no colour), with how many date ranges follow it. */
export const routineRows = (inputs: PlanInput) =>
  routineList(inputs).map((r) => ({ id: r.id, name: r.name, isDefault: !!r.isDefault, color: r.isDefault ? undefined : routineColor(inputs, r.id), ranges: (inputs.ranges ?? []).filter((g) => g.routine === r.id).length }));

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Is there a routine with that name already? */
export const routineNamed = (inputs: PlanInput, name: string) => routineList(inputs).some((r) => sameName(r.name, name));

/** "Routine 2": a name no routine has. */
export function freeRoutineName(inputs: PlanInput): string {
  const taken = new Set(routineList(inputs).map((r) => r.name.toLowerCase()));
  let n = 1;
  while (taken.has(`routine ${n}`)) n++;
  return `Routine ${n}`;
}

export const addRoutine = (d: PlanInput, id: string, name: string) => void (d.routines ??= []).push({ id, name });
/** With its date ranges, and the events only it has. */
export const deleteRoutine = (d: PlanInput, id: string) => removeRoutine(d, id);
/** The routine at `from` (Default not counted) put at `to`: the order of the list and of the text. */
export function reorderRoutine(d: PlanInput, from: number, to: number) {
  const rs = d.routines!;
  const [x] = rs.splice(from, 1);
  rs.splice(to, 0, x);
}

// ───────────── a routine's week ─────────────

/** The plan's typical week, for a routine without one of its own. */
const planWeek = (c: PlanInput["capacity"]): Week => ({ weekday: c.weekday, ...(c.weekGrid && { weekGrid: c.weekGrid }), ...(c.workCap && { workCap: c.workCap }) });
const copyWeek = (w: Week): Week => ({ weekday: [...w.weekday], ...(w.weekGrid && { weekGrid: [...w.weekGrid] }), ...(w.workCap && { workCap: [...w.workCap] }) });

/**
 * The plan seen as one routine's week: its week in place of the typical one, its own events and the
 * plan-wide ones it doesn't pause. WeekPattern edits this view; `routineUpdate` writes it back.
 */
export function routineView(inputs: PlanInput, id: string): PlanInput {
  // Default: the plan-wide events and its own ones
  if (id === DEFAULT_ROUTINE) return { ...inputs, events: inputs.events.filter((e) => e.routine === undefined || e.routine === DEFAULT_ROUTINE).map(({ routine: _r, ...e }) => (void _r, e)) };
  const r = (inputs.routines ?? []).find((x) => x.id === id);
  const week: Week = r?.week ?? planWeek(inputs.capacity);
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
      const base: Week = r.week ?? planWeek(d.capacity);
      const cap: PlanInput["capacity"] = { ...copyWeek(base), exceptions: d.capacity.exceptions, stats: d.capacity.stats };
      const before = new Set(d.events.map((e) => e.id));
      const view = new Proxy(d, {
        get: (t, k) => (k === "capacity" ? cap : Reflect.get(t, k)),
        set: (t, k, v) => (k === "capacity" ? (Object.assign(cap, v), true) : Reflect.set(t, k, v)),
      });
      m(view);
      const week = planWeek(cap);
      if (r.week || JSON.stringify(week) !== JSON.stringify(copyWeek(base))) r.week = week;
      for (const e of d.events) if (!before.has(e.id) && e.routine === undefined) e.routine = id;
    }, key && `${id}:${key}`);
}

/** The routine whose week an event is edited on. */
export const routineOfEvent = (inputs: PlanInput, eventId: string): string => inputs.events.find((e) => e.id === eventId)?.routine ?? DEFAULT_ROUTINE;

// ───────────── which routine an event belongs to ─────────────

/** Where a routine's grid shows its events: the whole plan, and the routine being edited (routines-section.tsx). */
export type Belongs = { inputs: PlanInput; current: string };

/** In "Belongs to": every routine. */
export const SHARED = "*";

/** On another routine's grid: an event every routine shares (its editor can leave it out here). */
export const sharedHere = (belongs: Belongs | undefined, id: string) => !!belongs && belongs.current !== DEFAULT_ROUTINE && belongs.inputs.events.find((x) => x.id === id)?.routine === undefined;

/** What an event's "Belongs to" and "Copy to…" show; null when the event is gone. */
export function belongsField({ inputs, current }: Belongs, id: string) {
  const ev = inputs.events.find((x) => x.id === id);
  if (!ev) return null;
  const list = routineList(inputs);
  return {
    value: ev.routine ?? SHARED,
    routines: list.map((r) => ({ id: r.id, name: r.name, here: r.id === current })),
    copyTo: list.filter((r) => r.id !== ev.routine).map((r) => ({ id: r.id, name: r.name })),
    // a shared event, off this routine's days only: its id joins the routine's pauses (undone in its settings)
    canSkip: current !== DEFAULT_ROUTINE && ev.routine === undefined,
  };
}

/** Is the event still on this routine's grid once it belongs to `to`: its own routine, or shared and not paused here? */
export function staysHere({ inputs, current }: Belongs, id: string, to: string): boolean {
  if (to === current) return true;
  if (to !== SHARED) return false;
  const ev = inputs.events.find((x) => x.id === id)!;
  const pauses = new Set((inputs.routines?.find((r) => r.id === current)?.pauses ?? []).map((p) => p.toLowerCase()));
  return !pauses.has(ev.category.toLowerCase()) && !pauses.has(ev.id.toLowerCase());
}

/** The event only on that routine's days, or (SHARED) on every routine's. */
export function giveToRoutine(d: PlanInput, id: string, to: string) {
  const x = d.events.find((y) => y.id === id);
  if (!x) return;
  if (to === SHARED) delete x.routine;
  else x.routine = to;
}

/** A shared event left out of one routine's days. */
export function leaveOut(d: PlanInput, routine: string, id: string) {
  const r = d.routines?.find((x) => x.id === routine);
  if (r && !(r.pauses ?? []).some((p) => p.toLowerCase() === id.toLowerCase())) r.pauses = [...(r.pauses ?? []), id];
}

/** A copy of the event as `inputs` has it, for another routine. A copy of its weekly times only: dated changes stay with the original. */
export function copyToRoutine(d: PlanInput, inputs: PlanInput, id: string, to: string, newId: string) {
  const ev = inputs.events.find((x) => x.id === id);
  if (!ev) return;
  const { id: _id, routine: _r, ...rest } = ev;
  void _id;
  void _r;
  d.events.push({ ...structuredClone(rest), id: newId, routine: to });
}

// ───────────── settings ─────────────

/** The Default routine's settings: the plan's own repeating events, with whether they happen only on its days, and the other routines' names. */
export const defaultSettings = (inputs: PlanInput) => ({
  events: inputs.events.filter((e) => !e.project && !e.date && (e.routine === undefined || e.routine === DEFAULT_ROUTINE)).map((e) => ({ id: e.id, title: e.title, only: e.routine === DEFAULT_ROUTINE })),
  others: routineList(inputs).filter((r) => !r.isDefault).map((r) => r.name).join(", "),
});

/** Is that name another routine's, so Default can't take it? */
export const otherRoutineNamed = (inputs: PlanInput, name: string) => routineList(inputs).some((r) => !r.isDefault && sameName(r.name, name));

/** Empty, or "Default": its usual name. */
export const nameDefaultRoutine = (d: PlanInput, name: string) => void (name && name.toLowerCase() !== "default" ? (d.defaultRoutineName = name) : delete d.defaultRoutineName);

/** A routine's settings: its date ranges, the categories it can pause, and the shared events left out one by one. */
export function routineSettings(inputs: PlanInput, id: string) {
  const routine = (inputs.routines ?? []).find((x) => x.id === id)!;
  // shared events left out one by one ("Leave out here" in an event's editor): their ids among the pauses
  // (a pause naming a category is the category's, as in the text: routines-text.ts)
  const isCategory = (p: string) => inputs.events.some((e) => e.category.trim().toLowerCase() === p.trim().toLowerCase());
  return {
    routine,
    ranges: (inputs.ranges ?? []).filter((g) => g.routine === id),
    skipped: inputs.events.filter((e) => e.routine === undefined && (routine.pauses ?? []).some((p) => !isCategory(p) && sameName(p, e.id))),
    categories: [...new Set(inputs.events.filter((e) => e.routine === undefined).map((e) => e.category).filter(Boolean))].map((name) => ({ name, paused: (routine.pauses ?? []).some((p) => sameName(p, name)) })),
  };
}

/** Its name, place or time zone (undefined: none). */
export function changeRoutine(d: PlanInput, id: string, patch: Partial<Pick<Routine, "name" | "place" | "tz" | "dayKind">>) {
  const x = d.routines?.find((y) => y.id === id);
  if (x) assignOrDelete(x, patch);
}

/** Its days use Default's week, or a copy of it that is its own from then on. */
export function followDefaultWeek(d: PlanInput, inputs: PlanInput, id: string, on: boolean) {
  const x = d.routines?.find((y) => y.id === id);
  if (!x) return;
  const { weekday, weekGrid } = inputs.capacity;
  if (on) delete x.week;
  else x.week = copyWeek({ weekday, ...(weekGrid && { weekGrid }) });
}

/** A category, or one event by its id, off this routine's days or back on them. */
export function pauseIn(d: PlanInput, id: string, what: string, on: boolean) {
  const x = d.routines?.find((y) => y.id === id);
  if (!x) return;
  const next = on ? [...(x.pauses ?? []), what] : (x.pauses ?? []).filter((p) => !sameName(p, what));
  if (next.length) x.pauses = next;
  else delete x.pauses;
}

/** A time zone's name that can be used ("America/Sao_Paulo"). */
export const isZone = (tz: string) => validZone(tz);

// ───────────── date ranges ─────────────

/** Three days that follow the routine, from today (or the plan's start). */
export function addRange(d: PlanInput, inputs: Pick<PlanInput, "horizon">, id: string, routine: string) {
  const from = todayISO() > inputs.horizon.start ? todayISO() : inputs.horizon.start;
  (d.ranges ??= []).push({ id, routine, from, to: addDays(from, 2) });
}

/** The range, with what was decided where it overlaps others. */
export function removeRange(d: PlanInput, id: string) {
  d.ranges = (d.ranges ?? []).filter((x) => x.id !== id);
  d.overlaps = (d.overlaps ?? []).filter((o) => o.a !== id && o.b !== id);
}

/** Its dates, label, travel times and whether it wants a packing task (undefined: none). */
export function changeRange(d: PlanInput, id: string, patch: Partial<Omit<Range, "id" | "routine">>) {
  const g = d.ranges?.find((x) => x.id === id);
  if (g) assignOrDelete(g, patch);
}

function assignOrDelete<T extends object>(x: T, patch: Partial<T>) {
  for (const k of Object.keys(patch) as (keyof T)[]) {
    if (patch[k] === undefined) delete x[k];
    else x[k] = patch[k] as T[keyof T];
  }
}

/** What the routines still ask: overlaps with no choice yet, and trips that may want a packing task. */
export const routineQuestions = (inputs: PlanInput) => ({ overlaps: rangeOverlaps(inputs).filter((o) => o.pick === null), packing: packingSuggestions(inputs) });
