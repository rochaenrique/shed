import { todayISO } from "@/core/dates";
import { toClock } from "@/core/events";
import { generatedWork } from "@/core/generate";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { blockToDo, fillFor, focusedMinutes, newRun, pauseRun, quarterHours, reshapeRun, runState, runTarget, skipPeriod, stopRun, type PomodoroRun } from "@/core/pomodoro";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { draftKey, pomodoroAsked, pomodoroDraft, pomodoroRun, pomodoroWay, setPomodoroAsked, setPomodoroNotify, setPomodoroRun, setPomodoroWay, type Asked } from "@/lib/pomodoro";
import { blockStands, blockStatus, checkinBlock, type Block } from "./block-actions";
import { uid } from "./fields";
import type { Mutator, RecordLog } from "@/logic/session";

/** What the pomodoro commands need of the planner, read when one runs: the planner itself doesn't follow the run. */
export interface PomodoroCtx {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  record: RecordLog;
  update: (m: Mutator, key?: string) => void;
  resolve: () => void;
  name: (workId: string) => string;
  /** the task the command is on: the one named with it, else the selection */
  target: string | null;
  /** the block picked with that task, in any view */
  picked?: Block;
  /** bring the Pomodoro view into sight */
  show: () => void;
  /** a line that says why nothing happened */
  say?: (text: string) => void;
}

/** Whether a task is in the plan: its own, or one a repeat or an event makes. */
export const inPlan = (inputs: PlanInput, sched: Schedule | null, id: string) => inputs.work.some((w) => w.id === id) || !!sched?.buckets.some((b) => b.id === id) || generatedWork(inputs).some((w) => w.id === id);

const minuteNow = () => {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
};

/** The pomodoro commands (commands.ts), the same from the view's buttons, the palette, the menus and keys. */
export function runPomodoro(id: string, ctx: PomodoroCtx) {
  const today = todayISO();
  const now = Date.now();
  const run = pomodoroRun();
  const targetOf = (r: PomodoroRun) => runTarget(r, ctx.sched, viewLog(ctx.log), today, inPlan(ctx.inputs, ctx.sched, r.workId));
  /** time focused and neither logged nor let go: no other run may take its place */
  const unsettled = (r: PomodoroRun) => focusedMinutes(runState(r, now)) >= 1 && ["block", "time"].includes(targetOf(r).kind);
  const live = !!run && runState(run, now).phase !== "over";

  const start = (a: Asked, log = ctx.log) => {
    const v = viewLog(log);
    const fill = fillFor(ctx.inputs, ctx.sched, v, a.workId, today, minuteNow(), a.block);
    setPomodoroAsked(null);
    setPomodoroRun(newRun({ id: uid(), workId: a.workId, name: a.name, fill, minutes: pomodoroDraft(draftKey(a.workId, fill.block)), way: pomodoroWay(), today, minute: minuteNow(), now }));
  };
  const begin = (a: Asked) => {
    ctx.show();
    // the same task's is going: that's the one
    if (run && live && run.workId === a.workId) return;
    if (run && unsettled(run)) setPomodoroAsked(a);
    else start(a);
  };
  /** The run was settled: the one asked for meanwhile starts. */
  const onward = (log?: LogEntry[]) => {
    const a = pomodoroAsked();
    if (a) start(a, log);
  };

  if (id === "pomodoro-start") {
    if (!ctx.target) return ctx.show();
    // its block, when one was picked with it and it can still be done
    const b = ctx.picked;
    const usable = b && b.date >= today && !blockStatus(ctx.log, ctx.target, b) && blockStands(ctx.sched, ctx.log, ctx.target, b);
    begin({ workId: ctx.target, name: ctx.name(ctx.target), ...(usable && { block: b }) });
  } else if (id === "pomodoro-now") {
    const b = blockToDo(ctx.sched, viewLog(ctx.log), today, minuteNow());
    if (b) begin({ ...b, name: ctx.name(b.workId) });
    else ctx.show();
  } else if (id === "pomodoro-keep") setPomodoroAsked(null);
  else if (id === "pomodoro-notify-on" || id === "pomodoro-notify-off") {
    setPomodoroNotify(id === "pomodoro-notify-on");
    // the browser may say no: the view says so
    ctx.show();
  } else if (id === "pomodoro-length") {
    ctx.show();
    // after the palette, which gives the focus back as it closes
    setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>("[data-pomodoro-length] input");
      el?.focus();
      el?.select();
    }, 200);
  } else if (id === "pomodoro-split" || id === "pomodoro-whole") {
    const way = id === "pomodoro-whole" ? "whole" : "split";
    setPomodoroWay(way);
    if (run && live && run.way !== way) setPomodoroRun(reshapeRun(run, now, { way }));
  } else if (!run || (!live && targetOf(run).kind === "logged")) {
    ctx.say?.("No pomodoro is going. “Pomodoro for this” starts one.");
  } else if (id === "pomodoro-pause" || id === "pomodoro-skip" || id === "pomodoro-stop") {
    if (!live) return ctx.show();
    const next = id === "pomodoro-pause" ? pauseRun(run, now) : id === "pomodoro-skip" ? skipPeriod(run, now) : stopRun(run, now);
    const over = runState(next, now).phase === "over";
    // under a minute of focus is nothing to ask about
    setPomodoroRun(over && focusedMinutes(runState(next, now)) < 1 ? null : next);
    if (!over) return;
    if (unsettled(next)) ctx.show();
    else onward();
  } else if (id === "pomodoro-discard") {
    if (live) return ctx.say?.("The pomodoro is still going: stop it first.");
    setPomodoroRun(null);
    onward();
  } else if (id === "pomodoro-done" || id === "pomodoro-partly") {
    const to = targetOf(run);
    if (to.kind !== "block" && to.kind !== "time") return ctx.say?.(to.kind === "already" ? `“${run.name}” is checked in already: nothing is logged twice.` : `“${run.name}” isn't in the plan any more.`);
    const over = stopRun(run, now);
    const minutes = run.logMinutes ?? focusedMinutes(runState(over, now));
    const hours = quarterHours(minutes);
    if (hours <= 0) return ctx.say?.("Under 8 minutes rounds to nothing in the log.");
    const outcome = id === "pomodoro-done" ? "done" : "partial";
    const made: LogEntry[] = [];
    const record: RecordLog = (e) => (made.push(...e), ctx.record(e));
    if (to.kind === "block") checkinBlock({ ...ctx, record }, run.workId, to.block, hours, outcome);
    // no block of it there: time outside the plan, as Today's Log time
    else record([entry({ kind: "checkin", workId: run.workId, date: to.date, hours, block: toClock(to.start), outcome })]);
    const at = to.kind === "block" ? { date: to.block.date, block: toClock(to.block.start) } : { date: to.date, block: toClock(to.start) };
    setPomodoroRun({ ...over, logged: { ...at, minutes: hours * 60 } });
    onward([...ctx.log, ...made]);
  }
}
