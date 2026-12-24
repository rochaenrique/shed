"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { archivedIds, editLive, logWithoutArchived, withoutArchived } from "@/core/archive";
import { branchLog } from "@/core/branches";
import { coarseFor } from "@/core/coarse";
import { samePlan } from "@/core/slots";
import { withProjectColors } from "@/core/colors";
import { todayISO } from "@/core/dates";
import { autoDoneEntries } from "@/core/done-when-over";
import { checkVersions, warmExport } from "@/core/plan-file";
import { studentExample } from "@/core/examples";
import * as H from "@/core/history";
import { editResolved, resolveHorizon } from "@/core/horizon";
import { labelOnly, relabel } from "@/core/relabel";
import { planNow, shareEqual, shareSchedule } from "@/core/replan";
import { startPlan, type Schedule } from "@/core/schedule";
import { acceptEntry } from "@/core/accept";
import type { PlanInput } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import { invertLog, moveRefs, record as recordStep, ShownPlans, type NotMine, type Step, type Steps } from "@/core/undo";
import type { PlanFile } from "@/core/plan-file";
import { createSaver, saveOnLeave, type Saver } from "@/lib/save-now";
import { getPlanStore, inDesktopApp, mergeOutside, type PlanStore } from "@/lib/plan-store";
import { createEngine } from "@/lib/engine-client";
import { instantPlan } from "@/logic/switches";
import { profMarks, profOn, profReport } from "@/core/prof";
import { actionOf } from "@/logic/keymap";
import { useFreeCheck } from "./use-free-check";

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

/**
 * Owns the version tree, persistence and (re)solving. The UI only ever calls
 * `update(mutator, coalesceKey?)`; every update is a commit in the tree and
 * triggers a debounced solve of the new HEAD.
 */
/** The same entries (a branch's log is filtered anew when the tree changes, its entries stay the same objects). */
const sameLog = (a: LogEntry[], b: LogEntry[]) => a === b || (a.length === b.length && a.every((e, i) => e === b[i]));

export function usePlanner() {
  const [tree, setTree] = useState<H.VersionTree | null>(null);
  // the plan's log: check-ins, done marks, ticks (log.ts). Not versioned; undo never touches it.
  const [log, setLog] = useState<LogEntry[]>([]);
  // for one undo (core/undo.ts), what wasn't the user: the trees of loads, merges, sync and undo itself, and log entries the clock added
  const notMine = useRef<NotMine>({ trees: new WeakSet(), ids: new Set() });
  const outside = (t: H.VersionTree, l: LogEntry[]) => markOutside(notMine.current, t, l);
  // an import or a new plan: the plan before it, for its one step
  const wholeFrom = useRef<{ tree: H.VersionTree; log: LogEntry[] } | null>(null);
  const [sched, setSched] = useState<Schedule | null>(null);
  const [solving, setSolving] = useState(false);
  // an instant plan is on screen and the solver is refining it (planning/speed/README.md §6)
  const [refining, setRefining] = useState(false);
  const refiningRef = useRef(false);
  // Accept pressed while refining: recorded once the final plan is in (the plan it accepts is the final one)
  const pendingAccept = useRef<{ entry: LogEntry; shown: Schedule | null }[]>([]);
  const schedRef = useRef<Schedule | null>(null);
  // record(), for the solve effect above its declaration (an Accept held while refining)
  const recordRef = useRef<RecordLog | null>(null);
  const [solveError, setSolveError] = useState<string | null>(null);
  // the re-plan engine: a worker, with caches (engine-client.ts)
  const engine = useMemo(() => (typeof window === "undefined" ? null : createEngine({ eager: true })), []);
  const solveSeq = useRef(0);
  // bumped by "Re-plan from now": solve again with the current time
  const [nonce, setNonce] = useState(0);
  // the plan shown for each state, and whether the last change was Undo or Redo (core/undo.ts)
  const shown = useRef(new ShownPlans<PlanInput, Schedule>());
  // the request the plan on screen answers, to show a rename without planning again (core/relabel.ts)
  const planned = useRef<{ inputs: PlanInput; log: LogEntry[]; rest: string; sched: Schedule } | null>(null);
  const restoring = useRef(false);
  // the last change put the plan back to how it was (a time range's Restore): the plan shown then, if it is the same
  const backTo = useRef<PlanShown | null>(null);

  // where plans are kept: IndexedDB in a browser, files in the desktop app (plan-store.ts)
  const [storage, setStorage] = useState<{ kind: PlanStore["kind"]; where?: string; fresh: boolean } | null>(null);

  // load once
  useEffect(() => {
    let alive = true;
    getPlanStore()
      .then(async (store) => {
        const t0 = performance.now();
        const f = await store.load().catch((e) => (console.error("load failed", e), null));
        profReport("load", { "load (read + parse + validate)": performance.now() - t0, "since page start": performance.now() });
        if (!alive) return;
        setStorage({ kind: store.kind, where: store.where, fresh: !f });
        setTree(f?.tree ?? H.createTree(studentExample(nextMonday())));
        setLog(f?.log ?? []);
      })
      .catch((e) => console.error("no storage", e));
    return () => {
      alive = false;
    };
  }, []);

  // persist: a moment after a change, or at once when the page goes away (save-now.ts)
  const saver = useRef<Saver<PlanFile> | null>(null);
  useEffect(() => {
    const s = createSaver<PlanFile>(async (f) => {
      const t0 = performance.now();
      try {
        const merged = await (await getPlanStore()).save(f);
        profReport("save", { "save total (stringify + write)": performance.now() - t0 });
        // the file had an edit from outside: the app now has both (saved already)
        if (merged) {
          outside(merged.tree, merged.log);
          setTree(merged.tree);
          setLog(merged.log);
        }
      } catch (e) {
        console.error("save failed", e);
      }
    });
    saver.current = s;
    return saveOnLeave(s);
  }, []);
  useEffect(() => {
    if (tree) saver.current?.change({ tree, log });
  }, [tree, log]);
  const treeRef = useRef(tree);
  useEffect(() => {
    treeRef.current = tree;
  }, [tree]);
  const logRef = useRef(log);
  useEffect(() => {
    logRef.current = log;
  }, [log]);

  // older versions of the plan that failed their check (read lazily after a load: plan-file.ts)
  const [damaged, setDamaged] = useState<{ id: string; error: string }[]>([]);

  // after a load, in idle time: check the versions the load left unread, then encode them for
  // saving, so neither the first save nor opening history has to (plan-file.ts)
  const loadedId = tree?.planId;
  useEffect(() => {
    if (!loadedId) return;
    const idle = (fn: (more: () => boolean) => void) => {
      if (typeof requestIdleCallback === "function") {
        const h = requestIdleCallback((d) => fn(() => d.timeRemaining() > 2));
        return () => cancelIdleCallback(h);
      }
      const h = setTimeout(() => {
        const end = performance.now() + 8;
        fn(() => performance.now() < end);
      }, 50);
      return () => clearTimeout(h);
    };
    let stop = () => {};
    let checkedAll = false;
    const step = (more: () => boolean) => {
      const t = treeRef.current;
      if (!t) return;
      if (!checkedAll) {
        const c = checkVersions(t, more);
        if (!c.done) return void (stop = idle(step));
        checkedAll = true;
        if (c.damaged.length > 0) {
          console.warn("Some older versions of this plan are damaged; they're kept as they were.", c.damaged);
          setDamaged(c.damaged);
        }
      }
      if (!warmExport(t, more)) stop = idle(step);
    };
    stop = idle(step);
    return () => stop();
  }, [loadedId]);

  // the plan's file changed outside the app (the MCP server, a sync tool): merge it in,
  // so a change made here in the meantime stays too
  const planId = tree?.planId;
  useEffect(() => {
    if (!planId) return;
    let stop: (() => void) | null = null;
    let alive = true;
    void getPlanStore()
      .then((s) =>
        s.watch(planId, (f) => {
          const cur = treeRef.current;
          if (!cur || cur.planId !== f.tree.planId) return;
          const m = mergeOutside({ tree: cur, log: logRef.current }, f);
          outside(m.tree, m.log);
          setTree(m.tree);
          setLog(m.log);
        }),
      )
      .then((u) => (alive ? (stop = u) : u()));
    return () => {
      alive = false;
      stop?.();
    };
  }, [planId]);

  // as read: a rolling end computed from today (core/horizon.ts), so a new day moves it; the tree keeps it as stored
  const today = useToday();
  const stored = tree ? H.headNode(tree).inputs : null;
  const resolved = stored && resolveHorizon(stored, today);
  // everything in a project shows the project's colour (core/colors.ts); the stored plan isn't touched
  const allInputs = useMemo(() => {
    if (!resolved) return resolved;
    const work = withProjectColors(resolved.work);
    return work === resolved.work ? resolved : { ...resolved, work };
  }, [resolved]);
  // what the app reads: the shared log with this branch's accepted plan only
  const viewedLog = useMemo(() => (tree ? branchLog(tree, log) : log), [tree, log]);
  // and the plan without what was finished long ago (core/archive.ts). Kept per plan, so Undo comes back to the same object
  const archived = useMemo(() => (allInputs ? archivedIds(allInputs, viewedLog, today) : null), [allInputs, viewedLog, today]);
  const inputs = useMemo(() => (allInputs && archived ? liveOf(allInputs, archived) : null), [allInputs, archived]);

  // tasks done once they're over (a meeting): marked done when their time has passed (done-when-over.ts),
  // checked after each change and every minute
  useEffect(() => {
    if (!inputs) return;
    const check = () => {
      const t = new Date();
      const now = { date: todayISO(), minute: t.getHours() * 60 + t.getMinutes() };
      setLog((l) => {
        const due = autoDoneEntries(inputs, l, now);
        // done by the clock, not by the user: no step to undo
        for (const e of due) notMine.current.ids.add(e.id);
        return due.length ? [...l, ...due] : l;
      });
    };
    const first = setTimeout(check, 0);
    const every = setInterval(check, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [inputs, log]);

  // solve HEAD (debounced; superseded solves are dropped). A state planned before
  // (undo, redo, nothing changed) comes from the engine's cache at once, and a new
  // plan keeps the old one's objects where they came out the same, so views don't redraw.
  useEffect(() => {
    if (!inputs || !engine) return;
    const seq = ++solveSeq.current;
    // Undo or Redo: the plan as it was shown for that state, even if "now" has moved on since (re-planning
    // from now would make a different one); the next edit plans from now again
    const want = backTo.current;
    backTo.current = null;
    const asWas = want && sameLog(want.log, viewedLog) && samePlan(want.inputs, inputs) ? want.sched : undefined;
    if (asWas) shown.current.remember(inputs, viewedLog, asWas);
    const back = asWas ?? (restoring.current ? shown.current.recall(inputs, viewedLog) : undefined);
    const refined = (on: boolean) => {
      refiningRef.current = on;
      setRefining(on);
    };
    // Accept pressed while refining, and now a newer change (or Undo) stops that refinement: it accepted the
    // plan it saw, so it's recorded as pressed (then this re-plans with it)
    const unsettled = pendingAccept.current;
    if (unsettled.length) {
      pendingAccept.current = [];
      refined(false);
      setTimeout(() => recordRef.current?.(unsettled.map((p) => p.entry)), 0);
    }
    if (back) {
      setSched((prev) => shareSchedule(prev, back));
      setSolveError(null);
      setSolving(false);
      refined(false);
      planned.current = null;
      return;
    }
    const t = new Date();
    const today = todayISO();
    // far days by week for a long plan (Plan settings → Horizon; coarse.ts coarseFor)
    const coarse = coarseFor(inputs, today);
    const req = { inputs, log: archived ? logWithoutArchived(viewedLog, archived) : viewedLog, now: planNow(today, t.getHours() * 60 + t.getMinutes()), solve: solveOptions(), ...(coarse && { coarse }) };
    // what a solve reads besides the plan and the log: the same, and only names changed (core/relabel.ts): the plan on
    // screen with the new names, no compile and no solve (an event or a task's name never reaches the model)
    const rest = JSON.stringify([req.now, req.solve ?? null, req.coarse ?? null]);
    const was = planned.current;
    const renames = was && sameLog(was.log, viewedLog) && was.rest === rest && was.inputs !== inputs ? labelOnly(was.inputs, inputs) : null;
    const renamed = renames && was ? relabel(was.sched, renames) : null;
    if (renamed && was) {
      planned.current = { ...was, inputs, sched: renamed };
      setSched((prev) => shareSchedule(prev, renamed));
      shown.current.remember(inputs, viewedLog, renamed);
      setSolveError(null);
      setSolving(false);
      refined(false);
      return;
    }
    const hit = engine.cached(req);
    const h = setTimeout(async () => {
      if (!hit) setSolving(true);
      try {
        const t0 = performance.now();
        const s =
          hit ??
          (await engine.run(req, {
            instant: instantPlan.on(),
            ...(schedRef.current && { start: startPlan(schedRef.current) }),
            onFirst: (first) => {
              if (seq !== solveSeq.current) return;
              profReport("replan: instant plan", { "first plan": performance.now() - t0, "since edit": profMarks.edit ? performance.now() - profMarks.edit : 0 });
              profMarks.sched = performance.now();
              setSched((prev) => shareSchedule(prev, first));
              setSolving(false);
              refined(true);
            },
          }));
        if (seq !== solveSeq.current) return;
        profReport(hit ? "replan (cached)" : "replan", {
          "replan total": performance.now() - t0,
          "since edit": profMarks.edit ? performance.now() - profMarks.edit : 0,
          ...Object.fromEntries(Object.entries(engine.takeProf()).map(([k, v]) => [`worker: ${k}`, v])),
        });
        profMarks.sched = performance.now();
        setSched((prev) => shareSchedule(prev, s));
        planned.current = s.status === "failed" ? null : { inputs, log: viewedLog, rest, sched: s };
        shown.current.remember(inputs, viewedLog, s);
        setSolveError(null);
        refined(false);
        // Accept pressed while it refined: as pressed when the solver kept that plan, else this one from the same day
        const pend = pendingAccept.current;
        pendingAccept.current = [];
        if (pend.length) recordRef.current?.(pend.map(({ entry, shown: was }) => (was && was === schedRef.current && s.solverStatus.startsWith("Instant") ? entry : entry.kind === "accept" ? acceptEntry(s, entry.from) : entry)));
      } catch (e) {
        if (seq !== solveSeq.current || (e as Error).message === "cancelled") return;
        setSolveError((e as Error).message);
      } finally {
        if (seq === solveSeq.current) {
          setSolving(false);
          refined(false);
        }
      }
    }, hit ? 0 : 150);
    return () => clearTimeout(h);
  }, [inputs, viewedLog, archived, engine, nonce]);

  // profiling: an edit's cost up to the end of the render it causes, and a new schedule's render (prof.ts)
  const update = useCallback<Update>((mutator, coalesceKey, back) => {
    restoring.current = false;
    backTo.current = back ?? null;
    profMarks.edit = performance.now();
    setTree((t) => {
      if (!t) return t;
      const t0 = performance.now();
      const prev = H.headNode(t).inputs;
      // the edit is made on the plan as read, and put back as stored (a rolling end doesn't change)
      // and on what's shown of it: archived work goes back in as it was
      const edited = editResolved(prev, todayISO(), editLive(archivedIds(prev, branchLog(t, logRef.current), todayISO()), mutator));
      // the edited draft shares every part that didn't change with the last version, so views
      // reading an unchanged part (a task, the events) get the same object and can skip work
      const next = shareEqual(prev, edited);
      // nothing changed (Tab on a task that can't nest, a field set to what it was): no empty version to undo
      if (next === prev) return t;
      const out = H.commit(t, next, { coalesceKey });
      if (profOn()) profMarks.commit = performance.now() - t0;
      return out;
    });
  }, []);
  useEffect(() => {
    if (!profMarks.edit || !profOn()) return;
    profReport("edit", { "commit (clone + version)": profMarks.commit, "edit -> rendered": performance.now() - profMarks.edit });
  }, [tree]);
  useEffect(() => {
    if (sched && profOn()) profReport("schedule rendered", { "setSched -> rendered": performance.now() - profMarks.sched });
  }, [sched]);

  // what can be taken off, checked by the solver once the plan on screen is final (core/free-check.ts)
  const plannedLog = useMemo(() => (archived ? logWithoutArchived(viewedLog, archived) : viewedLog), [viewedLog, archived]);
  const free = useFreeCheck({ inputs, log: plannedLog, sched, ready: !solving && !refining && !solveError, today, planId, coarse: farDays });

  /** Adds entries to the log (a check-in, a tick, a removal). Never a version. */
  const record = useCallback<RecordLog>(
    (given, opts) => {
      restoring.current = false;
      // Accept while the solver refines the plan on screen: wait for the final plan
      const held = refiningRef.current && given.some((e) => e.kind === "accept");
      if (held) pendingAccept.current.push(...given.filter((e) => e.kind === "accept").map((entry) => ({ entry, shown: schedRef.current })));
      const raw = held ? given.filter((e) => e.kind !== "accept") : given;
      if (!raw.length) return;
      // an accepted plan belongs to the branch it was accepted on
      const t = treeRef.current;
      const entries = raw.map((e) => (e.kind === "accept" && !e.branch && t ? { ...e, branch: H.viewBranchId(t) } : e));
      setLog((l) => {
        if (opts?.coalesce && entries.length === 1 && entries[0].kind === "checkin") {
          const e = entries[0];
          const last = l[l.length - 1];
          if (last?.kind === "checkin" && last.workId === e.workId && last.date === e.date && last.block === e.block && e.at - last.at < H.COALESCE_MS)
            return [...l.slice(0, -1), e];
        }
        return [...l, ...entries];
      });
    },
    [],
  );
  useEffect(() => {
    recordRef.current = record;
  }, [record]);
  /** Replaces the whole plan: a new tree and its log (import, new plan). */
  const replacePlan = useCallback((t: H.VersionTree, l: LogEntry[] = []) => {
    restoring.current = false;
    // one step: Undo brings the plan before back
    if (treeRef.current) wholeFrom.current = { tree: treeRef.current, log: logRef.current };
    setTree(t);
    setLog(l);
  }, []);

  const act = useCallback((fn: (t: H.VersionTree) => H.VersionTree) => {
    profMarks.edit = performance.now();
    setTree((t) => {
      if (!t) return t;
      const next = fn(t);
      if (next.head === t.head) return next;
      // undo, redo or a branch onto a damaged older version (read lazily: plan-file.ts) stays put
      try {
        void H.headNode(next).inputs;
        return next;
      } catch (e) {
        console.warn(e);
        return t;
      }
    });
  }, []);

  /** The plan as it is now (for sync, which runs outside renders). */
  const current = useCallback((): PlanFile | null => (treeRef.current ? { tree: treeRef.current, log: logRef.current } : null), []);
  /** Changes tree and log together from the plan as it is now (sync's incoming changes); null: no change. */
  const applyIncoming = useCallback((fn: (f: PlanFile) => PlanFile | null) => {
    restoring.current = false;
    const t = treeRef.current;
    if (!t) return;
    const next = fn({ tree: t, log: logRef.current });
    if (!next) return;
    outside(next.tree, next.log);
    treeRef.current = next.tree;
    logRef.current = next.log;
    setTree(next.tree);
    setLog(next.log);
  }, []);

  // ---- one undo for everything the user does (core/undo.ts) ----
  const steps = useRef<Steps>({ undo: [], redo: [], open: false });
  // log entries added again by undo: which copy stands for which (core/undo.ts)
  const copies = useRef(new Map<string, string>());
  // how many steps each way (for the menus): state, as refs aren't read while rendering
  const [stepCount, setStepCount] = useState({ undo: 0, redo: 0 });
  const counted = () => setStepCount({ undo: steps.current.undo.length, redo: steps.current.redo.length });
  const prevState = useRef<{ tree: H.VersionTree; log: LogEntry[] } | null>(null);
  useEffect(() => {
    if (!tree) return;
    const prev = prevState.current;
    prevState.current = { tree, log };
    if (!prev) return;
    const whole = wholeFrom.current;
    wholeFrom.current = null;
    const next = recordStep(steps.current, prev, { tree, log }, notMine.current, whole);
    if (!next) return;
    steps.current = next;
    setTimeout(() => {
      steps.current.open = false;
    }, 0);
    counted();
  }, [tree, log]);

  /** Applies a step one way (undo: after → before) and returns it for the other stack. */
  const applyStep = useCallback((s: Step, back: boolean): Step => {
    const inverse = invertLog(logRef.current, s.log, copies.current);
    for (const e of inverse) notMine.current.ids.add(e.id);
    if (s.whole) {
      const to = back ? s.whole.before : s.whole.after;
      notMine.current.trees.add(to.tree);
      for (const e of to.log) notMine.current.ids.add(e.id);
      setTree(to.tree);
      setLog(to.log);
      return { ...s, log: [] };
    }
    if (s.tree) {
      const { before, after } = s.tree;
      setTree((t) => {
        if (!t) return t;
        const n = back ? moveRefs(t, after, before) : moveRefs(t, before, after);
        notMine.current.trees.add(n);
        return n;
      });
    }
    if (inverse.length) setLog((l) => [...l, ...inverse]);
    return { ...s, log: inverse };
  }, []);

  const undo = useCallback(() => {
    restoring.current = true;
    const st = steps.current;
    const s = st.undo.pop();
    // nothing done in this session: the plan's earlier versions, as before
    if (!s) return act((t) => {
      const n = H.undo(t);
      notMine.current.trees.add(n);
      return n;
    });
    st.redo.push(applyStep(s, true));
    st.open = false;
    counted();
  }, [act, applyStep]);
  const redo = useCallback(() => {
    restoring.current = true;
    const st = steps.current;
    const s = st.redo.pop();
    if (!s) return act((t) => {
      const n = H.redo(t);
      notMine.current.trees.add(n);
      return n;
    });
    st.undo.push(applyStep(s, false));
    st.open = false;
    counted();
  }, [act, applyStep]);
  const canUndo = stepCount.undo > 0 || (!!tree && H.canUndo(tree));
  const canRedo = stepCount.redo > 0 || (!!tree && stepCount.undo === 0 && H.canRedo(tree));

  // keyboard: undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y unless changed; not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      // a modal (calendar editor, tutorial) owns the keyboard; don't change the plan underneath it
      if (document.querySelector('[role="dialog"][aria-modal="true"], [data-slot="dialog-content"]')) return;
      // the keys are the keymap's (keymap.ts), changed in Keyboard shortcuts
      const id = actionOf(e, "global");
      if (id === "undo") {
        e.preventDefault();
        undo();
      } else if (id === "redo") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const resolve = useCallback(() => {
    restoring.current = false;
    setNonce((n) => n + 1);
  }, []);

  // profiling only (scripts/profile-app.mjs): scripted edits, and the plan and log as they are, set when __shedProf was on before load
  useEffect(() => {
    if (profOn()) (globalThis as { __shedPlanner?: unknown }).__shedPlanner = { update, act, record, sched, solving, refining, log };
  }, [update, act, record, sched, solving, refining, log]);
  useEffect(() => {
    schedRef.current = sched;
  }, [sched]);

  return { tree, log: viewedLog, fullLog: log, storage, damaged, inputs, allInputs, archived, sched, free, solving, refining, solveError, update, act, record, replacePlan, resolve, current, applyIncoming, undo, redo, canUndo, canRedo };
}

const farDays = (p: PlanInput) => coarseFor(p, todayISO());

/** Today's date, checked every minute: a rolling end moves with it. "" while prerendering, when no plan is loaded. */
function useToday() {
  return useSyncExternalStore(everyMinute, () => todayISO(), () => "");
}
function everyMinute(changed: () => void) {
  const every = setInterval(changed, 60_000);
  return () => clearInterval(every);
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

function markOutside(n: NotMine, t: H.VersionTree, l: LogEntry[]) {
  n.trees.add(t);
  for (const e of l) n.ids.add(e.id);
}

function nextMonday(): string {
  const t = todayISO();
  const wd = (new Date(t + "T00:00:00Z").getUTCDay() + 6) % 7;
  const d = new Date(t + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + ((7 - wd) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * On a phone (narrow screen) the solver stops sooner and accepts a slightly
 * looser plan (TODO P6): a good plan in a few seconds beats a proven-best one
 * after a long wait. The status says when it stopped early. Not in the desktop app, whose window can be
 * as narrow: its "shed" engine starts from the last plan, and within a relative gap that plan can come
 * straight back, with no time for a new task (planning/warm-start.md, Correctness).
 */
export function solveOptions() {
  if (typeof window === "undefined" || inDesktopApp() || window.innerWidth >= 768) return undefined;
  return { timeLimitSec: 4, mipRelGap: 0.03 };
}
