import { changeDates, type PlanChange } from "@/core/accept";
import { branchLog, comparePlans, comparePlansSolved, describeDiff, lineHistory, lineStats, takeTask, taskDiffs, unnamedLines, type LineStats, type PlanComparison, type PlanDiff } from "@/core/branches";
import { coarseFor } from "@/core/coarse";
import type { ISODate } from "@/core/dates";
import { OTHER_BRANCH } from "@/core/handoff";
import * as H from "@/core/history";
import type { LogEntry } from "@/core/log";
import { planNow, type ReplanRequest } from "@/core/replan";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { adoptWaiting, isAncestor, isWaiting } from "@/core/sync";

/**
 * Branches as the app shows them: every branch against yours, two of them side by side, the versions behind yours, and
 * what another device left waiting. The edits here are of the version tree, not of the plan: `act` makes them.
 */

type Tree = H.VersionTree;

/** "just now", "5 min ago", "3 h ago", "Dec 2" (or, with `clock`, "Dec 2, 14:05"). */
export function agoText(ms: number, clock = false): string {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(clock && { hour: "2-digit", minute: "2-digit" }) });
}

export const isMain = (name: string | null) => name === H.MAIN;
/** The names, main first, then the rest as they were made. */
export const branchNames = (branches: Tree["branches"]) => Object.keys(branches).sort((a, b) => (isMain(a) ? -1 : isMain(b) ? 1 : 0));

export interface BranchRow {
  name: string;
  stats: LineStats;
  /** what is different there; null for the branch you're on */
  diff: PlanDiff | null;
}
/** Each branch against the plan as it is (`head`). */
export const branchRows = (tree: Tree, names: string[], head: PlanInput): BranchRow[] =>
  names.map((name) => ({ name, stats: lineStats(tree, name), diff: name === tree.currentBranch ? null : comparePlans(head, tree.nodes[tree.branches[name]].inputs) }));
/** How far the version shown is from main's; null without a main. */
export const mainStats = (tree: Tree) => (tree.branches[H.MAIN] ? lineStats(tree, H.MAIN) : null);
export const diffText = (d: PlanDiff) => describeDiff(d);
/** What `b` has different from `a`, in a few words. */
export const plansDiffer = (a: PlanInput, b: PlanInput) => describeDiff(comparePlans(a, b));
/** Whether an import made it, when both devices had changed the plan. */
export const madeByImport = (name: string) => name.startsWith(OTHER_BRANCH);

// ---- edits ----

/** Go to a branch. */
export const switchTo = (t: Tree, name: string) => H.checkout(t, name);
/** A new branch where you are; you're on it. */
export const branchHere = (t: Tree, name: string) => H.createBranch(t, name);
/** A new branch where `from` is: from the one you're on, you switch to it; from another, you stay where you are. */
export const branchFrom = (t: Tree, name: string, from: string) => (from === t.currentBranch ? H.createBranch(t, name) : H.createBranch(t, name, t.branches[from], Date.now(), { from, checkout: false }));
/** A new branch at one version, made from the branch `from`; with `go`, you switch to it. */
export function branchAt(t: Tree, name: string, at: string, from: string | undefined, go: boolean) {
  const made = H.createBranch(t, name, at, Date.now(), { from, checkout: false });
  return go ? H.checkout(made, name) : made;
}
/** The name offered for a copy of a branch. */
export const copyName = (t: Tree, name: string) => H.freeName(t, `${name} copy`);
export const renameBranch = (t: Tree, from: string, to: string) => H.renameBranch(t, from, to);
/** It and main swap names. */
export const makeMain = (t: Tree, name: string) => H.makeMain(t, name);
/** Main moves to what is shown. */
export const moveMainHere = (t: Tree) => H.moveBranch(t, H.MAIN);

export interface DeletedBranch {
  name: string;
  at: string;
  info: H.BranchInfo;
}
/** What bringing a branch back takes: read it before `deleteBranch`. */
export const asDeleted = (t: Tree, name: string): DeletedBranch => ({ name, at: t.branches[name], info: H.branchInfo(t, name) });
/** The name goes; its versions stay in the history. */
export const deleteBranch = (t: Tree, name: string) => H.deleteBranch(t, name);
export const bringBack = (t: Tree, d: DeletedBranch) => H.restoreBranch(t, d.name, d.at, d.info);

// ---- side by side ----

/** The log as another branch sees it: with its accepted plan (the shared log otherwise). */
export const logOf = (t: Tree, name: string, log: LogEntry[]) => branchLog(H.checkout(t, name), log);
/** What the engine is asked to plan another branch as of `at`, on `today`. */
export function comparisonRequest(inputs: PlanInput, log: LogEntry[], today: ISODate, at: Date): ReplanRequest {
  const coarse = coarseFor(inputs, today);
  return { inputs, log, now: planNow(today, at.getHours() * 60 + at.getMinutes()), ...(coarse && { coarse }) };
}
/** Two planned branches from today on: hours per week and per task, and what's on other days. */
export const sideBySide = (mine: Schedule, theirs: Schedule, today: ISODate) => comparePlansSolved(mine, theirs, today);
/** The longest bar of the weeks. */
export const mostInAWeek = (cmp: PlanComparison) => Math.max(1, ...cmp.weeks.flatMap((w) => [w.mine, w.theirs]));
/** "+2h" there, "−30m", or null when it's as good as the same. */
export const weekDiffers = (w: { mine: number; theirs: number }) => (Math.abs(w.theirs - w.mine) < 0.25 ? null : `${w.theirs > w.mine ? "+" : "−"}${fmtH(Math.abs(w.theirs - w.mine))}`);
/** What a task that moved is called, as in your plan. */
export const movedName = (sched: Schedule | null, c: PlanChange) => sched?.buckets.find((b) => b.id === c.workId)?.label ?? c.name;
/** "−2h Dec 8, +2h Dec 10": the days it has less and more. */
export const movedDays = (c: PlanChange) => [...c.less.map((x) => `−${fmtH(x.hours)} ${changeDates(x)}`), ...c.more.map((x) => `+${fmtH(x.hours)} ${changeDates(x)}`)].join(", ");
/** The tasks set up differently there. */
export const tasksThere = (mine: PlanInput, theirs: PlanInput) => taskDiffs(mine, theirs);
/** One task as it is there, into yours. */
export const takeTheirs = (d: PlanInput, theirs: PlanInput, id: string) => takeTask(d, theirs, id);

// ---- history ----

/** The versions behind the one shown, newest first, at most `limit`. */
export const versionsBehind = (t: Tree, limit: number) => lineHistory(t, limit);
export const versionCount = (t: Tree) => H.ancestry(t, t.head).length;
/** Lines no branch points at. */
export const linesWithoutBranch = (t: Tree) => unnamedLines(t);

// ---- what another device left waiting ----

export interface Waiting {
  /** the branch it waits on ("main · Phone"), the one it is of, and the device's name */
  name: string;
  of: string;
  device: string;
  /** it only went further than yours, so it can be taken as it is */
  ahead: boolean;
}
export const waitingBranches = (tree: Tree): Waiting[] =>
  Object.entries(tree.branches).flatMap(([name, tip]) => {
    const m = / · ([^·]+)$/.exec(name);
    if (!m || !isWaiting(tree.branchInfo?.[name])) return [];
    const of = name.slice(0, m.index);
    const mine = tree.branches[of];
    if (!mine) return [];
    return [{ name, of, device: m[1], ahead: isAncestor(tree.nodes, mine, tip) }];
  });
/** Your branch moves to what waits, which is then gone. */
export const takeWaiting = (t: Tree, name: string) => adoptWaiting(t, name) ?? t;
