import { addDays, type ISODate } from "./dates";
import { homePlace, placeOf, projectPlace, travelMinutes, type Located } from "./places";
import { projectOf } from "./projects";
import type { Lock, PlanInput, Work } from "./schema";

/**
 * Tasks at a time you set (TODO: meeting-like work). Most tasks are planned
 * around the day by the planner; a few happen at a time agreed with someone:
 * a meeting, a tutoring session, picking up a package at 15:00. Those carry
 * `setTime`:
 *
 * - day and time: held there for their whole length (a timed pin made here,
 *   never stored, so the task and its time can't drift apart);
 * - a day only: planned on that day, and you're asked to pick the time;
 * - neither: "I'll pick it later". Planned within its window (held near its
 *   end, like a repeat whose day is picked each time) and you're asked
 *   `remind` days before.
 *
 * Unless said otherwise they are essential: agreed with someone, they happen.
 *
 * A task may also say where it happens (`places`): one place, or several
 * when that's still open (online from home, or in person somewhere). Until the
 * time (and place) is picked, the longest round trip from home is reserved in
 * its time; once picked, the day gets the real commutes, like an event's.
 */

export const DEFAULT_REMIND = 2;

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Fixed hours of a task (0 for other kinds of time: a set time needs a length). */
export const taskHours = (w: Pick<Work, "demand">) => (w.demand.kind === "fixed" ? w.demand.hours : 0);

/** The day and time are both set: the task is held there. */
export const isTimed = (w: Pick<Work, "setTime">): w is Work & { setTime: { date: ISODate; start: string } } => !!w.setTime?.date && !!w.setTime.start;

/** Waiting for you to pick its time (and maybe its day and place). */
export const needsPick = (w: Pick<Work, "setTime" | "places">) => !!w.setTime && (!w.setTime.start || !w.setTime.date || (w.places?.length ?? 0) > 1);

type Where = Pick<PlanInput, "places" | "travel"> & Partial<Pick<PlanInput, "work" | "series">>;
type Placed = Pick<Work, "places"> & Partial<Pick<Work, "id" | "setTime">>;

/**
 * The task's places that the plan knows, as the plan spells them. A task at a
 * set time (a meeting) with no place of its own is where its project's events
 * usually are, like an event. Other tasks aren't: homework in a class's
 * project is done anywhere, not at the class.
 */
export function taskPlaces(input: Where, w: Placed): string[] {
  const own = [...new Set((w.places ?? []).map((p) => placeOf(input, p)).filter((p): p is string => !!p))];
  if (own.length || w.places?.length || !w.setTime || !w.id || !input.work) return own;
  const project = projectOf(input.work, w.id);
  const p = project && project.id !== w.id ? projectPlace(input, project.name) : undefined;
  return p ? [p] : [];
}

/** Minutes of a round trip home ↔ `place` (0 at home, or when unknown). */
export function roundTrip(input: Where, place: string): number {
  const home = homePlace(input);
  if (!home) return 0;
  return 2 * (travelMinutes(input, home, place) ?? 0);
}

/** Of the task's places, the one with the longest round trip (where to plan for until it's decided). */
export function worstPlace(input: Where, w: Placed): string | undefined {
  const ps = taskPlaces(input, w);
  return ps.sort((a, b) => roundTrip(input, b) - roundTrip(input, a))[0];
}

/** Hours reserved for getting there and back while the time isn't picked. */
export function travelReserve(input: Where, w: Placed): number {
  if (!w.setTime || isTimed(w)) return 0;
  const p = worstPlace(input, w);
  return p ? Math.ceil(roundTrip(input, p) / 15) / 4 : 0;
}

/**
 * The plan as the engine sees it: each task with a day and time gets a timed
 * pin for its length (replacing other pins of it); a day without a time keeps
 * it to that day; one waiting to be picked carries its travel reserve and, with
 * a deadline, waits at the end of its window (never today while later days remain).
 */
export function withSetTimes<T extends Pick<PlanInput, "work" | "locks" | "places" | "travel">>(input: T, today?: ISODate): T {
  if (!input.work.some((w) => w.setTime)) return input;
  const timed = new Set<string>();
  const locks: Lock[] = [];
  // held to that day: the time of day its own deadline had isn't about it
  const onDay = ({ deadlineTime: _t, ...w }: Work, date: ISODate): Work => (void _t, { ...w, start: date, deadline: date });
  const work = input.work.map((raw) => {
    if (!raw.setTime || raw.demand.kind !== "fixed" || raw.repeat) return raw;
    const st = raw.setTime;
    const hours = raw.demand.hours;
    // agreed with someone: it happens, so it's never what gets cut first (unless you say so)
    const w = raw.essential === undefined ? { ...raw, essential: true } : raw;
    if (isTimed(w)) {
      timed.add(w.id);
      locks.push({ workId: w.id, date: st.date!, hours, start: st.start! });
      return onDay(w, st.date!);
    }
    const reserve = travelReserve(input, w);
    const demand = reserve > 0 ? { kind: "fixed" as const, hours: hours + reserve } : w.demand;
    if (st.date) return { ...onDay(w, st.date), demand };
    if (!w.deadline) return { ...w, demand };
    const first = w.start ?? w.deadline;
    let start = addDays(w.deadline, -1) > first ? addDays(w.deadline, -1) : first;
    if (today && start <= today && today < w.deadline) start = addDays(today, 1);
    return { ...w, demand, start };
  });
  return { ...input, work, locks: [...input.locks.filter((l) => !timed.has(l.workId)), ...locks] };
}

export interface TimePrompt {
  workId: string;
  name: string;
  /** the day, when already known: only the time is left */
  date?: ISODate;
  /** the days it can happen on */
  from: ISODate;
  to: ISODate;
  hours: number;
  /** the places still open (more than one: pick one) */
  places: string[];
}

/**
 * One-off tasks waiting for their time (and day, and place) to be picked,
 * from `remind` days before their first possible day. Repeating tasks keep
 * their own prompts (repeat.ts).
 */
export function timePrompts(input: Pick<PlanInput, "work" | "horizon" | "places" | "travel">, today: ISODate, done: (id: string) => boolean = () => false): TimePrompt[] {
  const out: TimePrompt[] = [];
  for (const w of input.work) {
    if (!w.setTime || w.repeat || !needsPick(w) || done(w.id)) continue;
    if ((w.status ?? "next") === "dropped") continue;
    const from = w.setTime.date ?? (w.start && w.start > today ? w.start : today);
    const to = w.setTime.date ?? w.deadline ?? input.horizon.end;
    if (to < today) continue;
    if (addDays(from, -(w.setTime.remind ?? DEFAULT_REMIND)) > today) continue;
    out.push({ workId: w.id, name: w.name, ...(w.setTime.date && { date: w.setTime.date }), from: from < today ? today : from, to, hours: taskHours(w), places: taskPlaces(input, w) });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** Sets the day and time (and, if given, the place) a task happens at. */
export function pickTime(d: Pick<PlanInput, "work" | "locks">, workId: string, date: ISODate, start: string, place?: string): void {
  const w = d.work.find((x) => x.id === workId);
  if (!w) return;
  w.setTime = { ...w.setTime, date, start };
  if (place) w.places = [place];
  // the set time is the task's own: older pins of it go
  d.locks = d.locks.filter((l) => l.workId !== workId);
}

/**
 * Tasks at a place on `date` at a known time, for the day's commutes: a task
 * with its day and time set, or one pinned at a time; an undecided place
 * counts as the farthest one.
 */
export function placedTasksOn(input: Partial<Pick<PlanInput, "work" | "locks">> & Where, date: ISODate): Located[] {
  if (!input.work?.length || !input.places?.length) return [];
  const out: Located[] = [];
  const seen = new Set<string>();
  for (const w of input.work) {
    const place = worstPlace(input, w);
    if (!place) continue;
    if (isTimed(w)) {
      if (w.setTime.date !== date) continue;
      const a = toMin(w.setTime.start);
      out.push({ start: a, end: Math.min(24 * 60, a + Math.round(taskHours(w) * 60)), place, title: w.name });
      seen.add(w.id);
      continue;
    }
    for (const l of input.locks ?? []) {
      if (l.workId !== w.id || l.date !== date || !l.start || seen.has(w.id)) continue;
      const a = toMin(l.start);
      out.push({ start: a, end: Math.min(24 * 60, a + Math.round(l.hours * 60)), place, title: w.name });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// ───────────────────────── text ─────────────────────────
//
//   set time: 2026-12-09 14:00
//   set time: 2026-12-09, remind 1d
//   set time: later, remind 3d
//   at: home or office

export function setTimeText(st: NonNullable<Work["setTime"]>): string {
  const when = [st.date, st.start].filter(Boolean).join(" ") || "later";
  return st.remind !== undefined && !(st.date && st.start) ? `${when}, remind ${st.remind}d` : when;
}

export function parseSetTime(raw: string): NonNullable<Work["setTime"]> | string {
  const parts = raw.split(",").map((s) => s.trim().toLowerCase());
  const out: NonNullable<Work["setTime"]> = {};
  const head = parts[0].split(/\s+/).filter(Boolean);
  for (const t of head) {
    if (t === "later") continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) out.date = t;
    else if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) out.start = t.padStart(5, "0");
    else return `"${raw.trim()}" should be like "2026-12-09 14:00", "2026-12-09" or "later, remind 3d".`;
  }
  for (const p of parts.slice(1)) {
    const m = p.match(/^remind\s+(\d+)\s*(?:d|days?)?(?:\s+(?:ahead|before))?$/);
    if (!m || Number(m[1]) > 60) return `"${p}" should be like "remind 3d".`;
    out.remind = Number(m[1]);
  }
  return out;
}

export const placesText = (ps: string[]) => ps.join(" or ");
export const parsePlaces = (raw: string) =>
  raw
    .split(/\s+or\s+|\s*,\s*|\s*\/\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Moving a block of a task at a set time moves the task's time (its pin is
 * made from it, so a pin of its own would be dropped). False when the task
 * has no set time: move it with pins as usual.
 */
export function moveSetTime(d: Pick<PlanInput, "work" | "locks" | "replanFrom">, workId: string, date: ISODate, start: string, today?: ISODate): boolean {
  const w = d.work.find((x) => x.id === workId);
  if (!w?.setTime) return false;
  pickTime(d, workId, date, start);
  if (today && (date === today || w.setTime.date === today)) d.replanFrom = today;
  return true;
}
