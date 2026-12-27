"use client";

import { Check, Pause, Play, SkipForward, Square } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toClock } from "@/core/events";
import type { LogEntry } from "@/core/log";
import type { PomodoroRun, RunState, RunTarget, Way } from "@/core/pomodoro";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { notify } from "@/lib/notify";
import { claimSwitch, pomodoroNotifyOn, useNotifyBlocked, usePomodoroAsked, usePomodoroDraft, usePomodoroNotify, usePomodoroRun, usePomodoroWay, useRunState, useTimer } from "@/lib/pomodoro";
import { setPomodoroDraft } from "@/logic/pomodoro";
import { askedText, blockToStart, endedBlock, fillNote, focusedText, logOffer, noRestText, periodsAhead, periodText, runLength, runNote, setLogMinutes, setRunLength, settledText, switchToTell, targetOfRun } from "@/logic/pomodoro-view";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { useSwitch } from "./use-stores";
import { isListDay } from "@/logic/list-day";
import { timerOnTimeline } from "@/logic/switches";
import { ProgressHere } from "./progress-animation";
import { TimerCard } from "./timer-panel";
import { PomodoroFace, Strip, Tomato } from "./pomodoro-face";
import { RhythmPicker } from "./rhythm-picker";
import { DurationField } from "./fields";
import { useRoving } from "./roving";
import { taskInfoLookup, type TaskInfo } from "@/logic/task-info";
import { TaskName } from "./task-name";
import { useNow, useToday } from "./use-now";

const MIN = 60_000;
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
      {run?.timer && <TimerCard inputs={inputs} sched={sched} log={log} info={info} onOpen={onOpenTask} />}
      {run && !run.timer ? <Run key={run.id} run={run} inputs={inputs} sched={sched} log={log} info={info} onOpenTask={onOpenTask} /> : <Ready inputs={inputs} sched={sched} log={log} info={info} onOpenTask={onOpenTask} />}
      <Lengths run={run} log={log} />
      <ProgressHere place="pomodoro" inputs={inputs} sched={sched} log={log} onOpen={onOpenTask} />
      <NotifySwitch />
    </div>
  );
}

type Part = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; info: (id: string, name?: string) => TaskInfo; onOpenTask: (workId: string) => void };

/** Nothing going: the block to do now, with its time filled in to change or start. */
function Ready({ inputs, sched, log, info, onOpenTask }: Part) {
  const minute = useNow();
  const today = useToday();
  const to = blockToStart(inputs, sched, log, today, minute);
  const draft = usePomodoroDraft(to?.key ?? "");
  const way = usePomodoroWay();
  // a List day has no blocks to go through: focus and rest are the timer's (timer-panel.tsx)
  const timing = useTimer(log, "minute");
  if (timing) return null;
  const free = isListDay(inputs, today);
  if (free || !to)
    return (
      <section className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center text-muted-foreground" aria-label="No pomodoro">
        <Tomato part={1} className="size-24" />
        <p className="max-w-sm">{free ? "On whatever task you put on: the timer runs, with the rests in between." : sched ? "No block left today: it starts on the selected task, or on nothing until you say." : "Solving…"}</p>
        <StartButton />
      </section>
    );
  const minutes = draft ?? to.fill.minutes;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-4" aria-label="Start a pomodoro">
      <div className="flex flex-col gap-1">
        <span className={cn("text-xs font-medium tracking-wide uppercase", to.when === "Now" ? "text-emerald-300" : "text-muted-foreground")}>{to.when}</span>
        <TaskName info={info(to.workId)} onOpen={() => onOpenTask(to.workId)} className="text-lg font-semibold" />
        <span className="text-xs text-muted-foreground tabular-nums">
          {toClock(to.block.start)}–{toClock(to.block.end)}
        </span>
      </div>
      <Strip periods={periodsAhead(minutes, way)} />
      <Shape noRest={noRestText(minutes)} minutes={minutes} min={1} way={way} onMinutes={(m) => setPomodoroDraft(to.key, m)} note={fillNote(to.fill, minutes)} />
      <StartButton className="self-start" />
    </section>
  );
}
const StartButton = ({ className }: { className?: string }) => (
  <Button className={className} onClick={() => runCommand("pomodoro-now")}>
    <Play /> Start
  </Button>
);

/** Focus and rest, for the next one and the one going. */
function Lengths({ run, log }: { run: PomodoroRun | null; log: LogEntry[] }) {
  const timing = useTimer(log, "minute");
  // at Stop the question comes first
  if (run?.timer && timing?.view.state === "stopped") return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Focus and rest lengths">
      <RhythmPicker />
    </section>
  );
}

/** How long, and with rests or in one go: before a run and while it goes. */
function Shape({ minutes, min, way, onMinutes, note, noRest }: { minutes: number; min: number; way: Way; onMinutes: (m: number) => void; note?: string; /** it is one focus alone: says from when there is a rest */ noRest: string | null }) {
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
      {way === "split" && noRest && <p>{noRest}</p>}
    </div>
  );
}

function Run({ run, inputs, sched, log, info, onOpenTask }: Part & { run: PomodoroRun }) {
  const s = useRunState(run, "phase");
  const asked = usePomodoroAsked();
  const minute = useNow();
  const today = useToday();
  const to = targetOfRun(run, inputs, sched, log, today);
  const task = info(run.workId, run.name);
  const over = s.phase === "over";
  const { total, least } = runLength(s);
  const ended = endedBlock(s, to, today, minute);
  const waiting = asked && (to.kind === "block" || to.kind === "time") && (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-100" role="status">
      <span className="min-w-0 flex-1 basis-48">{askedText(asked, s)}</span>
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
        <PomodoroFace run={run} name={task.base} className="size-48" />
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
      <Shape noRest={s.periods.length === 1 ? noRestText(total, run.rhythm) : null} minutes={total} min={least} way={run.way} onMinutes={(minutes) => setRunLength(run, minutes)} note={runNote(run)} />
      {to.kind === "already" && <p className="text-xs text-muted-foreground">Its block is checked in already: this time won&apos;t be logged again.</p>}
      {to.kind === "gone" && <p className="text-xs text-amber-300">“{run.name}” isn&apos;t in the plan any more. Undo brings it back if you deleted it.</p>}
      {to.kind === "block" && ended !== null && (
        <section className="flex flex-col gap-3 rounded-xl border border-border/60 p-4" aria-label="Its block is over">
          <p>Its block ended at {toClock(ended)}. Log it now, or go on.</p>
          <Offer run={run} state={s} to={to} today={today} />
        </section>
      )}
      {/* said once per period; the clock itself never announces */}
      <p role="status" className="sr-only">
        {s.paused ? "Paused" : `${KIND[s.phase as "focus" | "rest"]}, ${periodText(s.periods[s.index].ms)}`}
      </p>
    </>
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
            Then <span className="text-foreground">{s.next.kind === "rest" ? "a rest" : "focus"}</span> of {periodText(s.next.ms)}
            {s.endsAt !== null && `, at ${clockAt(s.endsAt)}`}
          </>
        ) : (
          "The last one: then you log it"
        )}
      </span>
      <span className="text-xs">
        {s.runEndsAt !== null ? `Ends at ${clockAt(s.runEndsAt)}` : "Paused: the end moves on"} · {focusedText(s)} focused
      </span>
    </div>
  );
}

/** The cycle, ticking. */
const LiveStrip = ({ run }: { run: PomodoroRun }) => <Strip periods={useRunState(run, "clock").periods} />;

/** The focused time, to log on the block or not: nothing is until one of these is pressed. */
function Offer({ run, state, to, today }: { run: PomodoroRun; state: RunState; to: Extract<RunTarget, { kind: "block" | "time" }>; today: string }) {
  const { focused, where, minutes, counts, rounded } = logOffer(run, state, to, today);
  return (
    <div className="flex flex-col gap-3" role="group" aria-label="Log the focused time">
      <p>
        {focused} focused.{" "}
        <span className="text-muted-foreground">{where}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <DurationField unit="m" value={minutes} min={0} max={720} step={5} presets={[15, 30, 45, 60, 90]} onChange={(m) => m !== minutes && setLogMinutes(run, Math.round(m))} className="w-24" aria-label="Time to log" />
        <Button size="sm" disabled={!counts} onClick={() => runCommand("pomodoro-done")}>
          <Check /> Done
        </Button>
        <Button size="sm" variant="outline" disabled={!counts} onClick={() => runCommand("pomodoro-partly")} title="The same time, with the block marked partly done">
          ½ Partly
        </Button>
        {state.phase === "over" && (
          <Button size="sm" variant="ghost" onClick={() => runCommand("pomodoro-discard")}>
            Don&apos;t log it
          </Button>
        )}
      </div>
      {rounded && <p className="text-xs text-muted-foreground">{rounded}</p>}
    </div>
  );
}

/** What became of the last one. */
function Settled({ run, state, to }: { run: PomodoroRun; state: RunState; to: RunTarget }) {
  return (
    <p role="status" className="flex items-start gap-2 text-xs text-muted-foreground">
      <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-300" />
      <span>{settledText(run, state, to)}</span>
    </p>
  );
}

function NotifySwitch() {
  const on = usePomodoroNotify();
  const blocked = useNotifyBlocked();
  const timeline = useSwitch(timerOnTimeline);
  return (
    <div className="mt-auto flex flex-col gap-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
      <label className="flex items-center gap-2">
        <Switch size="sm" checked={on} onCheckedChange={(v) => runCommand(v ? "pomodoro-notify-on" : "pomodoro-notify-off")} />
        Notify when focus or rest ends (no sound)
      </label>
      <label className="flex items-center gap-2" title="Start (S), go from task to task, and at Stop each task's time checks in the block it was in, or is logged when it was. List days have it always">
        <Switch size="sm" checked={timeline} onCheckedChange={(v) => runCommand(v ? "timer-timeline-on" : "timer-timeline-off")} />
        Timer on Timeline days too (to try out)
      </label>
      {blocked && <p className="text-amber-300">This browser blocks notifications here: allow them in its settings for this site.</p>}
    </div>
  );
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
      const { tell, endsAt } = switchToTell(run, now);
      if (tell && pomodoroNotifyOn()) {
        const { key, title, body } = tell;
        void claimSwitch(key).then((mine) => (mine ? notify(title, body, key) : undefined));
      }
      if (endsAt !== null) timer = setTimeout(look, Math.max(50, endsAt - now + 20));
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
