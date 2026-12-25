import { addDays, inRange, type ISODate } from "./dates";
import { EMPTY_ROUTINE, hasRoutines, routineOn, type DayRoutine } from "./routines";
import type { DayKind, DaySwitch, PlanInput } from "./schema";

/**
 * List days (docs/list-days-plan.md): a day is a Timeline day, planned at clock times, or a List day: about how many
 * hours, and an order. The closest word wins: the day's own (switched by hand), its routine's, the plan's usual kind.
 */
type KindInput = Pick<PlanInput, "capacity" | "horizon"> & Partial<Pick<PlanInput, "routines" | "ranges" | "overlaps" | "defaultRoutineName" | "dayKind" | "dayKinds">>;

export interface KindOfDay {
  kind: DayKind;
  /** who says so */
  by: "day" | "routine" | "plan";
  /** the day's hours when they were typed; unset: what its week gives */
  hours?: number;
  /** hours kept beyond them ("keep them today too") */
  over?: number;
}

const switchOn = (input: Pick<KindInput, "dayKinds">, date: ISODate): DaySwitch | undefined => input.dayKinds?.findLast((k) => inRange(date, k.from, k.to));

export function kindOn(input: KindInput, date: ISODate, routine?: DayRoutine): KindOfDay {
  const own = switchOn(input, date);
  const more = { ...(own?.hours !== undefined && { hours: own.hours }), ...(own?.over && { over: own.over }) };
  if (own) return { kind: own.kind, by: "day", ...more };
  const r = routine ?? (hasRoutines(input) ? routineOn(input, date) : undefined);
  if (r?.kind && r.id !== EMPTY_ROUTINE) return { kind: r.kind, by: "routine" };
  return { kind: input.dayKind ?? "timeline", by: "plan" };
}

export const isListDay = (input: KindInput, date: ISODate): boolean => kindOn(input, date).kind === "list";

/** Does any day of the plan have a chance of being a List day? (Most plans have none: nothing to look for.) */
export const hasListDays = (input: KindInput): boolean => input.dayKind === "list" || !!input.dayKinds?.some((k) => k.kind === "list") || !!input.routines?.some((r) => r.dayKind === "list");

/** The switches without these dates: a range they fall in is cut around them. */
function without(list: DaySwitch[], dates: ReadonlySet<ISODate>, newId: () => string): DaySwitch[] {
  const [first, last] = [[...dates].sort()[0], [...dates].sort().at(-1)!];
  return list.flatMap((k) => {
    if (k.to < first || k.from > last) return [k];
    const out: DaySwitch[] = [];
    let from: ISODate | null = null;
    for (let d = k.from; ; d = addDays(d, 1)) {
      const end = d > k.to;
      if (!end && !dates.has(d)) from ??= d;
      else if (from) {
        out.push({ ...k, id: out.length ? newId() : k.id, from, to: addDays(d, -1) });
        from = null;
      }
      if (end) return out;
    }
  });
}

/**
 * Switches days: each to a kind, a List day with its hours (`hours`: one number for all, or one for each day; unset:
 * what its week gives). Back to a Timeline day keeps the hours it had as a List day, for the next time.
 */
export function setDayKind(d: PlanInput, dates: ISODate[], kind: DayKind, hours: ((date: ISODate) => number | undefined) | undefined, newId: () => string): void {
  if (!dates.length) return;
  const made = [...new Set(dates)].sort().map((date): DaySwitch => {
    const was = switchOn(d, date);
    const h = hours ? hours(date) : was?.hours;
    return { id: was && was.from === date && was.to === date ? was.id : newId(), from: date, to: date, kind, ...(h !== undefined && { hours: Math.max(0, Math.min(24, h)) }) };
  });
  // days in a row that say the same are one line
  const runs: DaySwitch[] = [];
  for (const k of made) {
    const last = runs.at(-1);
    if (last && addDays(last.to, 1) === k.from && last.hours === k.hours) last.to = k.to;
    else runs.push(k);
  }
  d.dayKinds = [...without(d.dayKinds ?? [], new Set(dates), newId), ...runs].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/** The day is as its routine or the plan has it again. */
export function clearDayKind(d: PlanInput, dates: ISODate[], newId: () => string): void {
  if (!d.dayKinds?.length || !dates.length) return;
  d.dayKinds = without(d.dayKinds, new Set(dates), newId);
  if (!d.dayKinds.length) delete d.dayKinds;
}

/** Other hours for days, said as a change of any day is (the Calendar, the timeline's paint): a List day whose hours were typed takes them; the others follow their week. Undefined: as its week has it. */
export function setTypedHours(d: PlanInput, dates: ISODate[], hours: number | undefined, newId: () => string): void {
  const typed = dates.filter((x) => kindOn(d, x).kind === "list" && kindOn(d, x).hours !== undefined);
  if (typed.length) setDayKind(d, typed, "list", () => hours, newId);
}

/** Hours kept beyond a List day's own (0: none any more). The day must have its own line for it: it gets one. */
export function setOver(d: PlanInput, date: ISODate, over: number, newId: () => string): void {
  const k = kindOn(d, date);
  if (!d.dayKinds?.some((x) => x.from === date && x.to === date)) setDayKind(d, [date], k.kind, () => k.hours, newId);
  const own = d.dayKinds!.findLast((x) => x.from === date && x.to === date)!;
  if (over > 1e-9) own.over = Math.min(24, over);
  else delete own.over;
}
