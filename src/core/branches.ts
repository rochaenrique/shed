import { ancestry, branchInfo, viewBranchId, type VersionTree } from "./history";
import type { LogEntry } from "./log";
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
  const rest = (p: PlanInput) => ({ ...p, name: "", work: [], events: [], eventChanges: [] });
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
