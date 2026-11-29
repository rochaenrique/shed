"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { todayISO } from "@/core/dates";
import { studentExample } from "@/core/examples";
import * as H from "@/core/history";
import { schedule as runSchedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { loadLastTree, saveTree } from "@/lib/db";
import { createWorkerSolver } from "@/lib/solver-worker-client";

export type Mutator = (draft: PlanInput) => PlanInput | void;

/**
 * Owns the version tree, persistence and (re)solving. The UI only ever calls
 * `update(mutator, coalesceKey?)`; every update is a commit in the tree and
 * triggers a debounced solve of the new HEAD.
 */
export function usePlanner() {
  const [tree, setTree] = useState<H.VersionTree | null>(null);
  const [sched, setSched] = useState<Schedule | null>(null);
  const [solving, setSolving] = useState(false);
  const [solveError, setSolveError] = useState<string | null>(null);
  const solver = useMemo(() => (typeof window === "undefined" ? null : createWorkerSolver()), []);
  const solveSeq = useRef(0);

  // load once
  useEffect(() => {
    let alive = true;
    loadLastTree()
      .catch(() => null)
      .then((t) => alive && setTree(t ?? H.createTree(studentExample(nextMonday()))));
    return () => {
      alive = false;
    };
  }, []);

  // persist (debounced)
  useEffect(() => {
    if (!tree) return;
    const h = setTimeout(() => void saveTree(tree).catch((e) => console.error("save failed", e)), 300);
    return () => clearTimeout(h);
  }, [tree]);

  const inputs = tree ? H.headNode(tree).inputs : null;

  // solve HEAD (debounced; superseded solves are cancelled)
  useEffect(() => {
    if (!inputs || !solver) return;
    const seq = ++solveSeq.current;
    const h = setTimeout(async () => {
      solver.cancelAll();
      setSolving(true);
      try {
        const s = await runSchedule(inputs, solver);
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
  }, [inputs, solver]);

  const update = useCallback((mutator: Mutator, coalesceKey?: string) => {
    setTree((t) => {
      if (!t) return t;
      const draft = structuredClone(H.headNode(t).inputs);
      const next = mutator(draft) ?? draft;
      return H.commit(t, next, { coalesceKey });
    });
  }, []);

  const act = useCallback((fn: (t: H.VersionTree) => H.VersionTree) => setTree((t) => (t ? fn(t) : t)), []);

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

  return { tree, inputs, sched, solving, solveError, update, act, replaceTree: setTree };
}

function nextMonday(): string {
  const t = todayISO();
  const wd = (new Date(t + "T00:00:00Z").getUTCDay() + 6) % 7;
  const d = new Date(t + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + ((7 - wd) % 7));
  return d.toISOString().slice(0, 10);
}
