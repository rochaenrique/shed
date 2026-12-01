import { addDays, type ISODate } from "./dates";
import { viewLog, type LogEntry } from "./log";
import { checklistOn, deadlineOf } from "./markers";
import type { Schedule } from "./schedule";
import type { Marker, PlanInput, Work } from "./schema";
import { hasChildren } from "./work";

/**
 * Weekly review and lists (TODO R4.2, R4.3): estimated vs actual per area,
 * what's overdue, the inbox to triage, the backlog, what got done, checklist
 * streaks and the coming week's markers. Pure reads of plan, schedule and log.
 */
export interface AreaRow {
  /** top-level work id (the area) */
  id: string;
  name: string;
  color: string;
  /** hours the accepted plan (or, without one, the current plan) had for the week */
  planned: number;
  /** hours checked in */
  actual: number;
}

export interface WeeklyReview {
  week: ISODate;
  areas: AreaRow[];
  overdue: Work[];
  inbox: Work[];
  backlog: Work[];
  doneThisWeek: { work: Work; date: ISODate }[];
  streaks: { id: string; title: string; ticked: number; due: number; streak: number }[];
  nextMarkers: Marker[];
}

export function weeklyReview(input: PlanInput, sched: Schedule | null, log: LogEntry[], week: ISODate, today: ISODate): WeeklyReview {
  const v = viewLog(log);
  const end = addDays(week, 6);
  const inWeek = (d: ISODate) => d >= week && d <= end;
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const area = (id: string): Work | undefined => {
    let w = byId.get(id);
    while (w?.parent && byId.get(w.parent)) w = byId.get(w.parent);
    return w;
  };

  // planned: the accepted plan's hours this week where it has them, else the current schedule
  const planned = new Map<string, number>();
  const acceptedDays = new Set(v.accepted?.alloc.map((a) => a.date) ?? []);
  for (const a of v.accepted?.alloc ?? []) if (inWeek(a.date)) planned.set(a.workId, (planned.get(a.workId) ?? 0) + a.hours);
  sched?.days.forEach((d, di) => {
    if (!inWeek(d.date) || acceptedDays.has(d.date)) return;
    sched.buckets.forEach((b, bi) => {
      if (sched.alloc[bi][di] > 0) planned.set(b.id, (planned.get(b.id) ?? 0) + sched.alloc[bi][di]);
    });
  });
  const rows = new Map<string, AreaRow>();
  const add = (workId: string, key: "planned" | "actual", h: number) => {
    const a = area(workId);
    if (!a || h <= 0) return;
    const r = rows.get(a.id) ?? { id: a.id, name: a.name, color: a.color, planned: 0, actual: 0 };
    r[key] += h;
    rows.set(a.id, r);
  };
  for (const [id, h] of planned) add(id, "planned", h);
  for (const a of v.actuals) if (inWeek(a.date)) add(a.workId, "actual", a.hours);

  const overdue = overdueWork(input, log, today);

  const streaks = input.checklist.map((c) => {
    let ticked = 0;
    let due = 0;
    for (let d = week; d <= end && d <= today; d = addDays(d, 1)) {
      if (!checklistOn([c], d).length) continue;
      due++;
      if (v.ticks.has(`check:${c.id}@${d}`)) ticked++;
    }
    // consecutive ticked days ending today (or yesterday, if today isn't ticked yet)
    let streak = 0;
    let d = v.ticks.has(`check:${c.id}@${today}`) ? today : addDays(today, -1);
    for (let guard = 0; guard < 366; guard++, d = addDays(d, -1)) {
      if (!checklistOn([c], d).length) continue;
      if (!v.ticks.has(`check:${c.id}@${d}`)) break;
      streak++;
    }
    return { id: c.id, title: c.title, ticked, due, streak };
  });

  return {
    week,
    areas: [...rows.values()].sort((a, b) => b.planned + b.actual - (a.planned + a.actual)),
    overdue,
    inbox: input.work.filter((w) => w.status === "inbox"),
    backlog: input.work.filter((w) => w.status === "backlog"),
    doneThisWeek: [...v.done].filter(([, d]) => inWeek(d)).flatMap(([id, date]) => (byId.get(id) ? [{ work: byId.get(id)!, date }] : [])),
    streaks,
    nextMarkers: input.markers.filter((m) => m.date > end && m.date <= addDays(end, 7)).sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
}

/** Work whose deadline has passed, still planned (status next) and not marked done. */
export function overdueWork(input: PlanInput, log: LogEntry[], today: ISODate): Work[] {
  const v = viewLog(log);
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const chain = (w: Work) => {
    const out: Work[] = [];
    for (let x: Work | undefined = w; x; x = x.parent ? byId.get(x.parent) : undefined) out.push(x);
    return out;
  };
  const leaves = input.work.filter((w) => !hasChildren(input.work, w.id) || w.demand.kind !== "fixed" || w.demand.hours > 0);
  return leaves.filter((w) => {
    const dl = deadlineOf(input, w) ?? ancestorDeadline(input, w);
    const status = chain(w).find((x) => x.status)?.status ?? "next";
    return dl !== undefined && dl < today && status === "next" && !chain(w).some((x) => v.done.has(x.id));
  });
}

function ancestorDeadline(input: PlanInput, w: Work): ISODate | undefined {
  let best: ISODate | undefined;
  for (let p = w.parent ? input.work.find((x) => x.id === w.parent) : undefined; p; p = p.parent ? input.work.find((x) => x.id === p!.parent) : undefined) {
    const d = deadlineOf(input, p);
    if (d && (!best || d < best)) best = d;
  }
  return best;
}
