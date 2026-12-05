"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { branchLog } from "@/core/branches";
import { todayISO } from "@/core/dates";
import { studentExample } from "@/core/examples";
import * as H from "@/core/history";
import { schedule as runSchedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import { getPlanStore, mergeOutside, type PlanStore } from "@/lib/plan-store";
import { createWorkerSolver } from "@/lib/solver-worker-client";

export type Mutator = (draft: PlanInput) => PlanInput | void;
/** Adds log entries. `coalesce`: a check-in replaces the previous one for the same block if that was just made (typing). */
export type RecordLog = (entries: LogEntry[], opts?: { coalesce?: boolean }) => void;

/**
 * Owns the version tree, persistence and (re)solving. The UI only ever calls
 * `update(mutator, coalesceKey?)`; every update is a commit in the tree and
 * triggers a debounced solve of the new HEAD.
 */
export function usePlanner() {
  const [tree, setTree] = useState<H.VersionTree | null>(null);
  // the plan's log: check-ins, done marks, ticks (log.ts). Not versioned; undo never touches it.
  const [log, setLog] = useState<LogEntry[]>([]);
  const [sched, setSched] = useState<Schedule | null>(null);
  const [solving, setSolving] = useState(false);
  const [solveError, setSolveError] = useState<string | null>(null);
  const solver = useMemo(() => (typeof window === "undefined" ? null : createWorkerSolver()), []);
  const solveSeq = useRef(0);
  // bumped by "Re-plan from now": solve again with the current time
  const [nonce, setNonce] = useState(0);

  // where plans are kept: IndexedDB in a browser, files in the desktop app (plan-store.ts)
  const [storage, setStorage] = useState<{ kind: PlanStore["kind"]; where?: string; fresh: boolean } | null>(null);

  // load once
  useEffect(() => {
    let alive = true;
    getPlanStore()
      .then(async (store) => {
        const f = await store.load().catch((e) => (console.error("load failed", e), null));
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

  // persist (debounced)
  useEffect(() => {
    if (!tree) return;
    const h = setTimeout(
      () =>
        void getPlanStore()
          .then((s) => s.save({ tree, log }))
          .then((merged) => {
            // the file had an edit from outside: the app now has both (saved already)
            if (merged) {
              setTree(merged.tree);
              setLog(merged.log);
            }
          })
          .catch((e) => console.error("save failed", e)),
      300,
    );
    return () => clearTimeout(h);
  }, [tree, log]);
  const treeRef = useRef(tree);
  useEffect(() => {
    treeRef.current = tree;
  }, [tree]);
  const logRef = useRef(log);
  useEffect(() => {
    logRef.current = log;
  }, [log]);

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

  const inputs = tree ? H.headNode(tree).inputs : null;
  // what the app reads: the shared log with this branch's accepted plan only
  const viewedLog = useMemo(() => (tree ? branchLog(tree, log) : log), [tree, log]);

  // solve HEAD (debounced; superseded solves are cancelled)
  useEffect(() => {
    if (!inputs || !solver) return;
    const seq = ++solveSeq.current;
    const h = setTimeout(async () => {
      solver.cancelAll();
      setSolving(true);
      try {
        const t = new Date();
        const s = await runSchedule(inputs, solver, viewedLog, { now: { date: todayISO(), minute: t.getHours() * 60 + t.getMinutes() }, solve: solveOptions() });
        if (seq !== solveSeq.current) return;
        setSched(s);
        setSolveError(null);
      } catch (e) {
        if (seq !== solveSeq.current || (e as Error).message === "cancelled") return;
        setSolveError((e as Error).message);
      } finally {
        if (seq === solveSeq.current) setSolving(false);
      }
    }, 150);
    return () => clearTimeout(h);
  }, [inputs, viewedLog, solver, nonce]);

  const update = useCallback((mutator: Mutator, coalesceKey?: string) => {
    setTree((t) => {
      if (!t) return t;
      const draft = structuredClone(H.headNode(t).inputs);
      const next = mutator(draft) ?? draft;
      return H.commit(t, next, { coalesceKey });
    });
  }, []);

  /** Adds entries to the log (a check-in, a tick, a removal). Never a version. */
  const record = useCallback<RecordLog>(
    (raw, opts) => {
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
  /** Replaces the whole plan: a new tree and its log (import, new plan). */
  const replacePlan = useCallback((t: H.VersionTree, l: LogEntry[] = []) => {
    setTree(t);
    setLog(l);
  }, []);

  const act = useCallback((fn: (t: H.VersionTree) => H.VersionTree) => setTree((t) => (t ? fn(t) : t)), []);

  /** The plan as it is now (for sync, which runs outside renders). */
  const current = useCallback((): PlanFile | null => (treeRef.current ? { tree: treeRef.current, log: logRef.current } : null), []);
  /** Changes tree and log together from the plan as it is now (sync's incoming changes); null: no change. */
  const applyIncoming = useCallback((fn: (f: PlanFile) => PlanFile | null) => {
    const t = treeRef.current;
    if (!t) return;
    const next = fn({ tree: t, log: logRef.current });
    if (!next) return;
    treeRef.current = next.tree;
    logRef.current = next.log;
    setTree(next.tree);
    setLog(next.log);
  }, []);

  // keyboard: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo (not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      // a modal (calendar editor, tutorial) owns the keyboard; don't change the plan underneath it
      if (document.querySelector('[role="dialog"][aria-modal="true"], [data-slot="dialog-content"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        act(H.undo);
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        act(H.redo);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act]);

  const resolve = useCallback(() => setNonce((n) => n + 1), []);

  return { tree, log: viewedLog, fullLog: log, storage, inputs, sched, solving, solveError, update, act, record, replacePlan, resolve, current, applyIncoming };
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
 * after a long wait. The status says when it stopped early.
 */
function solveOptions() {
  if (typeof window === "undefined" || window.innerWidth >= 768) return undefined;
  return { timeLimitSec: 4, mipRelGap: 0.03 };
}
