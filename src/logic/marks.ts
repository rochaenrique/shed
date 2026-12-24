import { marksOf, sameTarget, scopesOf, stepMark, targetFor, type MarkedBlock, type Marks, type MarkTarget, type ScopeKey } from "@/core/block-marks";
import { todayISO, type ISODate } from "@/core/dates";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createListeners } from "./device";
import { selectedTask, selectTask } from "./selection";
import { marksFollow } from "./switches";

/**
 * "Show every block of a task" (core/block-marks.ts): one marking for the whole app. The views that draw blocks
 * (Today, Week, Timeline, Calendar) outline the target's and fade the rest; the bar over the status bar (mark-bar.tsx)
 * says what is shown. It is not the selection: it stays while other tasks are selected, unless it follows (switches.ts).
 */

interface State {
  target: MarkTarget | null;
  /** the task it was asked on: what "every repeat" or "whole project" can go back to */
  from: string | null;
  /** the block next / previous went to; `n` is new each time */
  go: MarkGo | null;
}
export interface MarkGo extends MarkedBlock {
  n: number;
}
const OFF: State = { target: null, from: null, go: null };
let state: State = OFF;
const { subscribe, changed } = createListeners();
/** What is marked, the block gone to, or the block picked while something is marked, changed. */
export const onMarksChange = subscribe;
const set = (next: State) => {
  state = next;
  changed();
};

export const markTarget = () => state.target;
export const markFrom = () => state.from;
export const markGo = () => state.go;
export function setMarks(target: MarkTarget | null, from: string | null = target && target.kind !== "event" ? target.id : null) {
  if (!target) {
    if (state !== OFF) set(OFF);
  } else if (!sameTarget(target, state.target) || from !== state.from) set({ target: sameTarget(target, state.target) ? state.target : target, from, go: null });
}

/** The marked blocks of the plan a view shows; null while nothing is marked (then nothing is worked out). */
export const marksIn = (inputs: PlanInput, sched: Schedule | null, target: MarkTarget | null): Marks | null => (target && sched ? marksOf(inputs, sched, target) : null);

// ---- next / previous

/** `parts`: the planned blocks, when the one picked stands for several back-to-back ones. */
export type PickedBlock = MarkedBlock & { parts?: { start: number; end: number }[] };
/** The block picked last in a view: next / previous go on from it while its task is the selected one. */
let picked: PickedBlock | null = null;
export const pickedBlock = () => (picked && picked.workId === selectedTask() ? picked : null);
let follower: ((b: PickedBlock) => void) | null = null;
/** The planner: an open Selection goes to the block picked. */
export const onPickBlock = (f: ((b: PickedBlock) => void) | null) => void (follower = f);
/** `clicked`: pressed, not only given the focus back (a closing palette does that, and what it opened stays in Selection). */
export function noteBlock(b: PickedBlock, clicked = false) {
  const same = picked && picked.workId === b.workId && picked.date === b.date && picked.start === b.start;
  picked = b;
  if (!same || clicked) follower?.(b);
  // the bar says which one it is
  if (!same && state.target) changed();
}
/** Today went to another day: a block picked on the one before is out of sight, so commands leave it alone. */
export function leaveBlock(shown: ISODate) {
  if (picked && picked.date !== shown) picked = null;
}
/** the block next / previous go on from, for the bar */
export const lastPicked = () => picked;

/** The task next / previous selected themselves: a marking that follows the selection doesn't leave for it. */
let going: string | null = null;
export function takeWentTo() {
  const id = going;
  going = null;
  return id;
}

const nowAt = (): { date: ISODate; start: number } => {
  const d = new Date();
  return { date: todayISO(), start: d.getHours() * 60 + d.getMinutes() };
};
let asked = 0;
/** To the next marked block, or the one before: the views showing go to it, and it's picked. False at the end. */
export function goToMark(marks: Marks, dir: 1 | -1): boolean {
  const to = stepMark(marks.stops, pickedBlock() ?? nowAt(), dir);
  if (!to) return false;
  going = to.workId;
  picked = to;
  follower?.(to);
  set({ ...state, go: { ...to, n: ++asked } });
  selectTask(to.workId);
  return true;
}
/** Whether there is one that way from the block picked, else from now (the bar's buttons). */
export const hasMark = (marks: Marks, dir: 1 | -1, from: MarkedBlock | null) => !!stepMark(marks.stops, from ?? nowAt(), dir);

// ---- the commands (commands.ts, "marks-…")

const SCOPE_COMMANDS: Record<string, ScopeKey> = { "marks-parts": "parts", "marks-series": "series", "marks-event": "event", "marks-project": "project" };

/** Carries out a "marks-…" command. `selected`: the task it is on; `ask`: say that none is selected; `show`: a view with blocks. */
export function runMarks(id: string, o: { inputs: PlanInput; sched: Schedule | null; selected: string | null; given: string | null; ask: () => void; show: () => void }) {
  const { inputs, sched } = o;
  if (id === "marks-off") return setMarks(null);
  if (id === "marks-follow-on" || id === "marks-follow-off") return marksFollow.set(id === "marks-follow-on");
  if (id === "marks-next" || id === "marks-prev") {
    if (!state.target) {
      if (!o.selected) return o.ask();
      setMarks(targetFor(inputs, sched, o.selected), o.selected);
    }
    if (!sched) return;
    o.show();
    return void goToMark(marksOf(inputs, sched, state.target!), id === "marks-next" ? 1 : -1);
  }
  const on = o.given ?? o.selected ?? (id === "marks-task" ? null : state.from);
  if (!on) return state.target ? setMarks(null) : o.ask();
  const scopes = scopesOf(inputs, sched, on);
  // what this task has none of (a project, repeats): the task itself
  const target = (scopes.find((s) => s.key === SCOPE_COMMANDS[id]) ?? scopes[0]).target;
  // again turns it off; on another task it shows that one's
  setMarks(sameTarget(target, state.target) ? null : target, on);
}
