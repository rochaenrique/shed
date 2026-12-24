import { formatShort } from "@/core/dates";
import { buildGraph, type GraphEdge, type GraphNode } from "@/core/graph";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { ancestors, badDependency, hasChildren } from "@/core/work";
import { matchesFind } from "./find";

/** The graph of work (core/graph.ts): what it draws, what its search finds, and the links made and removed on it. */

/** Its boxes and arrows, with `collapsed` groups as one node; without `showDone`, what's finished is left out. */
export const graphOf = (work: Work[], sched: Schedule | null, collapsed: Set<string>, showDone: boolean) => buildGraph(work, sched?.buckets, sched?.days.map((d) => d.date) ?? [], collapsed, !showDone);
export const linkCount = (work: Work[]) => work.reduce((s, w) => s + (w.after?.length ?? 0), 0);

/** Spare time: it has no end for another to wait for. */
const isElastic = (work: Work[], id: string) => {
  const w = work.find((x) => x.id === id);
  return !!w && !hasChildren(work, id) && (w.demand.kind === "share" || w.demand.kind === "fill");
};

/** Ids `id` could be linked with: as the prerequisite (dragging from its right handle) or as the waiting item (from its left). */
export function validEnds(work: Work[], id: string, as: "source" | "target"): Set<string> {
  const out = new Set<string>();
  for (const w of work) {
    const [pre, post] = as === "source" ? [id, w.id] : [w.id, id];
    if (pre === post || isElastic(work, pre)) continue;
    if (work.find((x) => x.id === post)?.after?.includes(pre)) continue;
    if (!badDependency(work, post, pre)) out.add(w.id);
  }
  return out;
}
/** Whether `id` may wait for `pre`. */
export const mayWait = (work: Work[], id: string, pre: string) => !badDependency(work, id, pre) && !isElastic(work, pre);

/** Makes a task wait for another. */
export function linkTo(d: PlanInput, id: string, pre: string) {
  const w = d.work.find((x) => x.id === id);
  if (w && !w.after?.includes(pre)) w.after = [...(w.after ?? []), pre];
}
/** Takes out the links an arrow stands for. */
export function unlink(d: PlanInput, links: GraphEdge["links"]) {
  for (const { from, to } of links) {
    const w = d.work.find((x) => x.id === to);
    if (!w?.after) continue;
    w.after = w.after.filter((x) => x !== from);
    if (w.after.length === 0) delete w.after;
  }
}

/**
 * What a search finds: a task by its own name and its groups' ("calculus exam", as in Tasks); `kept` has the groups
 * around a match too, so they don't fade.
 */
export function findInWork(work: Work[], query: string): { found: Set<string>; kept: Set<string> } | null {
  if (!query) return null;
  const byId = new Map(work.map((w) => [w.id, w]));
  const found = new Set<string>();
  const kept = new Set<string>();
  for (const w of work) {
    const up = ancestors(work, w.id, byId);
    if (!matchesFind(query, w.name, ...up.map((a) => a.name))) continue;
    found.add(w.id);
    for (const x of [w, ...up]) kept.add(x.id);
  }
  return { found, kept };
}

/** What the last plan says of a node, in a few words. */
export const statusText = (n: GraphNode) => {
  switch (n.status) {
    case "unsolved":
      return "solving…";
    case "short":
      return `${fmtH(n.short)} short`;
    case "spare":
      return `spare time · gets ${fmtH(n.planned)}`;
    case "empty":
      return "no time";
    case "unscheduled":
      return "not scheduled";
    case "scheduled":
      return n.start ? `${formatShort(n.start)} → ${n.done ? formatShort(n.done) : "…"}` : "";
  }
};
