import { z } from "zod";
import type { Allocation } from "./schema";

/**
 * The plan's log (TODO R4.4): what happened, as opposed to the plan setup.
 * Append-only and not versioned, so ticking something off never makes a
 * history node and undoing a setup edit never undoes a tick. Entries carry
 * random ids, so two copies of a log (phone and laptop) merge by union.
 * A mistake is undone by a `remove` entry, never by deleting.
 */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const base = { id: z.string(), at: z.number() };

export const LogEntrySchema = z.discriminatedUnion("kind", [
  /** time spent on a work item on a day; the latest entry per (work, date, block) counts */
  z.object({
    ...base,
    kind: z.literal("checkin"),
    workId: z.string(),
    date: isoDate,
    hours: z.number().min(0).max(24),
    /** which planned block; "day" = the day's total for that item */
    block: z.string().default("day"),
    outcome: z.enum(["done", "partial", "skipped"]).optional(),
    /**
     * ticked before the block was over (14 Dec 2026): the hours count for the task, but hold no time on
     * the day, so the rest of the block (or all of it, ticked before it began) is free for other work
     */
    free: z.boolean().optional(),
    /**
     * on a skipped block: when it would have ended ("HH:MM"). Its task isn't planned again before then
     * (core/skip.ts). Older entries have none: they only say the block was skipped
     */
    until: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    /** from the timer (core/timer.ts; `block` is "s:" and the stretch): the clock time it began at */
    from: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    /** of its hours, those another task on at the same time counts already: the day has them once */
    also: z.number().min(0).max(24).optional(),
  }),
  /** the task is finished (whatever its estimate said) */
  z.object({ ...base, kind: z.literal("done"), workId: z.string(), date: isoDate }),
  /** a checklist habit, reminder nudge or marker ticked off on a date */
  z.object({ ...base, kind: z.literal("tick"), ref: z.string(), date: isoDate }),
  /** an item of a task's checklist ticked (1), unticked (0) or moved along (core/steps.ts); the latest counts, all of them are its pace */
  z.object({ ...base, kind: z.literal("step"), workId: z.string(), step: z.string(), value: z.number().min(0), date: isoDate }),
  /** the plan the user accepted: hours (and clock blocks) per item per day */
  z.object({
    ...base,
    kind: z.literal("accept"),
    /** the branch it was accepted on (its id, see history.ts); none: main (accepts made before branches had their own) */
    branch: z.string().optional(),
    from: isoDate,
    /**
     * The last day it covered (the plan's end then). Days after it aren't accepted yet, so a longer
     * plan doesn't read them as "accepted 0" (TODO "Before more days" A5). Older entries have none and
     * cover every day, as before; the next accept stores it.
     */
    to: isoDate.optional(),
    /**
     * With a two-level horizon (coarse.ts): the near window's last day when it was accepted. Re-plans
     * keep that boundary while the deadlines allow (CoarseOptions.hold), so it doesn't move on small edits.
     */
    near: isoDate.optional(),
    /**
     * With a two-level horizon: the far cells then (first and last day). Their days' hours in `alloc` are a
     * spread of each cell's total, so the pull toward this plan and "changes since accepted" compare those
     * days per cell, not per day. Older entries and plans without far cells have none.
     */
    cells: z.array(z.object({ from: isoDate, to: isoDate })).optional(),
    alloc: z.array(z.object({ workId: z.string(), date: isoDate, hours: z.number(), start: z.string().optional() })),
  }),
  /** cancels an earlier entry */
  z.object({ ...base, kind: z.literal("remove"), target: z.string() }),
]);

export type LogEntry = z.infer<typeof LogEntrySchema>;
export type Accepted = Extract<LogEntry, { kind: "accept" }>;

/** The last day an accepted plan covers (older entries: every day). */
export function acceptedTo(a: Pick<Accepted, "to">): string {
  return a.to ?? "9999-12-31";
}
export const LogSchema = z.array(LogEntrySchema);

const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

/** An entry before it gets its id (and, unless given, its timestamp). */
export type NewEntry = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, "id" | "at"> & { at?: number } : never) : never;

/** Builds an entry with a fresh id and timestamp. */
export function entry(e: NewEntry): LogEntry {
  return { id: uid(), at: Date.now(), ...e } as LogEntry;
}

const order = (a: LogEntry, b: LogEntry) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Union by id, in time order. Merging a log with itself (or a copy) changes nothing. */
export function mergeLogs(a: LogEntry[], b: LogEntry[]): LogEntry[] {
  const byId = new Map<string, LogEntry>();
  for (const e of a) byId.set(e.id, e);
  for (const e of b) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort(order);
}

export interface LogView {
  /** hours per (work, date): the sum over blocks of each block's latest check-in */
  actuals: Allocation[];
  /** check-ins per (work, date, block), latest only */
  checkins: Map<string, Extract<LogEntry, { kind: "checkin" }>>;
  /** finished work and the date it was marked done */
  done: Map<string, string>;
  /** `${ref}@${date}` ticked */
  ticks: Set<string>;
  /** the latest accepted plan */
  accepted: Accepted | null;
}

/** What time with no task is logged on ("not sure"): it counts for the day, and for no task. */
export const UNSURE = "?unsure";

/** Hours really worked on a day: each minute once, whatever was on. */
export function workedOn(v: Pick<LogView, "checkins">): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of v.checkins.values()) if (c.hours > 0) out.set(c.date, (out.get(c.date) ?? 0) + Math.max(0, c.hours - (c.also ?? 0)));
  return out;
}

export const checkinKey = (workId: string, date: string, block = "day") => `${workId}|${date}|${block}`;

/** Reads the log: what's in effect after removals, latest entry winning. */
export function viewLog(log: LogEntry[]): LogView {
  const removed = new Set(log.flatMap((e) => (e.kind === "remove" ? [e.target] : [])));
  const live = [...log].filter((e) => !removed.has(e.id)).sort(order);
  const checkins = new Map<string, Extract<LogEntry, { kind: "checkin" }>>();
  const done = new Map<string, string>();
  const ticks = new Set<string>();
  let accepted: Accepted | null = null;
  for (const e of live) {
    if (e.kind === "checkin") checkins.set(checkinKey(e.workId, e.date, e.block), e);
    else if (e.kind === "done") done.set(e.workId, e.date);
    else if (e.kind === "tick") ticks.add(`${e.ref}@${e.date}`);
    else if (e.kind === "accept") accepted = e;
  }
  const sums = new Map<string, Allocation>();
  for (const c of checkins.values()) {
    const k = `${c.workId}|${c.date}`;
    const a = sums.get(k) ?? { workId: c.workId, date: c.date, hours: 0 };
    a.hours += c.hours;
    sums.set(k, a);
  }
  return { actuals: [...sums.values()].map((a) => ({ ...a, hours: Math.min(24, a.hours) })), checkins, done, ticks, accepted };
}

/** Every accepted plan in effect or replaced since, oldest first (Review reads a past day's plan from the one it had). */
export function acceptsOf(log: LogEntry[]): Accepted[] {
  const removed = new Set(log.flatMap((e) => (e.kind === "remove" ? [e.target] : [])));
  return log.filter((e): e is Accepted => e.kind === "accept" && !removed.has(e.id)).sort(order);
}

/** The entries that cancel whatever is in effect for a key (e.g. untick, clear a day's log). */
export function removeEntries(log: LogEntry[], match: (e: LogEntry) => boolean): LogEntry[] {
  const removed = new Set(log.flatMap((e) => (e.kind === "remove" ? [e.target] : [])));
  return log.filter((e) => !removed.has(e.id) && e.kind !== "remove" && match(e)).map((e) => entry({ kind: "remove", target: e.id }));
}

/** v2 plans kept logged hours inside the plan; they become day check-ins. */
export function actualsToLog(actuals: Allocation[], at = 0): LogEntry[] {
  return actuals.map((a, i) => ({ id: `migrated-${a.workId}-${a.date}-${i}`, at, kind: "checkin" as const, workId: a.workId, date: a.date, hours: a.hours, block: "day" }));
}
