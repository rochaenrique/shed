import { timerSaw } from "./timer";
import { acceptEntry } from "@/core/accept";
import { archivedIds, logWithoutArchived, withoutArchived } from "@/core/archive";
import { branchLog } from "@/core/branches";
import { coarseFor } from "@/core/coarse";
import { withProjectColors } from "@/core/colors";
import { todayISO, type ISODate } from "@/core/dates";
import { autoDoneEntries } from "@/core/done-when-over";
import { studentExample } from "@/core/examples";
import { mergePlanFiles } from "@/core/handoff";
import * as H from "@/core/history";
import { resolveHorizon } from "@/core/horizon";
import type { LogEntry } from "@/core/log";
import { checkVersions, warmExport, type PlanFile } from "@/core/plan-file";
import { profMarks, profOn, profReport } from "@/core/prof";
import { labelOnly, relabel } from "@/core/relabel";
import { planNow, shareEqual, shareSchedule } from "@/core/replan";
import { startPlan, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { samePlan } from "@/core/slots";
import { invertLog, moveRefs, record as recordStep, ShownPlans, type NotMine, type Step, type Steps } from "@/core/undo";
import { createListeners } from "./device";
import { createFreeWatch, type FreeAnswer } from "./free-check";
import type { PlanStore, SessionHost } from "./host";
import { editedPlan } from "./live-plan";
import { noteLogged } from "./logged-here";
import { instantPlan } from "./switches";

/**
 * The session: the open plan with its versions and log, one undo for everything, saving, outside edits, and planning.
 *
 * A UI calls `update(mutator, coalesceKey?)`, `record(entries)`, `undo()`…, listens with `subscribe`, and draws `view()`.
 * A change is in the plan as soon as the call returns. What follows from it (a step of undo, saving, planning) is done
 * once for all the changes of one turn, when it ends (`settle`): several changes by one click are one step.
 */
export type Mutator = (draft: PlanInput) => PlanInput | void;
/** A plan as it was shown: its inputs, the log and the schedule. */
export interface PlanShown {
  inputs: PlanInput;
  log: LogEntry[];
  sched: Schedule;
}
/** `back`: the change puts the plan back to that one, so when it's the same again it shows as it did, not planned anew from now. */
export type Update = (m: Mutator, key?: string, back?: PlanShown) => void;
/** Adds log entries. `coalesce`: a check-in replaces the previous one for the same block if that was just made (typing). */
export type RecordLog = (entries: LogEntry[], opts?: { coalesce?: boolean }) => void;

/** What a UI draws: a new object after each change, its parts the same objects while they are the same. */
export interface SessionView {
  tree: H.VersionTree | null;
  /** the log with this branch's accepted plan only */
  log: LogEntry[];
  fullLog: LogEntry[];
  storage: { kind: PlanStore["kind"]; where?: string; fresh: boolean } | null;
  /** older versions of the plan that failed their check (read lazily after a load: plan-file.ts) */
  damaged: { id: string; error: string }[];
  /** the plan as read: a rolling end computed, projects' colours, without what was finished long ago */
  inputs: PlanInput | null;
  allInputs: PlanInput | null;
  archived: ReadonlySet<string> | null;
  sched: Schedule | null;
  free: FreeAnswer;
  solving: boolean;
  /** an instant plan is on screen and the solver is refining it (planning/speed/README.md §6) */
  refining: boolean;
  solveError: string | null;
  canUndo: boolean;
  canRedo: boolean;
}
export type Session = ReturnType<typeof createSession>;

type Whole = { tree: H.VersionTree; log: LogEntry[] };

/** The branch an outside edit is kept on when the app changed the plan at the same time. */
export const OUTSIDE_BRANCH = "outside edit";
/** The app's plan and what's in its file now (changed from outside), as one. */
export const mergeOutside = (app: PlanFile, file: PlanFile): PlanFile => mergePlanFiles(app, file, OUTSIDE_BRANCH).file;

export function createSession(host: SessionHost) {
  const { clock, engine } = host;
  const { subscribe, changed } = createListeners();

  let state = {
    tree: null as H.VersionTree | null,
    // the plan's log: check-ins, done marks, ticks (log.ts). Not versioned; undo never touches it.
    log: [] as LogEntry[],
    sched: null as Schedule | null,
    solving: false,
    refining: false,
    solveError: null as string | null,
    storage: null as SessionView["storage"],
    damaged: [] as SessionView["damaged"],
    // how many steps each way (for the menus)
    steps: { undo: 0, redo: 0 },
    // bumped by "Re-plan from now": solve again with the current time
    nonce: 0,
  };
  type State = typeof state;
  // the plan, the log and the schedule as last settled: before the changes of this turn
  const settled = { tree: null as H.VersionTree | null, log: [] as LogEntry[], sched: null as Schedule | null };

  let started = false;
  let waiting = false;
  /** Something a UI draws changed: it is told at once, and what follows from it waits for the end of this turn. */
  function touch() {
    shownView = null;
    changed();
    if (waiting || !started) return;
    waiting = true;
    void Promise.resolve().then(settle);
  }
  function set(patch: Partial<State>) {
    if ((Object.keys(patch) as (keyof State)[]).every((k) => patch[k] === state[k])) return;
    state = { ...state, ...patch };
    touch();
  }

  // ---- what is read from it

  // everything in a project shows the project's colour (core/colors.ts); the stored plan isn't touched
  const coloured = memo((resolved: PlanInput) => {
    const work = withProjectColors(resolved.work);
    return work === resolved.work ? resolved : { ...resolved, work };
  });
  const viewed = memo((tree: H.VersionTree | null, log: LogEntry[]) => (tree ? branchLog(tree, log) : log));
  // the plan without what was finished long ago (core/archive.ts). Kept per plan, so Undo comes back to the same object
  const archivedNow = memo((all: PlanInput, log: LogEntry[], today: ISODate): ReadonlySet<string> => archivedIds(all, log, today));
  const plannedOf = memo((log: LogEntry[], archived: ReadonlySet<string> | null) => (archived ? logWithoutArchived(log, archived) : log));

  const free = createFreeWatch({ clock, coarse: (p) => coarseFor(p, todayISO()), changed: touch });

  let shownView: (SessionView & { today: ISODate; freeOf: Parameters<typeof free.look>[0] }) | null = null;
  function view() {
    if (shownView) return shownView;
    const { tree, log, sched, solving, refining, solveError, storage, damaged, steps } = state;
    // as read: a rolling end computed from today (core/horizon.ts), so a new day moves it; the tree keeps it as stored
    const today = tree ? todayISO() : "";
    const allInputs = tree ? coloured(resolveHorizon(H.headNode(tree).inputs, today)) : null;
    const viewedLog = viewed(tree, log);
    const archived = allInputs ? archivedNow(allInputs, viewedLog, today) : null;
    const inputs = allInputs && archived ? liveOf(allInputs, archived) : null;
    const freeOf = { inputs, log: plannedOf(viewedLog, archived), sched, ready: !solving && !refining && !solveError, today, planId: tree?.planId };
    return (shownView = {
      tree,
      log: viewedLog,
      fullLog: log,
      storage,
      damaged,
      inputs,
      allInputs,
      archived,
      sched,
      free: free.answer(freeOf),
      solving,
      refining,
      solveError,
      canUndo: steps.undo > 0 || (!!tree && H.canUndo(tree)),
      canRedo: steps.redo > 0 || (!!tree && steps.undo === 0 && H.canRedo(tree)),
      today,
      freeOf,
    });
  }

  // ---- what follows from a change, once a turn

  let last = { tree: null as H.VersionTree | null, log: null as LogEntry[] | null, planId: undefined as string | undefined };
  function settle() {
    waiting = false;
    if (!started) return;
    const v = view();
    const { tree, fullLog: log } = v;
    const planChanged = tree !== last.tree || log !== last.log;
    if (planChanged && tree) saver?.change({ tree, log });
    settled.tree = tree;
    settled.log = log;
    if (tree?.planId !== last.planId) {
      checkOlder(tree?.planId);
      watch(tree?.planId);
    }
    last = { tree, log, planId: tree?.planId };
    markOver(v.inputs, log);
    plan(v);
    free.look(v.freeOf);
    if (planChanged) countStep(tree, log);
    settled.sched = v.sched;
  }

  // ---- loading, saving, and changes from outside

  // for one undo (core/undo.ts), what wasn't the user: the trees of loads, merges, sync and undo itself, and log entries the clock added
  const notMine: NotMine = { trees: new WeakSet(), ids: new Set() };
  const markOutside = (t: H.VersionTree, l: LogEntry[]) => {
    notMine.trees.add(t);
    for (const e of l) notMine.ids.add(e.id);
  };

  // a moment after a change, or at once when the app goes away
  let saver: ReturnType<SessionHost["saver"]> | null = null;
  const save = async (f: PlanFile) => {
    const t0 = performance.now();
    try {
      const merged = await (await host.storage()).save(f);
      profReport("save", { "save total (stringify + write)": performance.now() - t0 });
      // the file had an edit from outside: the app now has both (saved already)
      if (merged) {
        markOutside(merged.tree, merged.log);
        set({ tree: merged.tree, log: merged.log });
      }
    } catch (e) {
      console.error("save failed", e);
    }
  };

  let stopWatching = () => {};
  /** The plan's file changed outside the app (the MCP server, a sync tool): merge it in, so a change made here in the meantime stays too. */
  function watch(planId: string | undefined) {
    stopWatching();
    stopWatching = () => {};
    if (!planId) return;
    let stop: (() => void) | null = null;
    let alive = true;
    stopWatching = () => {
      alive = false;
      stop?.();
    };
    void host
      .storage()
      .then((s) =>
        s.watch(planId, (f) => {
          if (!settled.tree || settled.tree.planId !== f.tree.planId) return;
          const m = mergeOutside({ tree: settled.tree, log: settled.log }, f);
          markOutside(m.tree, m.log);
          set({ tree: m.tree, log: m.log });
        }),
      )
      .then((u) => (alive ? (stop = u) : u()));
  }

  let stopChecking = () => {};
  /**
   * After a load, in idle time: check the versions the load left unread, then encode them for saving, so neither the
   * first save nor opening history has to (plan-file.ts).
   */
  function checkOlder(planId: string | undefined) {
    stopChecking();
    stopChecking = () => {};
    if (!planId) return;
    let checkedAll = false;
    const step = (more: () => boolean) => {
      const t = settled.tree;
      if (!t) return;
      if (!checkedAll) {
        const c = checkVersions(t, more);
        if (!c.done) return void (stopChecking = clock.idle(step));
        checkedAll = true;
        if (c.damaged.length > 0) {
          console.warn("Some older versions of this plan are damaged; they're kept as they were.", c.damaged);
          set({ damaged: c.damaged });
        }
      }
      if (!warmExport(t, more)) stopChecking = clock.idle(step);
    };
    stopChecking = clock.idle(step);
  }

  let stopMarking = () => {};
  let marked: { inputs: PlanInput | null; log: LogEntry[] } | null = null;
  /** Tasks done once they're over (a meeting): marked done when their time has passed (done-when-over.ts), checked after each change and every minute. */
  function markOver(inputs: PlanInput | null, log: LogEntry[]) {
    if (marked && marked.inputs === inputs && marked.log === log) return;
    marked = { inputs, log };
    stopMarking();
    stopMarking = () => {};
    if (!inputs) return;
    const check = () => {
      const t = new Date();
      const due = autoDoneEntries(inputs, state.log, { date: todayISO(), minute: t.getHours() * 60 + t.getMinutes() });
      // done by the clock, not by the user: no step to undo
      for (const e of due) notMine.ids.add(e.id);
      if (due.length) set({ log: [...state.log, ...due] });
    };
    const first = clock.after(0, check);
    const every = clock.every(60_000, check);
    stopMarking = () => {
      first();
      every();
    };
  }

  // ---- planning

  let solveSeq = 0;
  // the plan shown for each state, and whether the last change was Undo or Redo (core/undo.ts)
  const shown = new ShownPlans<PlanInput, Schedule>();
  let restoring = false;
  // the last change put the plan back to how it was (a time range's Restore): the plan shown then, if it is the same
  let backTo: PlanShown | null = null;
  // the request the plan on screen answers, to show a rename without planning again (core/relabel.ts)
  let planned: { inputs: PlanInput; log: LogEntry[]; rest: string; sched: Schedule } | null = null;
  // Accept pressed while refining: recorded once the final plan is in (the plan it accepts is the final one)
  let pendingAccept: { entry: LogEntry; shown: Schedule | null }[] = [];
  const show = (s: Schedule, more: Partial<State>) => set({ sched: shareSchedule(state.sched, s), ...more });

  let stopSolving = () => {};
  let asked: { inputs: PlanInput; log: LogEntry[]; archived: ReadonlySet<string> | null; nonce: number } | null = null;
  /**
   * Plans HEAD (a moment later; superseded solves are dropped). A state planned before (undo, redo, nothing changed)
   * comes from the engine's cache at once, and a new plan keeps the old one's objects where they came out the same, so
   * views don't redraw.
   */
  function plan({ inputs, log: viewedLog, archived }: SessionView) {
    const { nonce } = state;
    if (asked && asked.inputs === inputs && asked.log === viewedLog && asked.archived === archived && asked.nonce === nonce) return;
    stopSolving();
    stopSolving = () => {};
    if (!inputs || !engine) return void (asked = null);
    asked = { inputs, log: viewedLog, archived, nonce };
    const seq = ++solveSeq;
    // Undo or Redo: the plan as it was shown for that state, even if "now" has moved on since (re-planning
    // from now would make a different one); the next edit plans from now again
    const want = backTo;
    backTo = null;
    const asWas = want && sameLog(want.log, viewedLog) && samePlan(want.inputs, inputs) ? want.sched : undefined;
    if (asWas) shown.remember(inputs, viewedLog, asWas);
    const back = asWas ?? (restoring ? shown.recall(inputs, viewedLog) : undefined);
    // Accept pressed while refining, and now a newer change (or Undo) stops that refinement: it accepted the
    // plan it saw, so it's recorded as pressed (then this re-plans with it)
    const unsettled = pendingAccept;
    if (unsettled.length) {
      pendingAccept = [];
      set({ refining: false });
      clock.after(0, () => record(unsettled.map((p) => p.entry)));
    }
    const STILL = { solveError: null, solving: false, refining: false };
    if (back) {
      show(back, STILL);
      planned = null;
      return;
    }
    const t = new Date();
    const today = todayISO();
    // far days by week for a long plan (Plan settings → Horizon; coarse.ts coarseFor)
    const coarse = coarseFor(inputs, today);
    const req = { inputs, log: plannedOf(viewedLog, archived), now: planNow(today, t.getHours() * 60 + t.getMinutes()), solve: host.solve(), ...(coarse && { coarse }) };
    // what a solve reads besides the plan and the log: the same, and only names changed (core/relabel.ts): the plan on
    // screen with the new names, no compile and no solve (an event or a task's name never reaches the model)
    const rest = JSON.stringify([req.now, req.solve ?? null, req.coarse ?? null]);
    const was = planned;
    const renames = was && sameLog(was.log, viewedLog) && was.rest === rest && was.inputs !== inputs ? labelOnly(was.inputs, inputs) : null;
    const renamed = renames && was ? relabel(was.sched, renames) : null;
    if (renamed && was) {
      planned = { ...was, inputs, sched: renamed };
      show(renamed, STILL);
      shown.remember(inputs, viewedLog, renamed);
      return;
    }
    const hit = engine.cached(req);
    const run = async () => {
      if (!hit) set({ solving: true });
      try {
        const t0 = performance.now();
        const s =
          hit ??
          (await engine.run(req, {
            instant: instantPlan.on(),
            ...(settled.sched && { start: startPlan(settled.sched) }),
            onFirst: (first) => {
              if (seq !== solveSeq) return;
              profReport("replan: instant plan", { "first plan": performance.now() - t0, "since edit": profMarks.edit ? performance.now() - profMarks.edit : 0 });
              profMarks.sched = performance.now();
              show(first, { solving: false, refining: true });
            },
          }));
        if (seq !== solveSeq) return;
        profReport(hit ? "replan (cached)" : "replan", {
          "replan total": performance.now() - t0,
          "since edit": profMarks.edit ? performance.now() - profMarks.edit : 0,
          ...Object.fromEntries(Object.entries(engine.takeProf()).map(([k, v]) => [`worker: ${k}`, v])),
        });
        profMarks.sched = performance.now();
        planned = s.status === "failed" ? null : { inputs, log: viewedLog, rest, sched: s };
        shown.remember(inputs, viewedLog, s);
        show(s, { solveError: null, refining: false });
        // Accept pressed while it refined: as pressed when the solver kept that plan, else this one from the same day
        const pend = pendingAccept;
        pendingAccept = [];
        if (pend.length) record(pend.map(({ entry, shown: was }) => (was && was === settled.sched && s.solverStatus.startsWith("Instant") ? entry : entry.kind === "accept" ? acceptEntry(s, entry.from) : entry)));
      } catch (e) {
        if (seq !== solveSeq || (e as Error).message === "cancelled") return;
        set({ solveError: (e as Error).message });
      } finally {
        if (seq === solveSeq) set({ solving: false, refining: false });
      }
    };
    stopSolving = clock.after(hit ? 0 : 150, () => void run());
  }

  // ---- changes to the plan

  // profiling: an edit's cost up to the end of the drawing it causes, and a new schedule's (prof.ts)
  const update: Update = (mutator, coalesceKey, back) => {
    restoring = false;
    backTo = back ?? null;
    profMarks.edit = performance.now();
    const t = state.tree;
    if (!t) return;
    const t0 = performance.now();
    const prev = H.headNode(t).inputs;
    const edited = editedPlan(t, settled.log, todayISO(), mutator);
    // the edited draft shares every part that didn't change with the last version, so views
    // reading an unchanged part (a task, the events) get the same object and can skip work
    const next = shareEqual(prev, edited);
    // nothing changed (Tab on a task that can't nest, a field set to what it was): no empty version to undo
    if (next === prev) return;
    const out = H.commit(t, next, { coalesceKey });
    if (profOn()) profMarks.commit = performance.now() - t0;
    set({ tree: out });
  };

  /** Adds entries to the log (a check-in, a tick, a removal). Never a version. */
  const record: RecordLog = (given, opts) => {
    restoring = false;
    // Accept while the solver refines the plan on screen: wait for the final plan
    const held = state.refining && given.some((e) => e.kind === "accept");
    if (held) pendingAccept.push(...given.filter((e) => e.kind === "accept").map((entry) => ({ entry, shown: settled.sched })));
    const raw = held ? given.filter((e) => e.kind !== "accept") : given;
    if (!raw.length) return;
    // an accepted plan belongs to the branch it was accepted on
    const t = settled.tree;
    const entries = raw.map((e) => (e.kind === "accept" && !e.branch && t ? { ...e, branch: H.viewBranchId(t) } : e));
    noteLogged(entries);
    const l = state.log;
    if (opts?.coalesce && entries.length === 1 && entries[0].kind === "checkin") {
      const e = entries[0];
      const last = l[l.length - 1];
      if (last?.kind === "checkin" && last.workId === e.workId && last.date === e.date && last.block === e.block && e.at - last.at < H.COALESCE_MS) return set({ log: [...l.slice(0, -1), e] });
    }
    set({ log: [...l, ...entries] });
    // the timer goes on with what's next when the task it is on is finished, from whatever view
    const finished = entries.flatMap((e) => (e.kind === "done" ? [e.workId] : []));
    const v = view();
    if (finished.length && v.inputs) timerSaw({ inputs: v.inputs, sched: v.sched, log: v.log, name: (id) => v.inputs!.work.find((w) => w.id === id)?.name ?? v.sched?.buckets.find((b) => b.id === id)?.name ?? "a task" }, finished);
  };

  // an import or a new plan: the plan before it, for its one step
  let wholeFrom: Whole | null = null;
  /** Replaces the whole plan: a new tree and its log (import, new plan). */
  const replacePlan = (t: H.VersionTree, l: LogEntry[] = []) => {
    restoring = false;
    // one step: Undo brings the plan before back
    if (settled.tree) wholeFrom = { tree: settled.tree, log: settled.log };
    set({ tree: t, log: l });
  };

  /** Changes the version tree: a branch, another version. */
  const act = (fn: (t: H.VersionTree) => H.VersionTree) => {
    profMarks.edit = performance.now();
    const t = state.tree;
    if (!t) return;
    const next = fn(t);
    // undo, redo or a branch onto a damaged older version (read lazily: plan-file.ts) stays put
    if (next.head !== t.head)
      try {
        void H.headNode(next).inputs;
      } catch (e) {
        console.warn(e);
        return;
      }
    set({ tree: next });
  };

  /** The plan as it is now (for sync). */
  const current = (): PlanFile | null => (settled.tree ? { tree: settled.tree, log: settled.log } : null);
  /** Changes tree and log together from the plan as it is now (sync's incoming changes); null: no change. */
  const applyIncoming = (fn: (f: PlanFile) => PlanFile | null) => {
    restoring = false;
    const t = settled.tree;
    if (!t) return;
    const next = fn({ tree: t, log: settled.log });
    if (!next) return;
    markOutside(next.tree, next.log);
    settled.tree = next.tree;
    settled.log = next.log;
    set({ tree: next.tree, log: next.log });
  };

  /** "Re-plan from now". */
  const resolve = () => {
    restoring = false;
    set({ nonce: state.nonce + 1 });
  };

  // ---- one undo for everything the user does (core/undo.ts)

  let steps: Steps = { undo: [], redo: [], open: false };
  // log entries added again by undo: which copy stands for which (core/undo.ts)
  const copies = new Map<string, string>();
  const counted = () => {
    const [undo, redo] = [steps.undo.length, steps.redo.length];
    if (undo !== state.steps.undo || redo !== state.steps.redo) set({ steps: { undo, redo } });
  };
  let before: Whole | null = null;
  function countStep(tree: H.VersionTree | null, log: LogEntry[]) {
    if (!tree) return;
    const prev = before;
    before = { tree, log };
    if (!prev) return;
    const whole = wholeFrom;
    wholeFrom = null;
    const next = recordStep(steps, prev, { tree, log }, notMine, whole);
    if (!next) return;
    steps = next;
    clock.after(0, () => {
      steps.open = false;
    });
    counted();
  }

  /** Applies a step one way (undo: after → before) and returns it for the other stack. */
  function applyStep(s: Step, back: boolean): Step {
    const inverse = invertLog(settled.log, s.log, copies);
    for (const e of inverse) notMine.ids.add(e.id);
    if (s.whole) {
      const to = back ? s.whole.before : s.whole.after;
      markOutside(to.tree, to.log);
      set({ tree: to.tree, log: to.log });
      return { ...s, log: [] };
    }
    let { tree } = state;
    if (s.tree && tree) {
      tree = back ? moveRefs(tree, s.tree.after, s.tree.before) : moveRefs(tree, s.tree.before, s.tree.after);
      notMine.trees.add(tree);
    }
    set({ tree, log: inverse.length ? [...state.log, ...inverse] : state.log });
    return { ...s, log: inverse };
  }

  /** One step back or on. */
  function go(back: boolean) {
    restoring = true;
    const s = (back ? steps.undo : steps.redo).pop();
    // nothing done in this session: the plan's earlier versions, as before
    if (!s)
      return act((t) => {
        const n = back ? H.undo(t) : H.redo(t);
        notMine.trees.add(n);
        return n;
      });
    (back ? steps.redo : steps.undo).push(applyStep(s, back));
    steps.open = false;
    counted();
  }

  // ---- its life

  /** Loads the plan and keeps going until the returned function is called. */
  function start() {
    started = true;
    let alive = true;
    saver = host.saver(save, () => waiting && settle());
    free.start(host.freeChecker());
    host
      .storage()
      .then(async (store) => {
        const t0 = performance.now();
        const f = await store.load().catch((e) => (console.error("load failed", e), null));
        profReport("load", { "load (read + parse + validate)": performance.now() - t0, "since page start": performance.now() });
        if (!alive) return;
        set({ storage: { kind: store.kind, where: store.where, fresh: !f }, tree: f?.tree ?? H.createTree(studentExample(nextMonday())), log: f?.log ?? [] });
      })
      .catch((e) => console.error("no storage", e));
    // a rolling end moves with the day
    const stopDay = clock.every(60_000, () => {
      if (state.tree && view().today !== todayISO()) touch();
    });
    return () => {
      alive = false;
      stopDay();
      // first, as it takes in a change just made
      saver?.stop();
      saver = null;
      started = waiting = false;
      for (const stop of [stopWatching, stopChecking, stopMarking, stopSolving]) stop();
      stopWatching = stopChecking = stopMarking = stopSolving = () => {};
      free.stop();
      // started again, all of it runs anew
      last = { tree: null, log: null, planId: undefined };
      marked = asked = null;
    };
  }

  return { start, subscribe, view: (): SessionView => view(), update, record, act, replacePlan, resolve, current, applyIncoming, undo: () => go(true), redo: () => go(false) };
}

/** The same entries (a branch's log is filtered anew when the tree changes, its entries stay the same objects). */
const sameLog = (a: LogEntry[], b: LogEntry[]) => a === b || (a.length === b.length && a.every((e, i) => e === b[i]));

/** The last answer again while the arguments are the same. */
function memo<A extends unknown[], R>(f: (...a: A) => R): (...a: A) => R {
  let was: { a: A; r: R } | null = null;
  return (...a) => {
    if (!was || a.some((x, i) => x !== was!.a[i])) was = { a, r: f(...a) };
    return was.r;
  };
}

const lives = new WeakMap<PlanInput, { key: string; live: PlanInput }>();
function liveOf(p: PlanInput, ids: ReadonlySet<string>): PlanInput {
  if (!ids.size) return p;
  const key = [...ids].join("|");
  const have = lives.get(p);
  if (have?.key === key) return have.live;
  const live = withoutArchived(p, ids);
  lives.set(p, { key, live });
  return live;
}

function nextMonday(): string {
  const t = todayISO();
  const wd = (new Date(t + "T00:00:00Z").getUTCDay() + 6) % 7;
  const d = new Date(t + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + ((7 - wd) % 7));
  return d.toISOString().slice(0, 10);
}
