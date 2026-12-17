/**
 * One undo for everything the user does (13 Dec 2026): an edit to the plan, a check-in, Done, Skipped, a tick,
 * Accept, a branch made, renamed, deleted or checked out, an import. Each is a step; steps made by one click
 * are one step. Undo puts it back, Redo does it again, in the order they were done.
 *
 * - The version tree: a step is a move of its refs (HEAD, the branch checked out, each branch's place and
 *   info). Versions are never dropped, so undoing an edit leaves it in the history, as before. Only what the
 *   step changed is put back: a ref moved since by something else (sync) stays where it is.
 * - The log (check-ins, done, ticks, accept) only grows: undoing entries adds their removal; undoing a
 *   removal adds the entry again (a copy, same time). Redo inverts that in turn.
 * - An import replaces tree and log: its step keeps both, before and after.
 */
import { entry, type LogEntry } from "./log";
import type { VersionTree } from "./history";

export type Refs = Pick<VersionTree, "head" | "currentBranch" | "branches" | "branchInfo">;
export const refsOf = (t: VersionTree): Refs => ({ head: t.head, currentBranch: t.currentBranch, branches: t.branches, branchInfo: t.branchInfo });
const sameRefs = (a: Refs, b: Refs) => a.head === b.head && a.currentBranch === b.currentBranch && a.branches === b.branches && a.branchInfo === b.branchInfo;

export interface Step {
  tree?: { before: Refs; after: Refs };
  /** entries this step added to the log (its undo adds their inverse) */
  log: LogEntry[];
  whole?: { before: { tree: VersionTree; log: LogEntry[] }; after: { tree: VersionTree; log: LogEntry[] } };
}

/** The tree with the refs `from` → `to`: each ref still where `from` left it goes where `to` has it. */
export function moveRefs(t: VersionTree, from: Refs, to: Refs): VersionTree {
  const out: VersionTree = { ...t };
  if (t.head === from.head && t.nodes[to.head]) {
    out.head = to.head;
    // redo in the history view goes back down the line undone
    if (t.nodes[from.head]?.parentId === to.head) out.lastChild = { ...t.lastChild, [to.head]: from.head };
  }
  if (t.currentBranch === from.currentBranch) out.currentBranch = to.currentBranch;
  const map = <V>(cur: Record<string, V>, a: Record<string, V>, b: Record<string, V>): Record<string, V> => {
    if (a === b) return cur;
    const next = { ...cur };
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[k] === b[k] || cur[k] !== a[k]) continue;
      if (b[k] === undefined) delete next[k];
      else next[k] = b[k];
    }
    return next;
  };
  out.branches = map(t.branches, from.branches, to.branches);
  out.branchInfo = map(t.branchInfo ?? {}, from.branchInfo ?? {}, to.branchInfo ?? {});
  // a checked-out branch that is gone: none checked out
  if (out.currentBranch && !out.branches[out.currentBranch]) out.currentBranch = null;
  return out;
}

/**
 * What cancels `added` in `log`: the removal of each entry, and each removed entry again. An entry added
 * again is a copy with a new id: `copies` keeps which copy stands for which entry, so a step done before
 * (Done, then its Undo, then Undo twice) still finds the entry it made.
 */
export function invertLog(log: LogEntry[], added: LogEntry[], copies = new Map<string, string>()): LogEntry[] {
  const byId = new Map(log.map((e) => [e.id, e]));
  const latest = (id: string) => {
    let at = id;
    for (let n = 0; copies.has(at) && n < 1000; n++) at = copies.get(at)!;
    return at;
  };
  return added.flatMap((e): LogEntry[] => {
    if (e.kind !== "remove") return [entry({ kind: "remove", target: latest(e.id) })];
    const was = byId.get(e.target);
    if (!was) return [];
    // a copy with a new id, at its old time (so the latest of a day's check-ins is still the latest)
    const rest: Partial<LogEntry> = { ...was };
    delete rest.id;
    const copy = entry(rest as Parameters<typeof entry>[0]);
    copies.set(e.target, copy.id);
    return [copy];
  });
}

/** A step from one state to the next (null when nothing changed). */
export function stepBetween(prev: { tree: VersionTree; log: LogEntry[] }, next: { tree: VersionTree; log: LogEntry[] }): Step | null {
  const before = refsOf(prev.tree);
  const after = refsOf(next.tree);
  const seen = new Set(prev.log.map((e) => e.id));
  const log = next.log.filter((e) => !seen.has(e.id));
  const tree = sameRefs(before, after) ? undefined : { before, after };
  return tree || log.length ? { tree, log } : null;
}

/** Two steps made by one click: one step. */
export function mergeSteps(a: Step, b: Step): Step {
  return {
    tree: a.tree && b.tree ? { before: a.tree.before, after: b.tree.after } : (a.tree ?? b.tree),
    log: [...a.log, ...b.log],
    whole: a.whole && b.whole ? { before: a.whole.before, after: b.whole.after } : (a.whole ?? b.whole),
  };
}

export interface Steps {
  undo: Step[];
  redo: Step[];
  /** a step was added in this turn of the event loop: the next one joins it (one click, one step) */
  open: boolean;
}
export interface NotMine {
  trees: WeakSet<VersionTree>;
  ids: Set<string>;
}
type State = { tree: VersionTree; log: LogEntry[] };

/** The steps after the plan went from `prev` to `next` (null: no step; nothing the user did). */
export function record(st: Steps, prev: State, next: State, notMine: NotMine, wholeFrom: State | null): Steps | null {
  let step: Step | null;
  let undo = st.undo;
  if (wholeFrom) step = { log: [], whole: { before: wholeFrom, after: next } };
  else {
    const raw = stepBetween(prev, next);
    if (!raw) return null;
    const tree = raw.tree && !notMine.trees.has(next.tree) ? raw.tree : undefined;
    let log = raw.log.filter((e) => !notMine.ids.has(e.id));
    // a check-in that replaced the one just before (the log's coalescing): the same step, now with this one
    const ids = new Set(next.log.map((e) => e.id));
    const gone = new Set(prev.log.filter((e) => !ids.has(e.id)).map((e) => e.id));
    const top = undo[undo.length - 1];
    if (gone.size && top && log.length === 1 && top.log.some((e) => gone.has(e.id))) {
      undo = [...undo.slice(0, -1), { ...top, log: top.log.map((e) => (gone.has(e.id) ? log[0] : e)) }];
      log = [];
    }
    step = tree || log.length ? { tree, log } : null;
    if (!step) return undo === st.undo ? null : { ...st, undo };
  }
  const last = undo[undo.length - 1];
  return { undo: st.open && last ? [...undo.slice(0, -1), mergeSteps(last, step)] : [...undo.slice(-299), step], redo: [], open: true };
}

/**
 * What the log says once removals are applied, without the entries' ids: the same after an undo of a
 * check-in (its removal) as before it, though the log itself only grew.
 */
export function logState(log: LogEntry[]): string {
  const removed = new Set(log.flatMap((e) => (e.kind === "remove" ? [e.target] : [])));
  return JSON.stringify(
    log
      .filter((e) => e.kind !== "remove" && !removed.has(e.id))
      .map((e) => JSON.stringify({ ...e, id: undefined }))
      .sort(),
  );
}

/**
 * The plan shown for each state (a version of the plan and the log in effect), so Undo and Redo bring back
 * the plan as it was, not one re-planned from a later "now" (TODO 8b, 16 Dec 2026). Keyed by the version's
 * inputs object (versions are immutable) and `logState`; the newest `max` states are kept.
 */
export class ShownPlans<P extends object, S> {
  private byInputs = new WeakMap<P, Map<string, S>>();
  private order: { inputs: WeakRef<P>; log: string }[] = [];
  constructor(private max = 200) {}
  remember(inputs: P, log: LogEntry[], plan: S): void {
    const key = logState(log);
    let m = this.byInputs.get(inputs);
    if (!m) this.byInputs.set(inputs, (m = new Map()));
    if (!m.has(key)) this.order.push({ inputs: new WeakRef(inputs), log: key });
    m.set(key, plan);
    while (this.order.length > this.max) {
      const old = this.order.shift()!;
      const i = old.inputs.deref();
      if (i) this.byInputs.get(i)?.delete(old.log);
    }
  }
  recall(inputs: P, log: LogEntry[]): S | undefined {
    return this.byInputs.get(inputs)?.get(logState(log));
  }
}
