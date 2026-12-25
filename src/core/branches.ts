import { acceptEntry, changesSinceAccepted, type PlanChange } from "./accept";
import { weekStart, type ISODate } from "./dates";
import { ancestry, branchInfo, viewBranchId, type VersionTree } from "./history";
import type { LogEntry } from "./log";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { hasChildren } from "./work";

/**
 * Branches as the user sees them (TODO "branching, first iteration"). The
 * log is shared by every branch (it's what happened), except accepted plans:
 * each branch has its own. A branch that hasn't accepted anything yet starts
 * from the plan its source branch had accepted when it was made.
 */

type Accept = Extract<LogEntry, { kind: "accept" }>;
/** accepts made before branches had their own belong to main */
const tagOf = (e: Accept) => e.branch ?? "main";

/** The log as the checked-out branch sees it: other branches' accepted plans left out. */
export function branchLog(t: VersionTree, log: LogEntry[]): LogEntry[] {
  if (!log.some((e) => e.kind === "accept")) return log;
  const removed = new Set(log.flatMap((e) => (e.kind === "remove" ? [e.target] : [])));
  const accepts = log.filter((e): e is Accept => e.kind === "accept" && !removed.has(e.id));
  const byId = new Map(Object.keys(t.branches).map((n) => [branchInfo(t, n).id, branchInfo(t, n)]));
  const keep = new Set<string>();
  // its own accepts, else its source's from before it was made (and so on up)
  let id: string | undefined = viewBranchId(t);
  let before = Infinity;
  for (let depth = 0; id && depth < 32; depth++) {
    const own = accepts.filter((e) => tagOf(e) === id && e.at <= before);
    if (own.length) {
      for (const e of own) keep.add(e.id);
      break;
    }
    const info = byId.get(id);
    if (!info?.from) break;
    before = Math.min(before, info.createdAt);
    id = info.from;
  }
  return log.filter((e) => e.kind !== "accept" || keep.has(e.id));
}

export interface LineStats {
  /** when its tip was made */
  editedAt: number;
  /** versions on it since it split from the current one's line */
  ahead: number;
  /** versions on the current one since then */
  behind: number;
}

/** Where a branch stands against the current version (HEAD). */
export function lineStats(t: VersionTree, name: string): LineStats {
  const tip = t.branches[name];
  const mine = ancestry(t, tip);
  const theirs = ancestry(t, t.head);
  let common = 0;
  while (common < mine.length && common < theirs.length && mine[common].id === theirs[common].id) common++;
  return { editedAt: t.nodes[tip].createdAt, ahead: mine.length - common, behind: theirs.length - common };
}

export interface PlanDiff {
  added: string[];
  removed: string[];
  changed: string[];
  /** events added, removed or changed (one-off changes included) */
  events: number;
  /** hours of set-length tasks, `b` minus `a` */
  hours: number;
  /** anything else (capacity, horizon, places, rules…) */
  other: boolean;
}

const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

function taskHours(p: PlanInput): number {
  return p.work.reduce((s, w) => s + (w.demand.kind === "fixed" && !hasChildren(p.work, w.id) ? w.demand.hours : 0), 0);
}

/** What `b` has that `a` doesn't: tasks by name, a count of event changes, hours. */
export function comparePlans(a: PlanInput, b: PlanInput): PlanDiff {
  const aw = new Map(a.work.map((w) => [w.id, w]));
  const bw = new Map(b.work.map((w) => [w.id, w]));
  const added = b.work.filter((w) => !aw.has(w.id)).map((w) => w.name);
  const removed = a.work.filter((w) => !bw.has(w.id)).map((w) => w.name);
  const changed = b.work.filter((w) => aw.has(w.id) && !same(aw.get(w.id), w)).map((w) => w.name);
  const keyed = <T extends { id: string }>(xs: T[], ys: T[]) => {
    const m = new Map(xs.map((x) => [x.id, x]));
    const n = new Map(ys.map((y) => [y.id, y]));
    return ys.filter((y) => !m.has(y.id) || !same(m.get(y.id), y)).length + xs.filter((x) => !n.has(x.id)).length;
  };
  const events = keyed(a.events, b.events) + keyed(a.eventChanges, b.eventChanges);
  // a rolling end's stored date means nothing (horizon.ts): two rolling ends are the same
  const rest = (p: PlanInput) => ({ ...p, name: "", work: [], events: [], eventChanges: [], horizon: p.horizon.rolling ? { ...p.horizon, end: "" } : p.horizon });
  return { added, removed, changed, events, hours: Math.round((taskHours(b) - taskHours(a)) * 100) / 100, other: !same(rest(a), rest(b)) };
}

/** "2 tasks added, 1 changed, 3 events, +4h", or "the same plan". */
export function describeDiff(d: PlanDiff): string {
  const bits: string[] = [];
  const n = (k: number, what: string) => k && bits.push(`${k} ${what}`);
  n(d.added.length, `task${d.added.length === 1 ? "" : "s"} added`);
  n(d.removed.length, "removed");
  n(d.changed.length, "changed");
  n(d.events, `event change${d.events === 1 ? "" : "s"}`);
  if (Math.abs(d.hours) >= 0.25) bits.push(`${d.hours > 0 ? "+" : "−"}${fmtHours(Math.abs(d.hours))} of tasks`);
  if (d.other) bits.push("other settings");
  return bits.length ? bits.join(", ") : "the same plan";
}

function fmtHours(h: number) {
  const m = Math.round(h * 60);
  return m % 60 ? `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h` : ""}${m % 60}m` : `${m / 60}h`;
}

// ───────────── v2: comparing two branches' plans ─────────────

export interface PlanComparison {
  /** planned hours per week (from `from` on), mine and theirs */
  weeks: { week: ISODate; mine: number; theirs: number }[];
  /** per task, planned hours from `from` on and how short it is */
  tasks: { id: string; label: string; mine: number | null; theirs: number | null; mineShort: number; theirsShort: number }[];
  /** what's on other days there: hours less / more per day, per task */
  moved: PlanChange[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Two solved plans side by side, from `from` on (today: the past is what happened). */
export function comparePlansSolved(mine: Schedule, theirs: Schedule, from: ISODate): PlanComparison {
  const weekly = (s: Schedule) => {
    const m = new Map<ISODate, number>();
    s.days.forEach((d, di) => {
      if (d.date < from) return;
      const h = s.alloc.reduce((sum, row) => sum + row[di], 0);
      m.set(weekStart(d.date), (m.get(weekStart(d.date)) ?? 0) + h);
    });
    return m;
  };
  const wm = weekly(mine);
  const wt = weekly(theirs);
  const weeks = [...new Set([...wm.keys(), ...wt.keys()])].sort().map((week) => ({ week, mine: r2(wm.get(week) ?? 0), theirs: r2(wt.get(week) ?? 0) }));

  const perTask = (s: Schedule) => {
    const m = new Map<string, { label: string; hours: number; short: number }>();
    s.buckets.forEach((b, bi) => {
      const hours = s.days.reduce((sum, d, di) => sum + (d.date >= from ? s.alloc[bi][di] : 0), 0);
      m.set(b.id, { label: b.label, hours: r2(hours), short: r2(b.shortfall) });
    });
    return m;
  };
  const tm = perTask(mine);
  const tt = perTask(theirs);
  const tasks = [...new Set([...tm.keys(), ...tt.keys()])]
    .map((id) => {
      const a = tm.get(id);
      const b = tt.get(id);
      return { id, label: (a ?? b)!.label, mine: a?.hours ?? null, theirs: b?.hours ?? null, mineShort: a?.short ?? 0, theirsShort: b?.short ?? 0 };
    })
    .filter((x) => x.mine !== x.theirs || x.mineShort !== x.theirsShort)
    .sort((x, y) => Math.abs((y.theirs ?? 0) - (y.mine ?? 0)) - Math.abs((x.theirs ?? 0) - (x.mine ?? 0)) || x.label.localeCompare(y.label));

  // mine as if it were the accepted plan: what theirs changes from it
  const moved = changesSinceAccepted(theirs, acceptEntry(mine, from) as Extract<LogEntry, { kind: "accept" }>, from).filter((c) => tm.has(c.workId) && tt.has(c.workId));
  return { weeks, tasks, moved };
}

export interface TaskDiff {
  id: string;
  name: string;
  /** "added" there, or which of its settings differ */
  kind: "added" | "changed";
  fields: string[];
}

const FIELD_NAMES: Record<string, string> = { demand: "length", setTime: "set time", after: "waits for", deadlineMarker: "deadline", deadlineTime: "deadline time", deadlinePeriod: "deadline", startPeriod: "start", pickDay: "pick day", minSession: "min session", maxPerDay: "max per day", today: "Big 3", inOrder: "in order", overlap: "overlap", finishEarly: "finish early" };

/** Tasks the other plan has that mine doesn't, or has with other settings (fixed blocks included). */
export function taskDiffs(mine: PlanInput, theirs: PlanInput): TaskDiff[] {
  const byId = new Map(mine.work.map((w) => [w.id, w]));
  const locks = (p: PlanInput, id: string) => p.locks.filter((l) => l.workId === id);
  const out: TaskDiff[] = [];
  for (const w of theirs.work) {
    const a = byId.get(w.id);
    if (!a) {
      out.push({ id: w.id, name: w.name, kind: "added", fields: [] });
      continue;
    }
    const keys = [...new Set([...Object.keys(a), ...Object.keys(w)])].filter((k) => !same((a as Record<string, unknown>)[k], (w as Record<string, unknown>)[k]));
    if (!same(locks(mine, w.id), locks(theirs, w.id))) keys.push("fixed blocks");
    if (keys.length) out.push({ id: w.id, name: w.name, kind: "changed", fields: keys.map((k) => FIELD_NAMES[k] ?? k) });
  }
  return out;
}

/**
 * Takes one task as it is in the other plan: its settings and fixed blocks
 * replace mine (or it's added). A parent or a task it waits for that this
 * plan lacks is left out.
 */
export function takeTask(d: PlanInput, theirs: PlanInput, id: string): void {
  const w = theirs.work.find((x) => x.id === id);
  if (!w) return;
  const ids = new Set(d.work.map((x) => x.id));
  const copy = structuredClone(w);
  if (copy.parent && !ids.has(copy.parent)) delete copy.parent;
  if (copy.after) {
    copy.after = copy.after.filter((a) => ids.has(a) || a === id);
    if (!copy.after.length) delete copy.after;
  }
  const at = d.work.findIndex((x) => x.id === id);
  if (at >= 0) d.work[at] = copy;
  else d.work.push(copy);
  d.locks = [...d.locks.filter((l) => l.workId !== id), ...structuredClone(theirs.locks.filter((l) => l.workId === id))];
}

// ───────────── v2: the history of the current line ─────────────

export interface LineVersion {
  id: string;
  createdAt: number;
  /** what this version changed from the one before */
  change: string;
  /** branches whose tip is here */
  tips: string[];
  /** other lines that start here (versions made after an undo) */
  forks: number;
}

/** The versions on the line to HEAD, newest first (`limit` of them). */
export function lineHistory(t: VersionTree, limit = 60): LineVersion[] {
  const line = ancestry(t, t.head);
  const kids = new Map<string, number>();
  for (const n of Object.values(t.nodes)) if (n.parentId) kids.set(n.parentId, (kids.get(n.parentId) ?? 0) + 1);
  const tipsAt = new Map<string, string[]>();
  for (const [name, id] of Object.entries(t.branches)) tipsAt.set(id, [...(tipsAt.get(id) ?? []), name]);
  const out: LineVersion[] = [];
  for (let i = line.length - 1; i >= 0 && out.length < limit; i--) {
    const n = line[i];
    const prev = line[i - 1];
    out.push({
      id: n.id,
      createdAt: n.createdAt,
      change: prev ? describeDiff(comparePlans(prev.inputs, n.inputs)) : (n.label ?? "the start"),
      tips: tipsAt.get(n.id) ?? [],
      forks: (kids.get(n.id) ?? 0) - (i < line.length - 1 ? 1 : 0),
    });
  }
  return out;
}

/**
 * Lines no branch points at: versions made after an undo, reachable today
 * only by redo. Their tips, newest first, with where they left the line.
 */
export function unnamedLines(t: VersionTree): { tip: string; editedAt: number; versions: number }[] {
  const hasKids = new Set(Object.values(t.nodes).flatMap((n) => (n.parentId ? [n.parentId] : [])));
  const named = new Set(Object.values(t.branches));
  // versions on some branch's line (or HEAD's)
  const onBranch = new Set<string>();
  for (const id of [...named, t.head]) for (const n of ancestry(t, id)) onBranch.add(n.id);
  return Object.values(t.nodes)
    .filter((n) => !hasKids.has(n.id) && !onBranch.has(n.id))
    .map((n) => {
      let versions = 0;
      for (let c: typeof n | undefined = n; c && !onBranch.has(c.id); c = c.parentId ? t.nodes[c.parentId] : undefined) versions++;
      return { tip: n.id, editedAt: n.createdAt, versions };
    })
    .sort((a, b) => b.editedAt - a.editedAt);
}
