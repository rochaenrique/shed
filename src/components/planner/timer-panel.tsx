"use client";

import { ClockArrowUp, Pause, Play, Plus, SkipForward, Square, Timer, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { LogEntry } from "@/core/log";
import { fmtMin, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { usePomodoroRun, useTimer } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import type { TaskInfo } from "@/logic/task-info";
import { clockText, endsText, later, nowOn, nowText, shownText, turned, turnNumber } from "@/logic/now-on";
import { CLASSIC, rhythmText } from "@/logic/rhythm";
import { addToSheet, giveShare, giveTotal, stoppedAfter, stopSheet, takeShareOff, timerText, UNSURE, type TimerView } from "@/logic/timer";
import { justBegan, openFix } from "@/logic/timer-fix";
import { onSheet } from "@/logic/worked-tasks";
import { DurationField } from "./fields";
import { PomodoroFace, Tomato, TOMATO, TomatoSet } from "./pomodoro-face";
import { RhythmPicker } from "./rhythm-picker";
import { TaskName } from "./task-name";
import { BeganEarlier, TimerFix, useFixForm } from "./timer-fix";
import { useShown } from "./use-stores";
import { WorkedTaskDialog } from "./worked-task-dialog";

/** The timer (docs/list-days-plan.md §4): what's on and since when, and at Stop where the time went. Every button is a command (`timer-*`). */

type Part = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; info: (id: string, name?: string) => TaskInfo; onOpen: (workId: string) => void };

/** The timer while it's on, or the question Stop asks; nothing else. */
export function TimerCard(p: Part) {
  const t = useTimer(p.log, "clock");
  if (!t) return null;
  return t.view.state === "stopped" ? <Stopped {...p} /> : <Going {...p} v={t.view} now={t.at} />;
}

function Going({ v, now, info, onOpen, inputs, sched, log }: Part & { v: TimerView; now: number }) {
  const run = usePomodoroRun();
  const fixing = useFixForm();
  // what the small window says too: read on each press and each minute, and it counts on by itself between
  const at = Math.max(Math.floor(now / 60_000) * 60_000, run?.startedAt ?? 0, run?.events.at(-1)?.at ?? 0);
  const read = useMemo(() => nowOn({ inputs, sched, log }, run, at), [inputs, sched, log, run, at]);
  const shown = useShown();
  const on = read && later(read, now);
  const text = on && nowText(on, shown);
  const [lengths, setLengths] = useState(false);
  const pomodoro = v.style === "focus" && run;
  const quiet = v.paused || v.resting;
  return (
    <section className={cn("flex flex-col gap-2 rounded-lg border p-3", pomodoro ? "border-[var(--tomato)]/50 bg-[var(--tomato)]/5" : quiet ? "border-border" : "border-emerald-400/60 bg-emerald-400/5")} style={TOMATO} aria-label="Timer" data-testid="timer" data-pomodoro={pomodoro ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {pomodoro ? (
          <PomodoroFace run={run} name={v.on.map((x) => x.name).join(" and ") || "no task yet"} className="size-28" />
        ) : (
          <span role="timer" className={cn("text-2xl font-semibold tabular-nums", quiet && "text-muted-foreground", text?.over && "text-amber-300")}>
            {on && text?.turns ? (
              <button type="button" className="rounded hover:bg-muted" onClick={() => turnNumber(on)} title={`Press for ${shownText(turned(on, shown))}`}>
                {text.clock}
              </button>
            ) : (
              (text?.clock ?? clockText(v.worked))
            )}
          </span>
        )}
        <span className="flex min-w-56 flex-1 flex-col gap-0.5 text-sm">
          {v.on.length ? (
            v.on.map((x) => (
              <span key={x.id} className="flex items-center gap-2">
                <TaskName info={info(x.id, x.name)} onOpen={() => onOpen(x.id)} className="min-w-24" />
                {(v.on.length > 1 || (pomodoro && Math.abs(x.ms - v.worked) > 1000)) && <span className="text-xs text-muted-foreground tabular-nums">{clockText(x.ms)}</span>}
              </span>
            ))
          ) : (
            <span className="text-muted-foreground">Not sure yet: press a task when you know, or tick what you finish.</span>
          )}
          {!pomodoro && text && (
            <span className="text-xs text-muted-foreground tabular-nums" data-testid="timer-says">
              {[text.says, ...text.left, v.on.length === 1 && v.worked - v.on[0].ms >= 60_000 && `${fmtMin(Math.floor(v.worked / 60_000))} since you started`, endsText(on!)].filter(Boolean).join(" · ")}
            </span>
          )}
          {pomodoro && (
            <>
              <TomatoSet run={run} />
              <span className="text-xs text-muted-foreground tabular-nums">
                <span data-testid="timer-worked">{clockText(v.worked)}</span> worked, without the rests{on && endsText(on) ? ` · ${endsText(on)}, with the rests` : ""}
              </span>
            </>
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Timer actions">
        <Button size="xs" onClick={() => runCommand("timer-stop")} title="Stop, and say where the time went (S)">
          <Square /> Stop
        </Button>
        <Button size="xs" variant="outline" onClick={() => runCommand("timer-pause")}>
          {v.paused ? <Play /> : <Pause />} {v.paused ? "Go on" : "Pause"}
        </Button>
        <Button size="xs" variant="outline" aria-expanded={!!fixing} onClick={() => (fixing ? openFix(null) : runCommand("timer-fix"))} title="Not the right time? Say when you began, stopped or had a break">
          <ClockArrowUp /> Set it right
        </Button>
        {pomodoro && (
          <Button size="xs" variant="outline" onClick={() => runCommand("pomodoro-skip")} title={v.resting ? "End this rest now" : "End this focus now"}>
            <SkipForward /> {v.resting ? "Skip to focus" : "Skip to rest"}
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
        <span className="ml-auto flex flex-wrap items-center gap-1">
          {v.before && (
            <label className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground" title={pomodoro ? "Off: the first focus began when you started the pomodoro" : "Off: a pomodoro's first focus begins from now"}>
              <Switch size="sm" checked={v.before.counts} onCheckedChange={(on) => runCommand(on ? "pomodoro-counts-on" : "pomodoro-counts-off")} />
              Count the {fmtMin(Math.floor(v.before.ms / 60_000))} {pomodoro ? "before it" : "so far"}
            </label>
          )}
          {pomodoro && (
            <Button size="xs" variant="ghost" aria-expanded={lengths} onClick={() => setLengths(!lengths)} title="Lengths of focus and rest" className="tabular-nums">
              {rhythmText(run.rhythm ?? CLASSIC)}
            </Button>
          )}
          <Button size="xs" variant={pomodoro ? "ghost" : "outline"} onClick={() => runCommand("pomodoro-toggle")} title={pomodoro ? "No more rests: the timer goes on (T)" : "Focus and rest, over and over; the rests don't count (T)"}>
            <Tomato part={1} className="size-3.5" /> {pomodoro ? "Pomodoro off" : "Pomodoro"}
          </Button>
        </span>
      </div>
      {!fixing && run && justBegan(run, now) && <BeganEarlier />}
      {pomodoro && lengths && <RhythmPicker />}
      {fixing && run && <TimerFix run={run} now={now} inputs={inputs} log={log} kind={fixing} />}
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
            {/* a long path and name push the slider along, or down a line, rather than being squeezed */}
            <span className="max-w-full min-w-0 basis-full @xl:min-w-72 @xl:flex-none @xl:basis-auto">{l.id === UNSURE ? <span className="text-muted-foreground">Not sure</span> : <TaskName info={info(l.id, l.name)} onOpen={() => onOpen(l.id)} className="flex-nowrap [&>button]:flex-wrap" />}</span>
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

/** Another task the time went to. Picked, it has a line on the card and the keys are in its time. */
export function TimerTaskDialog({ open, onOpenChange, ...p }: Pick<Part, "inputs" | "sched" | "log"> & { open: boolean; onOpenChange: (o: boolean) => void }) {
  const run = usePomodoroRun();
  const picked = useRef<string | null>(null);
  if (!run?.timer) return null;
  return (
    <WorkedTaskDialog
      {...p}
      open={open}
      onOpenChange={onOpenChange}
      date={run.date}
      but={onSheet(run, p.inputs, p.sched, p.log)}
      title="Which other task did the time go to?"
      hint="It gets a line on the card, where you say how much of the time was its."
      focusAfter={() => {
        const line = picked.current && document.querySelector<HTMLElement>(`[data-timer-share="${CSS.escape(picked.current)}"] input:not([type="range"])`);
        picked.current = null;
        return line || document.querySelector<HTMLElement>("[data-timer-another]");
      }}
      onPick={(id, name) => {
        addToSheet(run, id, name);
        picked.current = id;
        onOpenChange(false);
      }}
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
