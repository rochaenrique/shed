import type { ISODate } from "./dates";
import { movedParts } from "./part-wait";
import type { Work } from "./schema";
import { formatHours, workRef } from "./text-format";
import { ancestors, flattenDeps, hasChildren, hasOwnTime, orderTree, scheduledIn } from "./work";

/**
 * The graph view's model (DESIGN §3.7): which boxes and arrows to draw, and
 * what the last solve says about each. Pure, so it can be tested without a
 * browser; layout and rendering live in lib/graph-layout.ts and graph-view.tsx.
 */

/** What the graph needs from one scheduled item of the last solve (a subset of ScheduleBucket). */
export interface LeafResult {
  id: string;
  mode: "fixed" | "share" | "fill";
  demand: number;
  allocated: number;
  shortfall: number;
  startDay: number | null;
  doneDay: number | null;
  waitedOn: string | null;
  /** marked done in the log (a subset of ScheduleBucket has it) */
  doneOn?: string | null;
}

export type NodeStatus = "scheduled" | "short" | "spare" | "unscheduled" | "empty" | "unsolved";

export interface GraphNode {
  id: string;
  name: string;
  color: string;
  /** a box around visible parts, or a single node (an item, or a collapsed group) */
  kind: "group" | "item";
  /** the visible group this node sits in */
  parent?: string;
  /** parts inside (for groups and collapsed groups) */
  parts: number;
  collapsed: boolean;
  /** a parent with time of its own on top of its parts */
  ownTime: boolean;
  /** a parent whose parts run in order */
  inOrder: boolean;
  needed: number;
  planned: number;
  short: number;
  start: ISODate | null;
  done: ISODate | null;
  status: NodeStatus;
  critical: boolean;
  /** every item inside is marked done */
  finished: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  /** an authored "after" link, or the implied chain of an in-order parent */
  kind: "after" | "order";
  /** the authored links this arrow stands for: `to` waits for `from` (several when groups are collapsed) */
  links: { from: string; to: string }[];
  critical: boolean;
  /** the engine ignores it (link to its own parent/part, or part of a loop) */
  ignored: boolean;
  /** when it waits for only part of the other: how much ("50%", "2h"), and in words for each of its links */
  part?: { label: string; title: string };
}

/**
 * `hideDone` leaves out what is finished (every item inside marked done: a group goes only when all its parts are
 * done), with the arrows to and from it: the same "show done" setting as the Plan tab (core/show-done.ts).
 */
export function buildGraph(work: Work[], results: LeafResult[] | undefined, dates: ISODate[], collapsed: Set<string>, hideDone = false): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const ordered = orderTree(work);
  const byResult = new Map((results ?? []).map((r) => [r.id, r]));

  // the node an item is drawn as: itself, or its outermost collapsed ancestor
  const visibleAs = (id: string): string => {
    const up = ancestors(work, id).reverse(); // top first
    return up.find((a) => collapsed.has(a.id))?.id ?? id;
  };
  const isVisible = (w: Work) => visibleAs(w.id) === w.id;

  // critical chain: from the short item (or, failing that, the one finishing last) that waited on something, back along "waited on"
  const chain = new Set<string>();
  const pairs = new Set<string>(); // `${pred}>${succ}` of scheduled ids
  if (results) {
    const waiting = results.filter((r) => r.waitedOn !== null);
    const end =
      [...waiting].filter((r) => r.shortfall >= 0.25).sort((a, b) => b.shortfall - a.shortfall)[0] ??
      [...waiting].sort((a, b) => (b.doneDay ?? -1) - (a.doneDay ?? -1))[0];
    for (let at: LeafResult | undefined = end; at && !chain.has(at.id); at = at.waitedOn ? byResult.get(at.waitedOn) : undefined) {
      chain.add(at.id);
      if (at.waitedOn) pairs.add(`${at.waitedOn}>${at.id}`);
    }
  }

  const nodes: GraphNode[] = [];
  const gone = new Set<string>();
  for (const w of ordered) {
    if (!isVisible(w)) continue;
    const group = hasChildren(work, w.id);
    const inside = scheduledIn(work, w.id);
    const rs = inside.map((id) => byResult.get(id)).filter((r): r is LeafResult => r !== undefined);
    const fixed = rs.filter((r) => r.mode === "fixed");
    const sum = (f: (r: LeafResult) => number, list = rs) => list.reduce((s, r) => s + f(r), 0);
    const needed = sum((r) => r.demand, fixed);
    const planned = sum((r) => r.allocated);
    const short = sum((r) => r.shortfall, fixed);
    const starts = rs.flatMap((r) => (r.startDay !== null ? [r.startDay] : []));
    const allDone = fixed.length > 0 && fixed.every((r) => r.doneDay !== null);
    const status: NodeStatus = !results
      ? "unsolved"
      : short >= 0.25
        ? "short"
        : rs.length > 0 && fixed.length === 0
          ? "spare"
          : needed === 0 && planned === 0
            ? "empty"
            : starts.length === 0
              ? "unscheduled"
              : "scheduled";
    const finished = rs.length > 0 && rs.every((r) => !!r.doneOn);
    // inside a group that is left out, so it goes too (it can't stand without its box)
    if (hideDone && (finished || (w.parent !== undefined && gone.has(w.parent)))) {
      gone.add(w.id);
      continue;
    }
    nodes.push({
      id: w.id,
      name: w.name,
      color: w.color,
      kind: group && !collapsed.has(w.id) ? "group" : "item",
      parent: w.parent,
      parts: work.filter((x) => x.parent === w.id).length,
      collapsed: group && collapsed.has(w.id),
      ownTime: group && hasOwnTime(w),
      inOrder: group && !!w.inOrder,
      needed,
      planned,
      short,
      start: starts.length ? dates[Math.min(...starts)] ?? null : null,
      done: allDone ? dates[Math.max(...fixed.map((r) => r.doneDay!))] ?? null : null,
      status,
      critical: inside.some((id) => chain.has(id)),
      finished,
    });
  }

  // arrows: authored links, then the implied chains of in-order parents
  const { dropped } = flattenDeps(work);
  // dropped links are recorded as "a waits for b"
  const ignoredLink = (from: string, to: string) => dropped.some((d) => d.a === to && d.b === from);
  const isCritical = (from: string, to: string) => {
    const [ps, ss] = [scheduledIn(work, from), scheduledIn(work, to)];
    return ps.some((p) => ss.some((s) => pairs.has(`${p}>${s}`)));
  };
  const edges = new Map<string, GraphEdge>();
  const add = (kind: GraphEdge["kind"], from: string, to: string) => {
    const [source, target] = [visibleAs(from), visibleAs(to)];
    if (source === target) return;
    const id = `${kind}:${source}>${target}`;
    const e = edges.get(id) ?? { id, source, target, kind, links: [], critical: false, ignored: true };
    e.links.push({ from, to });
    e.critical ||= isCritical(from, to);
    // a merged arrow is only "ignored" if every link behind it is
    e.ignored &&= kind === "after" && ignoredLink(from, to);
    edges.set(id, e);
  };
  for (const w of ordered) for (const a of w.after ?? []) if (work.some((x) => x.id === a)) add("after", a, w.id);
  for (const w of ordered) {
    if (!w.inOrder || (w.repeat && w.overlap)) continue;
    const parts = ordered.filter((x) => x.parent === w.id);
    for (let i = 1; i < parts.length; i++) add("order", parts[i - 1].id, parts[i].id);
  }

  // how much of the other is waited for, where it isn't all of it. A percentage of a length that has changed since
  // isn't true any more: its hours are what counts
  const moved = new Set(movedParts(work).map((m) => `${m.on}>${m.id}`));
  for (const e of edges.values()) {
    if (e.kind !== "after" || e.ignored) continue;
    const waits = e.links.map(({ from, to }) => {
      const p = work.find((w) => w.id === to)?.afterPart?.[from];
      const percent = p?.percent && !moved.has(`${from}>${to}`) ? `${p.percent}%` : null;
      const says = p ? `${percent ?? formatHours(p.hours)}${percent ? ` (${formatHours(p.hours)})` : ""}` : "all";
      return { part: !!p, label: p ? (percent ?? formatHours(p.hours)) : "all", title: `${workRef(work, to)} waits for ${says} of ${workRef(work, from)}${p?.first ? ", then goes first" : ""}` };
    });
    if (!waits.some((x) => x.part)) continue;
    // an arrow to or from a folded group can stand for several
    e.part = { label: waits.every((x) => x.label === waits[0].label) ? waits[0].label : "mixed", title: waits.map((x) => x.title).join("\n") };
  }
  return { nodes, edges: [...edges.values()].filter((e) => !gone.has(e.source) && !gone.has(e.target)) };
}
