import { addDays, todayISO, type ISODate } from "@/core/dates";
import { toMinutes } from "@/core/events";
import type { LogEntry } from "@/core/log";
import { quickRanges } from "@/core/quick-time";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Slot } from "@/core/schema";
import { editRange, minutesOf, rangeSnapshot, rangeState, removeSlot, restoreRange, samePlan, slotContents, slotDiff, slotEnd, slotFree, slotSuggestions, type RangeEdit, type SlotItem, type Suggestion } from "@/core/slots";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import type { Update } from "./session";

/**
 * The time range panel (core/slots.ts): what is in a range of a day and may go there, what a press there changes, and
 * the day's ranges. Every change is one of the plan at once.
 */

export type { RangeEdit, SlotItem, TaskRow };

export interface SlotRange {
  date: ISODate;
  start: number;
  end: number;
  /** the range it is in the plan once it's used (Slot.id) */
  id?: string;
}
type RangeAt = SlotRange & { id: string };

/** What a change of a range needs. */
export interface ChangingRange {
  sched: Schedule | null;
  log: LogEntry[];
  update: Update;
  /** with every change, in the same step (Today: re-plan from now when it's today) */
  also?: (d: PlanInput, date: ISODate) => void;
  /** after a change */
  onApplied?: (date: ISODate) => void;
}

// ---- the range a view has open

const storedRange = (slots: Slot[] | undefined, id: string | undefined) => (id ? slots?.find((s) => s.id === id) : undefined);
const timesOf = (s: Slot): RangeAt => ({ id: s.id, date: s.date, start: toMinutes(s.start), end: slotEnd(s) });

/** The range picked as it is now: once it's used, its times are the plan's. */
export function rangeNow(slots: Slot[] | undefined, picked: SlotRange | null): SlotRange | null {
  const kept = storedRange(slots, picked?.id);
  return picked && (kept ? timesOf(kept) : picked);
}

/** New times for a range: one of the plan changes there. False when it isn't in the plan yet, or has these times. */
export function retimeRange(p: ChangingRange & { inputs: PlanInput }, r: RangeAt): boolean {
  const s = storedRange(p.inputs.slots, r.id);
  if (!s || (toMinutes(s.start) === r.start && slotEnd(s) === r.end)) return false;
  p.update((d) => {
    editRange(d, p.sched, p.log, { ...r, start: toMinutes(s.start), end: slotEnd(s) }, { do: "range", start: r.start, end: r.end });
    p.also?.(d, r.date);
  }, `range-times-${r.id}`);
  p.onApplied?.(r.date);
  return true;
}

// ---- what the panel shows

/** What a range holds: its free time, what is planned there, what's switched on, and what could go there instead. */
export function rangePanel(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], at: RangeAt) {
  const { id, date, start, end } = at;
  const freeMin = minutesOf(slotFree(inputs, date, start, end, id));
  const here = slotContents(sched, date, start, end);
  const st = rangeState(inputs, sched, at);
  // what to put here instead: that day's tasks first, each part best first
  const sug = slotSuggestions(inputs, sched, log, date, start, end, Infinity);
  // time each of the others needs at least, and what is spoken for: with none left, another task has no room
  const spoken = st.on.reduce((m, t) => m + (t.minutes ?? 15), 0);
  return {
    freeMin,
    here,
    st,
    minutesHere: new Map(here.map((x) => [x.workId, x.minutes])),
    // what the range shows on top: your choices, what shed put in, and what is fixed there
    shown: new Set([...(st.none ? [] : [...st.on, ...st.filled].map((x) => x.workId)), ...st.fixed.keys()]),
    ranked: new Map<string, { s: Suggestion; day: boolean; rank: number }>([...sug.day.map((s) => ({ s, day: true })), ...sug.open.map((s) => ({ s, day: false }))].map((x, rank) => [x.s.workId, { ...x, rank }])),
    /** switched off here */
    offHere: new Set((st.slot?.skip ?? []).map((k) => k.workId)),
    full: !st.none && spoken + 15 > freeMin,
    /** the range as the plan has it, to tell whether it changed */
    text: JSON.stringify(st.slot ?? null),
  };
}
type RangePanel = ReturnType<typeof rangePanel>;

/** The task list's rows on that day, before the panel's filters. */
export const rowsOn = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate) => taskRows(inputs, sched, log, date, { generated: true });

export type Show = "all" | "day" | "project" | "fits" | "short" | "due";
type Finding = { q: string; mode: Parameters<typeof matches>[2]; show: Show; /** its id, "" for all */ project: string; today: ISODate };

/** The tasks to put here instead: the ones that can go in and that the search and filters let through, best first. */
export function choicesFor(inputs: PlanInput, rows: TaskRow[], { ranked, shown, freeMin }: Pick<RangePanel, "ranked" | "shown" | "freeMin">, date: ISODate, { q, mode, show, project, today }: Finding): TaskRow[] {
  return rows
    .filter((r) => {
      const x = ranked.get(r.w.id);
      if (!x || shown.has(r.w.id) || (project && r.project?.id !== project) || !matches(r, q, mode, today, inputs)) return false;
      const why = x.s.why;
      switch (show) {
        case "day":
          return x.day;
        case "project":
          return why.startsWith("same project");
        case "fits":
          return why.startsWith("finish it here") || (x.s.left > 0 && x.s.left <= freeMin / 60 + 1e-9);
        case "short":
          return r.shortfall >= 0.25;
        case "due":
          return r.deadline !== null && r.deadline <= addDays(date, 7);
        default:
          return true;
      }
    })
    .sort((a, b) => ranked.get(a.w.id)!.rank - ranked.get(b.w.id)!.rank);
}

export const labelIn = (inputs: PlanInput, sched: Schedule | null, id: string) => sched?.buckets.find((b) => b.id === id)?.label ?? inputs.work.find((w) => w.id === id)?.name ?? id;
export const colorIn = (inputs: PlanInput, sched: Schedule | null, id: string) => sched?.buckets.find((b) => b.id === id)?.color ?? inputs.work.find((w) => w.id === id)?.color;

/** What a change did to the range: each task in it before or after, and how it changed. */
export const rangeChanges = (before: SlotItem[], after: SlotItem[]) =>
  slotDiff(before, after).map((c) => ({ ...c, how: !c.before ? "enters" : !c.after ? "leaves" : c.after > c.before ? "grows" : c.after < c.before ? "shrinks" : "stays" }));

/** Quick ranges on a day, as the time and date pickers have (core/quick-time.ts): from now on today, and the usual parts of the day. */
export const quickRangesOn = (date: ISODate, today: ISODate) => quickRanges(date === today, 0);
/** One of them pressed: its times by the clock now. */
export function quickRangeNow(date: ISODate, label: string) {
  const d = new Date();
  return quickRanges(date === todayISO(), d.getHours() * 60 + d.getMinutes()).find((x) => x.label === label)?.value;
}

// ---- what a press changes

// a group, or a task that's done or not planned yet, can't go in
const known = (p: RangePanel, workId: string) => p.shown.has(workId) || p.ranked.has(workId);

/** The whole range given to one task; null when it can't be. */
export const onlyThis = (p: RangePanel, workId: string): RangeEdit | null => (known(p, workId) && p.freeMin >= 15 && !p.st.fixed.has(workId) ? { do: "only", workId } : null);

/** A task's switch pressed: off when it's in, on when there's room for it; null when it can't change. */
export function switchTask(p: RangePanel, workId: string): RangeEdit | null {
  const { st } = p;
  if (st.fixed.get(workId) === "set time" || !known(p, workId)) return null;
  if (!st.none && (st.fixed.has(workId) || st.on.some((t) => t.workId === workId))) return { do: "off", workId };
  return (st.none ? p.freeMin >= 15 : !p.full) ? { do: "on", workId } : null;
}
/** What you set for a task goes, when it's one of those switched on. */
export const letShedDecide = (p: RangePanel, workId: string): RangeEdit | null => (p.st.on.some((t) => t.workId === workId) ? { do: "auto", workId } : null);
/** A task shown in the range leaves it; one at a set time can't. */
export const notHere = (p: RangePanel, workId: string): RangeEdit | null => (!p.st.none && p.shown.has(workId) && p.st.fixed.get(workId) !== "set time" ? { do: "off", workId } : null);

/** One press in the panel: the range becomes one of the plan's, with that changed. */
export function changeRange(p: ChangingRange, at: RangeAt, e: RangeEdit, key?: string) {
  p.update((d) => {
    editRange(d, p.sched, p.log, at, e);
    p.also?.(d, at.date);
  }, key);
  p.onApplied?.(at.date);
}

// ---- Restore

/** How things are when the panel opens, for Restore. */
export const openedWith = (inputs: PlanInput, log: LogEntry[], sched: Schedule | null, date: ISODate) => ({ inputs, log, sched, snap: rangeSnapshot(inputs, date) });
type Opened = ReturnType<typeof openedWith>;

/**
 * What Restore would do: only the range's own changes go back; when nothing else changed since, it's exactly the plan
 * shown then (`same`). `dropped`: the blocks you fixed that a switch let go since.
 */
export function restoreCheck(inputs: PlanInput, opened: Opened, id: string, dropped: string[]): { same: boolean; changed: boolean } {
  if (inputs === opened.inputs) return { same: true, changed: false };
  const d = structuredClone(inputs);
  restoreRange(d, id, opened.snap, dropped);
  const { replanFrom, ...rest } = d;
  const whole = { ...rest, ...(opened.inputs.replanFrom && { replanFrom: opened.inputs.replanFrom }) } as PlanInput;
  return { same: samePlan(whole, opened.inputs), changed: !samePlan({ ...inputs, replanFrom }, d) };
}

/** The range as it was when it was opened; changes made elsewhere stay. */
export function restoreOpened(p: ChangingRange, opened: Opened, id: string, date: ISODate, dropped: string[], same: boolean) {
  p.update(
    (d) => {
      restoreRange(d, id, opened.snap, dropped);
      if (!same) p.also?.(d, date);
      else if (opened.inputs.replanFrom) d.replanFrom = opened.inputs.replanFrom;
      else delete d.replanFrom;
    },
    undefined,
    same && opened.sched ? { inputs: opened.inputs, log: opened.log, sched: opened.sched } : undefined,
  );
  if (!same) p.onApplied?.(date);
}

// ---- the day's ranges

/** "Gizmo", "A, B", "No work here", "shed decides, without A". */
export function describeSlot(s: Slot, labelOf: (id: string) => string): string {
  if (s.kind === "clear") return "No work here";
  const names = (xs: { workId: string }[] = []) => xs.map((x) => labelOf(x.workId)).join(", ");
  return s.tasks?.length ? names(s.tasks) : `shed decides${s.skip?.length ? `, without ${names(s.skip)}` : ""}`;
}

/** The day's ranges in order: their times, what each says, and the range to open. */
export const rangesOn = (inputs: PlanInput, sched: Schedule | null, date: ISODate) =>
  (inputs.slots ?? [])
    .filter((s) => s.date === date)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((s) => ({ id: s.id, start: s.start, end: s.end, range: timesOf(s), text: describeSlot(s, (id) => labelIn(inputs, sched, id)), kind: s.kind === "clear" ? ("clear" as const) : s.tasks?.length ? ("tasks" as const) : ("free" as const) }));

/** A range taken back: its pins go and the plan returns to normal there. */
export function takeBackRange(p: Pick<ChangingRange, "also" | "onApplied"> & { update: Update }, r: { id: string; date: ISODate }) {
  p.update((d) => {
    removeSlot(d, r.id);
    p.also?.(d, r.date);
  });
  p.onApplied?.(r.date);
}
