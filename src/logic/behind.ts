import { eventTakes, offeredHours } from "@/core/compile";
import { addDays, dateRange, weekStart, type ISODate } from "@/core/dates";
import { hasListDays, kindOn } from "@/core/day-kind";
import { viewLog, workedOn, type LogEntry } from "@/core/log";
import { fmtH, fmtLogged } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createListeners, kept, onChangedOutside } from "./device";
import { daysName, giveDayHours, hoursOf, workedHours, type Switching } from "./list-day";

/** Being behind on List days (docs/list-days-plan.md §6): a deadline today's hours don't hold, and the week's hours against yours. */

export interface Risk {
  workId: string;
  name: string;
  deadline: ISODate;
  /** it needs this much of today, from now on (with the buffer's part) */
  needs: number;
  /** hours of it that no day until then holds */
  short: number;
  /** and the day has this much left */
  have: number;
  /** hours from now with which today holds it; null: today is too short for that */
  give: number | null;
}

const EPS = 1e-6;
const up = (h: number) => Math.ceil(h * 4 - EPS) / 4;

/** The first deadline that doesn't hold as the days are, on a List day; null when all do (or you left it for today). */
export function riskToday(p: Pick<Switching, "inputs" | "sched" | "log" | "today" | "now" | "onTimer">, left = leftRisks()): Risk | null {
  const { inputs, sched, log, today } = p;
  const k = kindOn(inputs, today);
  const di = sched?.days.findIndex((d) => d.date === today) ?? -1;
  if (!sched || k.kind !== "list" || di < 0) return null;
  const done = viewLog(log).done;
  const short = sched.buckets
    .filter((b) => b.mode === "fixed" && b.shortfall >= 0.25 && b.from <= today && b.deadline >= today && !b.summed && !done.has(b.id) && !(left.date === today && left.ids.includes(b.id)))
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || (a.deadlineTime ?? "24").localeCompare(b.deadlineTime ?? "24"));
  const b = short[0];
  if (!b) return null;
  const worked = workedHours(log, today) + (p.onTimer ?? 0);
  const have = Math.max(0, hoursOf(inputs, sched.days[di]) - worked);
  // the buffer keeps its part of what is added
  const give = up(have + b.shortfall / Math.max(0.1, 1 - inputs.modifiers.buffer));
  return { workId: b.id, name: b.name, deadline: b.deadline, needs: give, short: b.shortfall, have, give: give <= (24 * 60 - p.now) / 60 ? give : null };
}
/** Up to this many days ahead a deadline speaks of today; after it, of all the days until then: they can still get more. */
const SOON = 3;
/** "Report is due Fri Dec 11: it needs 4h today, you have 3h"; further off, "Report is due Sun Jan 3: 5h of it don't fit before then" */
export const riskText = (r: Risk, today: ISODate) =>
  `${r.name} is due ${daysName([r.deadline], today)}: ${r.deadline <= addDays(today, SOON) ? `it needs ${fmtH(r.needs)} today, you have ${fmtLogged(r.have)}` : `${fmtH(up(r.short))} of it ${r.short > 1 ? "don't" : "doesn't"} fit before then`}`;
/** Today gets the hours it takes. False: it has too few left. */
export function makeRoom(p: Switching, r: Risk): boolean {
  // (typed hours are what its events take from)
  if (r.give !== null) giveDayHours(p, [p.today], r.give + eventTakes(p.inputs, p.today));
  return r.give !== null;
}

// ---- left as it is, for the day, on this device

const LEFT = "shed.riskLeft";
interface LeftRisks {
  date: string;
  ids: string[];
}
const NONE: LeftRisks = { date: "", ids: [] };
let read: { raw: string | null; left: LeftRisks } = { raw: null, left: NONE };
const listeners = createListeners();
export const onLeftRisks = (l: () => void) => {
  const [a, b] = [listeners.subscribe(l), onChangedOutside((k) => k === LEFT && l())];
  return () => {
    a();
    b();
  };
};
/** The same object until it changes. */
export function leftRisks(): LeftRisks {
  let raw: string | null = null;
  try {
    raw = kept.get(LEFT);
  } catch {
    // no storage: nothing is left
  }
  if (raw === read.raw) return read.left;
  const [date, ...ids] = raw?.split("|") ?? [];
  read = { raw, left: date ? { date, ids } : NONE };
  return read.left;
}
export function leaveRisk(workId: string, today: ISODate) {
  const was = leftRisks();
  try {
    kept.set(LEFT, [today, ...new Set([...(was.date === today ? was.ids : []), workId])].join("|"));
  } catch {
    // no storage: it shows again
  }
  listeners.changed();
}

// ---- Keep me to my hours

export interface OwnHours {
  /** worked on those days */
  done: number;
  /** their hours */
  of: number;
  days: number;
}
/** What was worked on the List days of a range against their hours: those over, and what today has beyond its own. Never what is still ahead. */
export function ownHours(inputs: PlanInput, log: LogEntry[], from: ISODate, to: ISODate, today: ISODate, onTimer = 0): OwnHours | null {
  if (!hasListDays(inputs)) return null;
  const worked = workedOn(viewLog(log));
  const out: OwnHours = { done: 0, of: 0, days: 0 };
  let over = 0;
  for (const d of dateRange(from < inputs.horizon.start ? inputs.horizon.start : from, to < today ? to : today)) {
    const k = kindOn(inputs, d);
    if (k.kind !== "list") continue;
    const hours = Math.max(0, (k.hours ?? offeredHours(inputs, d)) - eventTakes(inputs, d));
    const did = (worked.get(d) ?? 0) + (d === today ? onTimer : 0);
    if (d === today) over = Math.max(0, did - hours);
    else {
      out.done += did;
      out.of += hours;
      out.days++;
    }
  }
  out.done += over;
  return out.days || over > EPS ? out : null;
}
export const weekHours = (inputs: PlanInput, log: LogEntry[], today: ISODate, onTimer = 0) => ownHours(inputs, log, weekStart(today), addDays(weekStart(today), 6), today, onTimer);
/** "18h of 24h, 6h behind" */
export function hoursText(h: OwnHours): string {
  const by = h.done - h.of;
  return `${fmtLogged(h.done)} of ${fmtH(h.of)}, ${Math.abs(by) < 0.125 ? "as you said" : `${fmtLogged(Math.abs(by))} ${by < 0 ? "behind" : "ahead"}`}`;
}
/** Whether the plan keeps you to your hours (off: it never says). */
export function setKeepHours(d: PlanInput, on: boolean) {
  if (on) d.keepHours = true;
  else delete d.keepHours;
}
