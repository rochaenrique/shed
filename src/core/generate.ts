import { addDays, dateRange, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "./dates";
import { findProject } from "./projects";
import { occurrencesOn } from "./events";
import type { CalendarEvent, PlanInput, Work } from "./schema";

/**
 * Work generated from events (TODO 8, 12): each occurrence of an event with
 * `generates` gets its own small task with a window relative to it ("prep
 * 15m the day before", "review 30m-2h within 2 days after"). Cancelled and
 * replaced occurrences generate nothing, so holidays clean up on their own.
 *
 * The tasks are not stored: compile adds them, under one group per event,
 * with ids `eventId@date#n` so pins and logged hours stick to an occurrence.
 */
export type Generator = NonNullable<CalendarEvent["generates"]>[number];

/** Generated work gets its own colour, so it doesn't look like the event it came from. */
export const GENERATED_COLOR = "#fb923c";

export const generatedId = (eventId: string, date: ISODate, i: number) => `${eventId}@${date}#${i}`;
export const groupId = (eventId: string) => `gen:${eventId}`;
export const projectGroupId = (name: string) => `proj:${name}`;

export function generatedWork(input: Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon" | "work">): Work[] {
  const out: Work[] = [];
  const projectGroups = new Map<string, Work>();
  for (const e of input.events) {
    if (!e.generates?.length) continue;
    const lo = Math.min(...e.generates.map((g) => g.from));
    const hi = Math.max(...e.generates.map((g) => g.to));
    // occurrences just outside the plan can still generate work inside it
    const tasks: Work[] = [];
    for (const date of dateRange(addDays(input.horizon.start, -hi), addDays(input.horizon.end, -lo))) {
      const occ = occurrencesOn(input, date).find((o) => o.eventId === e.id);
      if (!occ || occ.change === "replaced") continue;
      e.generates.forEach((g, i) => {
        const start = addDays(date, g.from);
        const end = addDays(date, g.to);
        if (end < input.horizon.start || start > input.horizon.end) return;
        // with projects: one task in each project, named by its day; without: one under the event
        // the generator's projects, else the event's project (TODO 27), else under the event
        for (const p of g.projects?.length ? g.projects : e.project ? [e.project] : [null]) {
          const found = p === null ? undefined : findProject(input.work, p);
          const parent = p === null ? groupId(e.id) : (found?.id ?? projectGroupId(p));
          if (p !== null && !found && !projectGroups.has(p)) projectGroups.set(p, { id: parent, name: p, color: GENERATED_COLOR, demand: { kind: "fixed", hours: 0 } });
          tasks.push({
            id: generatedId(e.id, date, i) + (p === null ? "" : `:${p}`),
            parent,
            name: p === null ? `${capital(g.name)} · ${e.title} ${formatShort(date)}` : `${capital(g.name)} ${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)}`,
            color: found?.color ?? GENERATED_COLOR,
            start: start < input.horizon.start ? input.horizon.start : start,
            deadline: end > input.horizon.end ? input.horizon.end : end,
            demand: { kind: "fixed", hours: g.hours, ...(g.min !== undefined && { min: g.min }), ...(g.max !== undefined && { max: g.max }) },
            ...(g.when && { when: g.when }),
          });
        }
      });
    }
    if (tasks.length === 0) continue;
    if (tasks.some((t) => t.parent === groupId(e.id))) out.push({ id: groupId(e.id), name: `${e.title} (from events)`, color: GENERATED_COLOR, demand: { kind: "fixed", hours: 0 } });
    out.push(...tasks);
  }
  // projects named by generated work that the plan doesn't have yet
  return [...projectGroups.values(), ...out];
}

/** The plan with generated work added. */
export function withGenerated<T extends PlanInput>(input: T): T {
  const gen = generatedWork(input);
  return gen.length ? { ...input, work: [...input.work, ...gen] } : input;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "day before" · "same day" · "within 2 days after" · "1-3 days before" */
export function windowToText(from: number, to: number): string {
  const n = (k: number) => (Math.abs(k) === 1 ? "1 day" : `${Math.abs(k)} days`);
  if (from === to) return from === 0 ? "same day" : from === -1 ? "day before" : from === 1 ? "day after" : `${n(from)} ${from < 0 ? "before" : "after"}`;
  if (from === 0 && to > 0) return `within ${n(to)} after`;
  if (to === -1 && from < -1) return `within ${n(from)} before`;
  if (from < 0 && to < 0) return `${-to}-${-from} days before`;
  if (from > 0 && to > 0) return `${from}-${to} days after`;
  return `${from}..${to} days`;
}

export function parseWindow(raw: string): { from: number; to: number } | null {
  const t = raw.trim().toLowerCase();
  if (t === "same day" || t === "on the day") return { from: 0, to: 0 };
  if (t === "day before" || t === "the day before") return { from: -1, to: -1 };
  if (t === "day after" || t === "the day after") return { from: 1, to: 1 };
  let m = t.match(/^within\s+(\d+)\s+days?\s+(before|after)$/);
  if (m) return m[2] === "after" ? { from: 0, to: Number(m[1]) } : { from: -Number(m[1]), to: -1 };
  m = t.match(/^(\d+)(?:\s*-\s*(\d+))?\s+days?\s+(before|after)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    return m[3] === "after" ? { from: Math.min(a, b), to: Math.max(a, b) } : { from: -Math.max(a, b), to: -Math.min(a, b) };
  }
  m = t.match(/^(-?\d+)\.\.(-?\d+)\s+days$/);
  if (m && Number(m[1]) <= Number(m[2])) return { from: Number(m[1]), to: Number(m[2]) };
  return null;
}
