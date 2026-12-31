"use client";

import { useEffect, useState } from "react";
import { profMarks, profOn, profReport } from "@/core/prof";
import { sessionHost } from "@/lib/session-host";
import { actionOf } from "@/logic/keymap";
import { createSession } from "@/logic/session";
import { undoFix } from "@/logic/timer-fix";

/**
 * The session (logic/session.ts) for React: made once, started with the page, and its view kept as state. State, not an
 * outside store, so a change to the plan and one to a component's own state in the same click are drawn together, with
 * the priority React gives that click.
 */
export function usePlanner() {
  const [session] = useState(() => createSession(sessionHost()));
  const [view, setView] = useState(session.view);
  useEffect(() => {
    const stopListening = session.subscribe(() => setView(() => session.view()));
    const stop = session.start();
    return () => {
      stopListening();
      stop();
    };
  }, [session]);

  // keyboard: undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y unless changed; not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      // a modal (calendar editor, tutorial) owns the keyboard; don't change the plan underneath it
      if (document.querySelector('[role="dialog"][aria-modal="true"], [data-slot="dialog-content"]')) return;
      // the keys are the keymap's (logic/keymap.ts), changed in Keyboard shortcuts
      const id = actionOf(e, "global");
      if (id !== "undo" && id !== "redo") return;
      e.preventDefault();
      // (the timer set right, when that is the last thing done)
      if (id === "undo" && undoFix(session.view())) return;
      session[id]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  // profiling only (scripts/profile-app.mjs): what an edit and a new schedule cost up to the screen, scripted edits, and
  // the plan and log as they are, set when __shedProf was on before load
  const { tree, fullLog: log, sched, solving, refining } = view;
  useEffect(() => {
    if (!profMarks.edit || !profOn()) return;
    profReport("edit", { "commit (clone + version)": profMarks.commit, "edit -> rendered": performance.now() - profMarks.edit });
  }, [tree]);
  useEffect(() => {
    if (sched && profOn()) profReport("schedule rendered", { "setSched -> rendered": performance.now() - profMarks.sched });
  }, [sched]);
  const { update, act, record, replacePlan, resolve, current, applyIncoming, undo, redo } = session;
  useEffect(() => {
    if (profOn()) (globalThis as { __shedPlanner?: unknown }).__shedPlanner = { update, act, record, sched, solving, refining, log };
  }, [update, act, record, sched, solving, refining, log]);

  return { ...view, update, act, record, replacePlan, resolve, current, applyIncoming, undo, redo };
}
