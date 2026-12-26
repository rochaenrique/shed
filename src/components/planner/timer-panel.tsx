"use client";

import { Pause, Play, Plus, SkipForward, Square, Timer, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import type { LogEntry } from "@/core/log";
import { fmtMin, type Schedule } from "@/core/schedule";
import type { PomodoroRun } from "@/core/pomodoro";
import type { PlanInput } from "@/core/schema";
import { usePomodoroRun, useTimer } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import type { TaskInfo } from "@/logic/task-info";
import { addToSheet, giveShare, giveTotal, stoppedAfter, stopSheet, takeShareOff, timerText, UNSURE, type TimerView } from "@/logic/timer";
import { findTimerTasks, timerTasks } from "@/logic/timer-tasks";
import { DurationField } from "./fields";
import { TaskList } from "./task-list";
import { TaskName } from "./task-name";
import { useToday } from "./use-now";
import { useSearchMode } from "./use-stores";

/** The timer (docs/list-days-plan.md §4): what's on and since when, and at Stop where the time went. Every button is a command (`timer-*`). */

/** "0:07", "12:34", "1:02:03" */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

type Part = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; info: (id: string, name?: string) => TaskInfo; onOpen: (workId: string) => void };

/** The timer while it's on, or the question Stop asks; nothing else. */
export function TimerCard(p: Part) {
  const t = useTimer(p.log, "clock");
  if (!t) return null;
  return t.view.state === "stopped" ? <Stopped {...p} /> : <Going {...p} v={t.view} />;
}

function Going({ v, info, onOpen }: Part & { v: TimerView }) {
  const quiet = v.paused || v.resting;
  return (
    <section className={cn("flex flex-col gap-2 rounded-lg border p-3", quiet ? "border-border" : "border-emerald-400/60 bg-emerald-400/5")} aria-label="Timer" data-testid="timer">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span role="timer" className={cn("text-2xl font-semibold tabular-nums", quiet && "text-muted-foreground")}>
          {clockText(v.worked)}
        </span>
        <span className="flex min-w-56 flex-1 flex-col gap-0.5 text-sm">
          {v.on.length ? (
            v.on.map((x) => (
              <span key={x.id} className="flex items-center gap-2">
                <TaskName info={info(x.id, x.name)} onOpen={() => onOpen(x.id)} className="min-w-24" />
                {(v.on.length > 1 || Math.abs(x.ms - v.worked) > 1000) && <span className="text-xs text-muted-foreground tabular-nums">{clockText(x.ms)}</span>}
              </span>
            ))
          ) : (
            <span className="text-muted-foreground">Not sure yet: press a task when you know, or tick what you finish.</span>
          )}
        </span>
        {(v.paused || v.style === "focus") && (
          <span className="text-xs text-muted-foreground tabular-nums">{v.paused ? "paused" : `${v.resting ? "Rest" : "Focus"}, ${clockText(v.left)} left`}</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Timer actions">
        <Button size="xs" onClick={() => runCommand("timer-stop")} title="Stop, and say where the time went (S)">
          <Square /> Stop
        </Button>
        <Button size="xs" variant="outline" onClick={() => runCommand("timer-pause")}>
          {v.paused ? <Play /> : <Pause />} {v.paused ? "Go on" : "Pause"}
        </Button>
        {v.style === "focus" && (
          <Button size="xs" variant="outline" onClick={() => runCommand("timer-skip")}>
            <SkipForward /> {v.resting ? "Back to work" : "Rest now"}
          </Button>
        )}
        {v.on.length > 0 && (
          <Button size="xs" variant="ghost" onClick={() => runCommand("timer-unsure")} title="The time goes to no task until you say (0)">
            Not sure
          </Button>
        )}
        {v.on.length > 1 && (
          <span role="radiogroup" aria-label="Several tasks on" className="flex rounded-md border border-border">
            {(["share", "both"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={v.both === (k === "both")} onClick={() => runCommand(`timer-${k}`)} title={k === "share" ? "The time is divided between them" : "Each gets the whole time; the day counts it once"} className={cn("h-6 px-2 text-xs", v.both === (k === "both") ? "bg-muted text-foreground" : "text-muted-foreground")}>
                {k === "share" ? "Share the time" : "Both get all of it"}
              </button>
            ))}
          </span>
        )}
        <Button size="xs" variant="ghost" className="ml-auto" onClick={() => runCommand(v.style === "focus" ? "timer-open" : "timer-focus")} title={v.style === "focus" ? "No more rests: until you stop" : "25 minutes of focus, 5 of rest, over and over; rests don't count"}>
          <Timer /> {v.style === "focus" ? "Without rests" : "With rests"}
        </Button>
      </div>
      {v.asks !== null && <Still since={v.asks} />}
    </section>
  );
}

/** Two hours without a press: still working, or since when not? */
function Still({ since }: { since: number }) {
  const [minutes, setMinutes] = useState(60);
  const run = usePomodoroRun();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100" role="alert">
      <span className="min-w-0 flex-1">Still working? It&apos;s {fmtMin(since)} since you last pressed something.</span>
      <Button size="xs" onClick={() => runCommand("timer-still")}>
        Yes, go on
      </Button>
      <span className="flex items-center gap-1 text-xs">
        No, I stopped after
        <DurationField unit="m" value={Math.min(minutes, since)} min={0} max={since} presets={[15, 30, 60, 90, 120]} onChange={setMinutes} className="w-20" aria-label="Stopped after" />
        <Button size="xs" variant="outline" onClick={() => run && stoppedAfter(run, Math.min(minutes, since))}>
          Stop there
        </Button>
      </span>
    </div>
  );
}

/** Where the time went: a line for each task, adding up to the stretch. Nothing is logged before Log (Enter). */
function Stopped({ inputs, sched, log, info, onOpen }: Part) {
  const run = usePomodoroRun();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  if (!run) return null;
  const s = stopSheet(run, inputs, sched, log);
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-sky-500/50 bg-sky-500/5 p-3 text-sm"
      aria-label="Where the time went"
      data-testid="timer-stopped"
      onSubmit={(e) => {
        e.preventDefault();
        runCommand("timer-log");
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Where did the time go?</span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <DurationField unit="m" value={s.total} min={1} max={1440} presets={[]} onChange={(m) => giveTotal(run, m)} className="w-20" aria-label="Worked in all" /> in all
        </span>
        {s.twice > 0 && <span className="text-xs text-muted-foreground">{fmtMin(s.twice)} counts for two tasks, once for the day</span>}
      </div>
      <ul className="flex flex-col gap-1.5">
        {s.lines.map((l) => (
          <li key={l.id} data-timer-share={l.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 basis-full @xl:basis-72">{l.id === UNSURE ? <span className="text-muted-foreground">Not sure</span> : <TaskName info={info(l.id, l.name)} onOpen={() => onOpen(l.id)} />}</span>
            {s.lines.length > 1 && <Slider aria-label={`Minutes on ${l.name}`} className="min-w-28 flex-1" min={0} max={l.most} step={1} value={[l.minutes]} onValueChange={(x) => giveShare(run, l.id, Array.isArray(x) ? x[0] : (x as number))} />}
            {s.lines.length > 1 ? (
              <DurationField unit="m" value={l.minutes} min={0} max={l.most} presets={[]} onChange={(m) => giveShare(run, l.id, m)} className="w-20" aria-label={`Time on ${l.name}`} />
            ) : (
              <span className="text-muted-foreground tabular-nums">{fmtMin(l.minutes)}</span>
            )}
            {s.lines.length > 1 && (
              <Button type="button" size="icon-xs" variant="ghost" aria-label={`Not on ${l.name}`} title="Its time goes to the others" onClick={() => takeShareOff(run, l.id)}>
                <X />
              </Button>
            )}
            {l.gone && <span className="basis-full text-[11px] text-amber-300">This task isn&apos;t in the plan any more: give its time to another, or it counts for the day only.</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="xs" variant="outline" className="border-dashed" data-timer-another aria-haspopup="dialog" onClick={() => runCommand("timer-another")} title="Some of the time went to another task: pick it from the day's list, or from all your tasks">
          <Plus /> Another task…
        </Button>
        {!s.unsure && (
          <Button type="button" size="xs" variant="ghost" onClick={() => addToSheet(run, UNSURE, "")} title="Time that counts for the day, for no task">
            Not sure
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">{s.day}</span>
        <Button type="button" size="xs" variant="ghost" onClick={() => runCommand("timer-discard")}>
          Don&apos;t log
        </Button>
        <Button ref={first} type="submit" size="sm">
          Log {fmtMin(s.total)}
        </Button>
      </div>
    </form>
  );
}

/** Another task the time went to: the app's task list, the day's own tasks first. Picked, it has a line on the card and the keys are in its time. */
export function TimerTaskDialog({ open, onOpenChange, ...p }: Pick<Part, "inputs" | "sched" | "log"> & { open: boolean; onOpenChange: (o: boolean) => void }) {
  const run = usePomodoroRun();
  const picked = useRef<string | null>(null);
  return (
    <Dialog open={open && !!run?.timer} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[8vh] max-h-[84vh] translate-y-0 content-start sm:max-w-2xl"
        finalFocus={() => {
          const line = picked.current && document.querySelector<HTMLElement>(`[data-timer-share="${CSS.escape(picked.current)}"] input[type="text"], [data-timer-share="${CSS.escape(picked.current)}"] input:not([type])`);
          picked.current = null;
          return line || document.querySelector<HTMLElement>("[data-timer-another]") || true;
        }}
      >
        <DialogHeader>
          <DialogTitle>Which other task did the time go to?</DialogTitle>
          <DialogDescription>It gets a line on the card, where you say how much of the time was its.</DialogDescription>
        </DialogHeader>
        {run && (
          <TimerTasks
            {...p}
            run={run}
            onPick={(id, name) => {
              addToSheet(run, id, name);
              picked.current = id;
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TimerTasks({ run, inputs, sched, log, onPick }: Pick<Part, "inputs" | "sched" | "log"> & { run: PomodoroRun; onPick: (id: string, name: string) => void }) {
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const today = useToday();
  // worked out once, not on every letter typed
  const tasks = useMemo(() => timerTasks(run, inputs, sched, log), [run, inputs, sched, log]);
  return (
    <TaskList
      rows={findTimerTasks(tasks, q, mode, inputs)}
      query={q}
      onQuery={setQ}
      today={today}
      autoFocus
      plan={inputs}
      groupBy={(r) => (tasks.day.has(r.w.id) ? tasks.heading : (r.project?.name ?? "No project"))}
      series={(r) => !tasks.day.has(r.w.id)}
      onPick={(r) => onPick(r.w.id, r.w.name)}
    />
  );
}

/** One line over the status bar while the timer is on and Today isn't in sight. */
export function TimerStrip({ log, hidden }: { log: LogEntry[]; hidden: boolean }) {
  const t = useTimer(log, "clock");
  if (!t || hidden) return null;
  const { view: v } = t;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs" aria-label="Timer" role="group" data-testid="timer-strip">
      <Timer className="size-3.5 text-emerald-300" />
      <button type="button" className="min-w-0 flex-1 truncate text-left tabular-nums hover:underline" onClick={() => runCommand("open-today")} title="Open Today">
        {v.asks !== null ? `Still working? ${timerText(v)}` : timerText(v)}
      </button>
      {v.state === "stopped" ? (
        <Button size="xs" variant="outline" onClick={() => runCommand("open-today")}>
          Say where it went
        </Button>
      ) : (
        <>
          {v.asks !== null && (
            <Button size="xs" variant="outline" onClick={() => runCommand("timer-still")}>
              Yes
            </Button>
          )}
          <Button size="icon-xs" variant="ghost" aria-label={v.paused ? "Go on" : "Pause"} onClick={() => runCommand("timer-pause")}>
            {v.paused ? <Play /> : <Pause />}
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Stop the timer" onClick={() => runCommand("timer-stop")}>
            <Square />
          </Button>
        </>
      )}
    </div>
  );
}
