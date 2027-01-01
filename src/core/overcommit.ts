import { isListDay, kindOn, setTypedHours } from "./day-kind";
import { addDays, formatShort, WEEKDAY_SHORT, type ISODate } from "./dates";
import { setDay } from "./date-ref";
import { toClock } from "./events";
import { dueKey, withTime } from "./due-time";
import { fixedKey, type CompiledPlan } from "./compile";
import { fmtH, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";

/**
 * Overcommit summary (TODO 16): when work is short, one view of how much, by
 * when, where the cuts fell and what would fix it. Plain arithmetic on the
 * compiled plan and the results; suggestions are estimates, not re-solves.
 */
export interface OvercommitSummary {
  /** total hours short, over all items */
  total: number;
  /** the earliest deadline by which demand passes capacity, if one does */
  byWhen: ISODate | null;
  /** the time of that deadline, when it's the hours before it that don't hold the work */
  byTime?: string;
  /** hours short by `byWhen` (the EDF gap), else = total */
  gapByWhen: number;
  /** cuts grouped by top-level work, largest first */
  groups: { id: string; name: string; short: number; items: { id: string; name: string; short: number }[] }[];
  suggestions: Suggestion[];
  /**
   * Not confirmed: the plan is the quick planner's and the solver is still on it ("working"), or the solver ran out of
   * time ("stopped"), so a better plan may fit. What doesn't fit by `byWhen` is sure even then: it is arithmetic.
   */
  unsure?: "working" | "stopped";
}

/** The hours surely too many: all that is short in a plan solved to the end, else what the hours before `byWhen` can't hold. */
export const sureShort = (oc: OvercommitSummary | null | undefined): number => (!oc ? 0 : !oc.unsure ? oc.total : oc.byWhen ? Math.min(oc.total, oc.gapByWhen) : 0);

/** What is said of it everywhere: "2h more than you have, first by Mon Dec 14", or that it isn't known yet. */
export function overText(oc: OvercommitSummary): string {
  const sure = sureShort(oc);
  if (sure <= 0) return oc.unsure === "working" ? "still working out if everything fits" : "ran out of time working out if everything fits";
  return `${oc.unsure ? "at least " : ""}${fmtH(sure)} more than you have${oc.byWhen ? `, first by ${withTime(formatShort(oc.byWhen), oc.byTime)}` : ""}`;
}

/** The quick plan, kept once the solver is done with it: what was being worked out is now sure, or (`stopped`) never was. */
export function settled(s: Schedule, stopped: boolean): Schedule {
  if (!s.overcommit?.unsure) return s;
  const oc = { ...s.overcommit };
  if (stopped) oc.unsure = "stopped";
  else delete oc.unsure;
  return { ...s, overcommit: oc };
}

export type Fix =
  | { kind: "addHours"; dates: ISODate[]; hoursEach: number }
  | { kind: "setRate"; workId: string; hours: number }
  | { kind: "moveDeadline"; workId: string; date: ISODate };

export interface Suggestion {
  text: string;
  /** hours it would roughly recover */
  recovers: number;
  fix: Fix;
}

/** Most extra hours a suggestion puts on one day. */
const DAY_CAP = 10;

/**
 * Each day's hours, the settled ones a plan compiled from today leaves out included: those have what was logged, no
 * longer the hours they once had (as schedule.ts edfCheck counts them).
 */
function dayHours(plan: CompiledPlan): { date: ISODate; hours: number }[] {
  const logged = (d: number, fixed: Map<string, number>) => plan.buckets.reduce((a, b) => a + (fixed.get(fixedKey(b.index, d)) ?? 0), 0);
  return [...(plan.past?.days ?? []).map((d) => ({ date: d.date, hours: logged(d.index, plan.past!.fixed) })), ...plan.days.map((d) => ({ date: d.date, hours: d.frozen ? logged(d.index, plan.fixed) : d.capacity }))];
}

export function overcommitSummary(plan: CompiledPlan, s: Schedule): OvercommitSummary | null {
  // odd minutes count in the sum, not for each task: the few one lacks are made up by what the last quarter of another has over
  const logged = new Map<string, number>();
  for (const a of plan.input.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const over = (b: Schedule["buckets"][number]) => b.allocated - Math.max(b.minDemand, logged.get(b.id) ?? 0);
  const sum = s.buckets.reduce((a, b) => a + b.shortfall - (b.mode === "fixed" && !b.doneOn && over(b) > 0.01 && over(b) < 0.25 - 1e-6 ? over(b) : 0), 0);
  const lacks = s.buckets.filter((b) => b.shortfall >= 0.25);
  const short = lacks.length || sum < 0.25 - 1e-6 ? lacks : s.buckets.filter((b) => b.shortfall > 0.01);
  if (short.length === 0) return null;
  const total = Math.max(0.25, sum);
  const input = plan.input;

  // earliest EDF failure
  const fixedB = plan.buckets.filter((b) => b.mode === "fixed" && b.demand > 0);
  const hours = dayHours(plan);
  let byWhen: ISODate | null = null;
  let gapByWhen = total;
  for (const dl of [...new Set(fixedB.map((b) => b.to))].sort()) {
    const need = fixedB.filter((b) => b.to <= dl).reduce((a, b) => a + b.minDemand, 0);
    const have = hours.filter((d) => d.date <= dl).reduce((a, d) => a + d.hours, 0);
    if (need > have + 0.25) {
      byWhen = dl;
      gapByWhen = need - have;
      break;
    }
  }
  // a deadline with a time can run out sooner: the days before it, and that day's hours before then
  let byTime: string | undefined;
  for (const r of plan.dueRooms ?? []) {
    if (!r.due) continue;
    const [date, time] = [plan.days[r.day].date, toClock(r.minute)];
    if (byWhen && dueKey(byWhen, byTime) <= dueKey(date, time)) continue;
    const need = fixedB.filter((b) => b.to < date || r.due!.includes(b.index)).reduce((a, b) => a + b.minDemand, 0);
    const have = hours.filter((d) => d.date < date).reduce((a, d) => a + d.hours, 0) + r.room;
    if (need > have + 0.25) [byWhen, byTime, gapByWhen] = [date, time, need - have];
  }

  // group by top-level work
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const top = (id: string) => {
    let w = byId.get(id);
    while (w?.parent && byId.get(w.parent)) w = byId.get(w.parent);
    return w ?? { id, name: id };
  };
  const groups = new Map<string, OvercommitSummary["groups"][number]>();
  for (const b of short) {
    const t = top(b.id);
    const g = groups.get(t.id) ?? { id: t.id, name: t.name, short: 0, items: [] };
    g.short += b.shortfall;
    if (t.id !== b.id) g.items.push({ id: b.id, name: b.name, short: b.shortfall });
    groups.set(t.id, g);
  }
  const groupList = [...groups.values()].sort((a, b) => b.short - a.short);
  for (const g of groupList) g.items.sort((a, b) => b.short - a.short);

  const unsure = s.solverStatus === "Instant" ? "working" : s.status !== "ok" || /^Instant \(kept over (?!Optimal)/.test(s.solverStatus) ? "stopped" : null;
  return { ...(unsure && { unsure }), total, byWhen, ...(byTime && { byTime }), gapByWhen, groups: groupList, suggestions: suggest(plan, s, total, byWhen, gapByWhen, byTime) };
}

function suggest(plan: CompiledPlan, s: Schedule, total: number, byWhen: ISODate | null, gap: number, byTime?: string): Suggestion[] {
  const out: Suggestion[] = [];
  const input = plan.input;
  const r = (h: number) => Math.ceil(h * 4 - 1e-6) / 4;

  // 1. add hours before the first deadline that doesn't fit (weekend days first, then the emptiest)
  {
    const until = byWhen ?? input.horizon.end;
    const need = r(byWhen ? gap : total);
    const open = plan.days.filter((d) => !d.frozen && (byTime ? d.date < until : d.date <= until) && d.capacity < DAY_CAP);
    const ranked = [...open].sort((a, b) => Number(b.weekday >= 5) - Number(a.weekday >= 5) || a.capacity - b.capacity || (a.date < b.date ? 1 : -1));
    // spread it: about 3h a day at most, over up to 3 days
    const k = Math.min(3, Math.max(1, Math.ceil(need / 3)), ranked.length);
    const picked = ranked.slice(0, k).sort((a, b) => (a.date < b.date ? -1 : 1));
    const each = k > 0 ? r(need / k) : 0;
    if (k > 0 && picked.every((d) => d.capacity + each <= DAY_CAP + 1e-9)) {
      const days = picked.map((d) => `${WEEKDAY_SHORT[d.weekday]} ${formatShort(d.date)}`);
      const isDeadline = byWhen !== null && plan.buckets.some((b) => b.bucket.deadline !== undefined && b.to === byWhen);
      out.push({
        text: `+${fmt(each)} on ${list(days)} ${isDeadline ? `covers the ${withTime(formatShort(byWhen!), byTime)} deadline` : "covers it"}`,
        recovers: Math.min(total, each * k),
        fix: { kind: "addHours", dates: picked.map((d) => d.date), hoursEach: each },
      });
    }
  }

  // 2. lower a weekly rate (the lowest-priority non-essential one that has time)
  const rates = plan.buckets
    .filter((b) => b.bucket.demand.kind === "rate" && !b.bucket.essential && b.demand > 0)
    .sort((a, b) => a.priority - b.priority || b.demand - a.demand);
  for (const b of rates.slice(0, 1)) {
    const d = b.bucket.demand as Extract<PlanInput["work"][number]["demand"], { kind: "rate" }>;
    const periods = (b.days.length + (b.past?.days ?? 0)) / (d.per === "week" ? 7 : 30.4375);
    if (periods <= 0) continue;
    const to = Math.max(0, Math.floor((d.hours - total / periods) * 4) / 4);
    const saves = (d.hours - to) * periods;
    out.push({
      text: `${b.label} ${fmt(d.hours)} → ${fmt(to)}/${d.per} saves ${fmt(saves)}`,
      recovers: Math.min(total, saves),
      fix: { kind: "setRate", workId: b.bucket.id, hours: to },
    });
  }

  // 3. when the plan as a whole fits but an early deadline doesn't, move one due by then to the plan end
  const fixedB = plan.buckets.filter((b) => b.mode === "fixed" && b.demand > 0);
  const overall = fixedB.reduce((a, b) => a + b.minDemand, 0) - dayHours(plan).reduce((a, d) => a + d.hours, 0);
  // (a rolling end is two years out: four weeks past that day instead)
  const later = input.horizon.rolling && byWhen ? addDays(byWhen, 28) : input.horizon.end;
  if (byWhen && byWhen < later && overall <= 0.25) {
    const m = fixedB
      .filter((b) => !b.bucket.essential && b.to <= byWhen && b.deadline < later)
      .sort((a, b) => a.priority - b.priority || b.demand - a.demand)[0];
    if (m)
      out.push({
        text: `Move ${m.label}'s deadline to ${formatShort(later)} frees up to ${fmt(Math.min(m.minDemand, gap))} before ${formatShort(byWhen)}`,
        recovers: Math.min(total, m.minDemand, gap),
        fix: { kind: "moveDeadline", workId: m.bucket.id, date: later },
      });
  }
  return out.slice(0, 3);
}

/** Apply a suggestion to a draft plan (one new version). */
export function applyFix(d: PlanInput, fix: Fix): void {
  if (fix.kind === "addHours") {
    for (const date of fix.dates) {
      const newId = () => `fix-${date}-${Math.random().toString(36).slice(2, 7)}`;
      const typed = kindOn(d, date).hours;
      // hours typed for a List day stand for themselves: those grow
      if (typed !== undefined && isListDay(d, date)) setTypedHours(d, [date], typed + fix.hoursEach, newId);
      else d.capacity.exceptions.push({ id: newId(), from: date, to: date, op: "add", value: fix.hoursEach, label: "added to fit the plan" });
    }
  } else if (fix.kind === "setRate") {
    const w = d.work.find((x) => x.id === fix.workId);
    if (w?.demand.kind === "rate") w.demand.hours = fix.hours;
  } else {
    const w = d.work.find((x) => x.id === fix.workId);
    if (w) setDay(w, "deadline", fix.date);
  }
}

function fmt(h: number): string {
  const q = Math.round(h * 4) / 4;
  const whole = Math.floor(q);
  const min = Math.round((q - whole) * 60);
  if (whole === 0) return `${min}m`;
  return min ? `${whole}h${String(min).padStart(2, "0")}` : `${whole}h`;
}
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
