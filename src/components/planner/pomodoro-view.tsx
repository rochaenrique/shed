"use client";

import { Check, Pause, Play, SkipForward, Square, Timer } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatShort } from "@/core/dates";
import { toClock } from "@/core/events";
import { viewLog, type LogEntry } from "@/core/log";
import { blockToDo, fillFor, focusedMinutes, quarterHours, reshapeRun, runState, runTarget, splitMinutes, type PomodoroRun, type RunPeriod, type RunState, type RunTarget, type Way } from "@/core/pomodoro";
import { fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { notify } from "@/lib/notify";
import { claimSwitch, pomodoroNotifyOn, useNotifyBlocked, usePomodoroAsked, usePomodoroDraft, usePomodoroNotify, usePomodoroRun, usePomodoroWay, useRunState } from "@/lib/pomodoro";
import { draftKey, setPomodoroDraft, setPomodoroRun } from "@/logic/pomodoro";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { DurationField } from "./fields";
import { inPlan } from "@/logic/pomodoro-commands";
import { useRoving } from "./roving";
import { TaskName, taskInfoLookup, type TaskInfo } from "./task-name";
import { useNow, useToday } from "./use-now";

const MIN = 60_000;
/** A length in ms as whole minutes. */
const mins = (ms: number) => fmtMin(Math.max(1, Math.round(ms / MIN)));
/** "19:59", "1:04:10" */
function clockLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
/** A moment as the clock says it, to the nearest minute. */
const clockAt = (t: number) => {
  const d = new Date(Math.round(t / MIN) * MIN);
  return toClock(d.getHours() * 60 + d.getMinutes());
};
const KIND = { focus: "Focus", rest: "Rest" } as const;

/**
 * Pomodoro (DESIGN.md §8.6): the focus and rest periods of a block ticking down, and what comes after; when they end, the
 * focused time to log, which is logged only when confirmed. Every button is a command (commands.ts, pomodoro-commands.ts).
 * Only what shows the clock renders each second.
 */
export function PomodoroView({ inputs, sched, log, onOpenTask }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; onOpenTask: (workId: string) => void }) {
  const run = usePomodoroRun();
  const info = taskInfoLookup(inputs, sched);
  const root = useRef<HTMLDivElement>(null);
  useRoving(root);
  return (
    <div ref={root} className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-4 p-3 text-sm @xl:p-4" data-testid="pomodoro-view">
      <h2 className="text-base font-semibold">Pomodoro</h2>
      {run ? <Run key={run.id} run={run} inputs={inputs} sched={sched} log={log} info={info} onOpenTask={onOpenTask} /> : <Ready inputs={inputs} sched={sched} log={log} info={info} onOpenTask={onOpenTask} />}
      <NotifySwitch />
    </div>
  );
}

type Part = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; info: (id: string, name?: string) => TaskInfo; onOpenTask: (workId: string) => void };

/** Nothing going: the block to do now, with its time filled in to change or start. */
function Ready({ inputs, sched, log, info, onOpenTask }: Part) {
  const minute = useNow();
  const today = useToday();
  const v = viewLog(log);
  const to = blockToDo(sched, v, today, minute);
  const fill = to && fillFor(inputs, sched, v, to.workId, today, minute, to.block);
  const key = to ? draftKey(to.workId, to.block) : "";
  const draft = usePomodoroDraft(key);
  const way = usePomodoroWay();
  if (!to || !fill)
    return (
      <section className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center text-muted-foreground" aria-label="No pomodoro">
        <Timer className="size-8 opacity-60" />
        <p>{sched ? "No block left today." : "Solving…"}</p>
        <p className="max-w-sm text-xs">Select a task in any view and use “Pomodoro for this”: its time is filled in, with rests where there&apos;s room for them.</p>
      </section>
    );
  const minutes = draft ?? fill.minutes;
  const on = to.block.start <= minute && minute < to.block.end;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-4" aria-label="Start a pomodoro">
      <div className="flex flex-col gap-1">
        <span className={cn("text-xs font-medium tracking-wide uppercase", on ? "text-emerald-300" : "text-muted-foreground")}>{on ? "Now" : to.block.start > minute ? "Next" : "Still open"}</span>
        <TaskName info={info(to.workId)} onOpen={() => onOpenTask(to.workId)} className="text-lg font-semibold" />
        <span className="text-xs text-muted-foreground tabular-nums">
          {toClock(to.block.start)}–{toClock(to.block.end)}
        </span>
      </div>
      <Strip periods={splitMinutes(minutes, way).map((p) => ({ kind: p.kind, ms: p.minutes * MIN, spent: 0, state: "ahead" }))} />
      <Shape oneFocus={splitMinutes(minutes).length === 1} minutes={minutes} min={1} way={way} onMinutes={(m) => setPomodoroDraft(key, m)} note={minutes === fill.minutes ? `Filled in: ${fill.text}.` : `Changed from ${fmtMin(fill.minutes)}: ${fill.text}.`} />
      <Button className="self-start" onClick={() => runCommand("pomodoro-now")}>
        <Play /> Start
      </Button>
    </section>
  );
}

/** How long, and with rests or in one go: before a run and while it goes. */
function Shape({ minutes, min, way, onMinutes, note, oneFocus }: { minutes: number; min: number; way: Way; onMinutes: (m: number) => void; note?: string; /** it is one focus alone */ oneFocus: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <span data-pomodoro-length>
          <DurationField unit="m" value={minutes} min={min} max={720} step={5} presets={[25, 45, 60, 90, 120]} onChange={(m) => m !== minutes && onMinutes(Math.round(m))} className="w-24" aria-label="How long, rests included" />
        </span>
        <div role="radiogroup" aria-label="Rests" className="flex rounded-md border border-border">
          {(["split", "whole"] as const).map((w) => (
            <button key={w} type="button" role="radio" aria-checked={way === w} onClick={() => runCommand(`pomodoro-${w}`)} className={cn("h-6 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring", way === w ? "bg-muted text-foreground" : "hover:text-foreground")}>
              {w === "split" ? "With rests" : "All in one go"}
            </button>
          ))}
        </div>
      </div>
      {note && <p>{note}</p>}
      {way === "split" && oneFocus && <p>Under 45m there&apos;s no rest.</p>}
    </div>
  );
}

function Run({ run, inputs, sched, log, info, onOpenTask }: Part & { run: PomodoroRun }) {
  const s = useRunState(run, "phase");
  const asked = usePomodoroAsked();
  const minute = useNow();
  const today = useToday();
  const to = runTarget(run, sched, viewLog(log), today, inPlan(inputs, sched, run.workId));
  const task = info(run.workId, run.name);
  const over = s.phase === "over";
  const total = Math.round(s.total / MIN);
  const spent = s.periods.reduce((a, p) => a + p.spent, 0) / MIN;
  // its block is over while the run goes on (paused, or made longer): it can be checked in now
  const blockOver = !over && to.kind === "block" && (to.block.date < today || to.block.end <= minute);
  const waiting = asked && (to.kind === "block" || to.kind === "time") && (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-100" role="status">
      <span className="min-w-0 flex-1 basis-48">{over ? `“${asked.name}” starts once this one is logged or let go.` : `Start “${asked.name}” instead? This one has ${fmtMin(focusedMinutes(s))} focused: stop it to log that first.`}</span>
      {!over && (
        <Button size="xs" variant="outline" onClick={() => runCommand("pomodoro-stop")}>
          <Square /> Stop this one
        </Button>
      )}
      <Button size="xs" variant="ghost" onClick={() => runCommand("pomodoro-keep")}>
        {over ? "Don't start it" : "Keep this one"}
      </Button>
    </div>
  );
  if (over)
    return to.kind === "block" || to.kind === "time" ? (
      <>
        {waiting}
        <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-4" aria-label="Pomodoro over">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium tracking-wide text-emerald-300 uppercase">{s.stopped ? "Stopped" : "Finished"}</span>
            <TaskName info={task} onOpen={() => onOpenTask(run.workId)} className="text-lg font-semibold" />
          </div>
          <Strip periods={s.periods} />
          <Offer run={run} state={s} to={to} today={today} />
        </section>
      </>
    ) : (
      <>
        <Settled run={run} state={s} to={to} />
        <Ready inputs={inputs} sched={sched} log={log} info={info} onOpenTask={onOpenTask} />
      </>
    );
  return (
    <>
      {waiting}
      <section className="flex flex-col items-center gap-4 @md:flex-row @md:items-center @md:gap-6" aria-label="Pomodoro going">
        <Ring run={run} name={task.base} />
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <TaskName info={task} onOpen={() => onOpenTask(run.workId)} className="text-lg font-semibold" />
          <After run={run} />
          <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Pomodoro">
            <Button size="sm" onClick={() => runCommand("pomodoro-pause")}>
              {s.paused ? <Play /> : <Pause />} {s.paused ? "Resume" : "Pause"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => runCommand("pomodoro-skip")} title={s.next ? `End this ${s.phase} now` : "End the pomodoro now"}>
              <SkipForward /> {s.next ? `Skip to ${s.next.kind}` : "Skip to the end"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => runCommand("pomodoro-stop")} title="End it here; the focused time is offered to log">
              <Square /> Stop
            </Button>
          </div>
        </div>
      </section>
      <LiveStrip run={run} />
      <Shape oneFocus={s.periods.length === 1} minutes={total} min={Math.min(720, Math.floor(spent) + 1)} way={run.way} onMinutes={(minutes) => setPomodoroRun(reshapeRun(run, Date.now(), { minutes }))} note={run.filled && !run.events.some((e) => e.kind === "periods" || e.kind === "skip") ? `Filled in: ${run.filled}.` : undefined} />
      {to.kind === "already" && <p className="text-xs text-muted-foreground">Its block is checked in already: this time won&apos;t be logged again.</p>}
      {to.kind === "gone" && <p className="text-xs text-amber-300">“{run.name}” isn&apos;t in the plan any more. Undo brings it back if you deleted it.</p>}
      {blockOver && focusedMinutes(s) >= 1 && (
        <section className="flex flex-col gap-3 rounded-xl border border-border/60 p-4" aria-label="Its block is over">
          <p>Its block ended at {toClock(to.block.end)}. Log it now, or go on.</p>
          <Offer run={run} state={s} to={to} today={today} />
        </section>
      )}
      {/* said once per period; the clock itself never announces */}
      <p role="status" className="sr-only">
        {s.paused ? "Paused" : `${KIND[s.phase as "focus" | "rest"]}, ${mins(s.periods[s.index].ms)}`}
      </p>
    </>
  );
}

const R = 44;
const AROUND = 2 * Math.PI * R;

/** The period on now, running out: a thick arc for focus, a thin one for rest. */
function Ring({ run, name }: { run: PomodoroRun; name: string }) {
  const s = useRunState(run, "clock");
  if (s.phase === "over") return null;
  const p = s.periods[s.index];
  const rest = s.phase === "rest";
  const part = p.ms ? s.left / p.ms : 0;
  const nth = s.periods.slice(0, s.index + 1).filter((x) => x.kind === s.phase).length;
  const of = s.periods.filter((x) => x.kind === s.phase).length;
  return (
    <div role="timer" aria-label={`${KIND[s.phase]} for ${name}${s.paused ? ", paused" : ""}: ${clockLeft(s.left)} left`} className="relative size-44 shrink-0 @md:size-48" data-phase={s.phase}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth={rest ? 2 : 6} className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          strokeWidth={rest ? 2 : 6}
          strokeDasharray={AROUND}
          strokeDashoffset={AROUND * (1 - part)}
          className={cn("motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000 motion-safe:ease-linear", rest ? "stroke-sky-300" : "stroke-emerald-400", s.paused && "opacity-50")}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5" aria-hidden>
        <span className={cn("text-xs font-medium tracking-wide uppercase", s.paused ? "text-amber-300" : rest ? "text-sky-300" : "text-emerald-300")}>{s.paused ? "Paused" : KIND[s.phase]}</span>
        <span className={cn("font-semibold tabular-nums", s.left >= 60 * MIN ? "text-2xl" : "text-4xl", s.paused && "text-muted-foreground")} data-testid="pomodoro-left">
          {clockLeft(s.left)}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{of > 1 ? `${nth} of ${of}` : `of ${mins(p.ms)}`}</span>
      </div>
    </div>
  );
}

/** What comes after this period, and when it all ends. */
function After({ run }: { run: PomodoroRun }) {
  const s = useRunState(run, "phase");
  return (
    <div className="flex flex-col gap-0.5 text-muted-foreground tabular-nums">
      <span>
        {s.next ? (
          <>
            Then <span className="text-foreground">{s.next.kind === "rest" ? "a rest" : "focus"}</span> of {mins(s.next.ms)}
            {s.endsAt !== null && `, at ${clockAt(s.endsAt)}`}
          </>
        ) : (
          "The last one: then you log it"
        )}
      </span>
      <span className="text-xs">
        {s.runEndsAt !== null ? `Ends at ${clockAt(s.runEndsAt)}` : "Paused: the end moves on"} · {fmtMin(focusedMinutes(s))} focused
      </span>
    </div>
  );
}

const LiveStrip = ({ run }: { run: PomodoroRun }) => <Strip periods={useRunState(run, "clock").periods} />;

const SAID = { done: "done", skipped: "cut short", now: "now", ahead: "to come" } as const;

/** The whole cycle along its time: focus as tall solid bars, rests as low hatched ones, filled as they go by. */
function Strip({ periods }: { periods: RunPeriod[] }) {
  // one skipped at once took no time
  const shown = periods.filter((p) => p.ms >= 1000);
  return (
    <ol className="flex w-full items-end gap-1" aria-label="The cycle">
      {shown.map((p, i) => {
        const rest = p.kind === "rest";
        return (
          <li key={i} aria-current={p.state === "now" ? "step" : undefined} className="flex min-w-1 flex-col gap-1" style={{ flex: `${p.ms} 1 0` }} title={`${KIND[p.kind]}, ${mins(p.ms)}`}>
            <span
              aria-hidden
              className={cn("relative w-full overflow-hidden rounded-[2px]", rest ? "h-2 bg-sky-300/10 text-sky-300/60" : "h-5 bg-muted", p.state === "now" && "outline-1 outline-offset-1 outline-foreground/60")}
              style={rest ? { backgroundImage: "repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 4px)" } : undefined}
            >
              <span className={cn("absolute inset-y-0 left-0", rest ? "bg-sky-300/70" : p.state === "now" ? "bg-emerald-400" : "bg-emerald-400/60")} style={{ width: `${p.ms ? (p.spent / p.ms) * 100 : 0}%` }} />
            </span>
            <span aria-hidden className={cn("h-4 overflow-visible text-center text-[10px] leading-4 whitespace-nowrap tabular-nums", p.state === "now" ? "text-foreground" : "text-muted-foreground")}>
              {Math.max(1, Math.round(p.ms / MIN))}
            </span>
            <span className="sr-only">{`${KIND[p.kind]}, ${mins(p.ms)}, ${SAID[p.state]}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The focused time, to log on the block or not: nothing is until one of these is pressed. */
function Offer({ run, state, to, today }: { run: PomodoroRun; state: RunState; to: Extract<RunTarget, { kind: "block" | "time" }>; today: string }) {
  const focused = focusedMinutes(state);
  const minutes = run.logMinutes ?? focused;
  const counts = quarterHours(minutes) * 60;
  const day = to.kind === "block" ? to.block.date : to.date;
  const on = day === today ? "" : ` of ${formatShort(day)}`;
  return (
    <div className="flex flex-col gap-3" role="group" aria-label="Log the focused time">
      <p>
        {fmtMin(focused)} focused.{" "}
        <span className="text-muted-foreground">{to.kind === "block" ? `Nothing is logged on its block${on}, ${toClock(to.block.start)}–${toClock(to.block.end)}, until you say so.` : `It has no open block${on || " today"} to tick, so it would count as time logged at ${toClock(to.start)}.`}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <DurationField unit="m" value={minutes} min={0} max={720} step={5} presets={[15, 30, 45, 60, 90]} onChange={(m) => m !== minutes && setPomodoroRun({ ...run, logMinutes: Math.round(m) })} className="w-24" aria-label="Time to log" />
        <Button size="sm" disabled={counts <= 0} onClick={() => runCommand("pomodoro-done")}>
          <Check /> Done
        </Button>
        <Button size="sm" variant="outline" disabled={counts <= 0} onClick={() => runCommand("pomodoro-partly")} title="The same time, with the block marked partly done">
          ½ Partly
        </Button>
        {state.phase === "over" && (
          <Button size="sm" variant="ghost" onClick={() => runCommand("pomodoro-discard")}>
            Don&apos;t log it
          </Button>
        )}
      </div>
      {counts !== minutes && <p className="text-xs text-muted-foreground">{counts > 0 ? `Counts as ${fmtMin(counts)}: check-ins are in quarter hours.` : "Too short to log: check-ins are in quarter hours."}</p>}
    </div>
  );
}

/** What became of the last one. */
function Settled({ run, state, to }: { run: PomodoroRun; state: RunState; to: RunTarget }) {
  return (
    <p role="status" className="flex items-start gap-2 text-xs text-muted-foreground">
      <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-300" />
      <span>
        {to.kind === "logged"
          ? `Logged ${fmtMin(to.minutes)} on “${run.name}”. Undo takes it back.`
          : to.kind === "already"
            ? `“${run.name}” was checked in (${to.outcome === "partial" ? "partly done" : "done"}) while this went on, so its ${fmtMin(focusedMinutes(state))} aren't logged again.`
            : `“${run.name}” isn't in the plan any more, so its ${fmtMin(focusedMinutes(state))} can't be logged. Undo brings it back if you deleted it.`}
      </span>
    </p>
  );
}

function NotifySwitch() {
  const on = usePomodoroNotify();
  const blocked = useNotifyBlocked();
  return (
    <div className="mt-auto flex flex-col gap-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
      <label className="flex items-center gap-2">
        <Switch size="sm" checked={on} onCheckedChange={(v) => runCommand(v ? "pomodoro-notify-on" : "pomodoro-notify-off")} />
        Notify when focus or rest ends (no sound)
      </label>
      {blocked && <p className="text-amber-300">This browser blocks notifications here: allow them in its settings for this site.</p>}
    </div>
  );
}

/** A switch older than this went by with nobody there (asleep): it isn't told any more. */
const STALE = 90_000;

/** What the notification of a period's end says. */
export function switchNote(run: PomodoroRun, s: RunState, index: number): { title: string; body: string } {
  const next = s.periods[index + 1];
  if (!next) return { title: `Pomodoro over: ${run.name}`, body: `${fmtMin(focusedMinutes(s))} focused. Nothing is logged until you confirm it.` };
  return next.kind === "rest" ? { title: `Rest for ${mins(next.ms)}`, body: `Focus on “${run.name}” is over.` } : { title: `Back to “${run.name}”`, body: `The rest is over: focus for ${mins(next.ms)}.` };
}

/**
 * Tells when a focus or a rest ends, whatever view shows. Mounted by the planner alone, so the capture and Peek windows
 * never do; of several tabs the first one tells (claimSwitch). Only the last switch, and only a fresh one: a computer that
 * slept through a cycle wakes to at most one.
 */
export function PomodoroNotifier() {
  const run = usePomodoroRun();
  useEffect(() => {
    if (!run) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(timer);
      const now = Date.now();
      const s = runState(run, now);
      const last = s.switches.at(-1);
      if (last && now - last.at < STALE && pomodoroNotifyOn()) {
        const key = `${run.id}|${last.index}`;
        const { title, body } = switchNote(run, s, last.index);
        void claimSwitch(key).then((mine) => (mine ? notify(title, body, key) : undefined));
      }
      if (s.endsAt !== null) timer = setTimeout(look, Math.max(50, s.endsAt - now + 20));
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [run]);
  return null;
}
