"use client";

import { Pause, Play, Square } from "lucide-react";
import { useId, type CSSProperties } from "react";
import type { PomodoroRun, RunPeriod } from "@/core/pomodoro";
import { usePomodoroRun, useRunPulse, useRunState } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { clockLeft, isPomodoro, periodText, phaseText, pomodoroNow } from "@/logic/pomodoro-view";

/** What says at a glance that a pomodoro is on (DESIGN.md §8.6): a tomato that empties through a focus, and the set as a row of them. */

/** The one colour that is a pomodoro's everywhere. */
export const TOMATO = { "--tomato": "#f0593e" } as CSSProperties;
const MIN = 60_000;
const KIND = { focus: "Focus", rest: "Rest" } as const;
const BODY = "M50 24 C58 16 73 15 84 25 C96 36 97 58 88 74 C79 89 64 95 50 93 C36 95 21 89 12 74 C3 58 4 36 16 25 C27 15 42 16 50 24 Z";
const LEAF = "M52 7 C49 12 49 17 50 22 C44 15 34 13 25 17 C33 19 38 23 41 28 C35 29 31 33 29 39 C37 34 43 33 48 31 L50 41 L53 31 C58 33 64 34 72 39 C69 33 65 29 59 28 C62 23 67 19 75 17 C66 13 57 15 52 21 C52 17 53 13 56 9 Z";

/** A tomato, filled up to `part`. A rest's is hatched, as in the strip, so the two differ by more than colour. */
export function Tomato({ part, rest = false, className }: { part: number; rest?: boolean; className?: string }) {
  const id = useId();
  const top = 16 + 78 * (1 - Math.min(1, Math.max(0, part)));
  return (
    <svg viewBox="0 0 100 100" className={cn("shrink-0", className)} style={TOMATO} aria-hidden>
      <clipPath id={`${id}c`}>
        <rect x="0" y={top} width="100" height="100" className="motion-safe:transition-[y] motion-safe:duration-1000 motion-safe:ease-linear" />
      </clipPath>
      {rest && (
        <pattern id={`${id}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" className="fill-sky-300/35" />
          <rect width="2.5" height="6" className="fill-sky-300/60" />
        </pattern>
      )}
      <path d={BODY} className={rest ? "fill-sky-300/10 stroke-sky-300/50" : "fill-[var(--tomato)]/15 stroke-[var(--tomato)]/60"} strokeWidth="2.5" />
      <path d={BODY} clipPath={`url(#${id}c)`} fill={rest ? `url(#${id}h)` : "var(--tomato)"} />
      <path d={LEAF} className={rest ? "fill-sky-300/60" : "fill-emerald-500"} />
    </svg>
  );
}

/** The period on now, running out in a tomato, with what's left on it. */
export function PomodoroFace({ run, name, className }: { run: PomodoroRun; name: string; className?: string }) {
  const s = useRunState(run, "clock");
  const p = pomodoroNow(run, s);
  if (!p) return null;
  const rest = p.kind === "rest";
  return (
    <div role="timer" aria-label={`${KIND[p.kind]} for ${name}${p.paused ? ", paused" : ""}: ${clockLeft(p.left)} left`} className={cn("@container relative shrink-0", className)} data-phase={p.kind}>
      <Tomato part={p.length ? p.left / p.length : 0} rest={rest} className={cn("size-full", p.paused && "opacity-50")} />
      <div className="absolute inset-x-0 top-[38%] flex flex-col items-center text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.85),0_0_1px_rgb(0_0_0/0.9)]" aria-hidden>
        <span className={cn("leading-none font-bold tabular-nums", p.left >= 60 * MIN ? "text-[17cqw]" : "text-[23cqw]")} data-testid="pomodoro-left">
          {clockLeft(p.left)}
        </span>
        <span className="mt-[3cqw] text-[max(10px,8cqw)] leading-none font-medium whitespace-nowrap">{p.paused ? "Paused" : phaseText(p)}</span>
      </div>
    </div>
  );
}

/** The set, a tomato for each focus: done, on now, to come. */
export function TomatoSet({ run }: { run: PomodoroRun }) {
  const p = pomodoroNow(run, useRunState(run, "phase"));
  if (!p) return null;
  const done = p.set.filter((x) => x >= 1).length;
  return (
    <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground" role="img" aria-label={`${done} of ${p.set.length} focuses of the set done${p.next ? `; then ${p.next.kind} for ${periodText(p.next.ms)}` : ""}`}>
      {p.set.map((x, i) => (
        <Tomato key={i} part={x} className="size-4" />
      ))}
      {p.next && <span className="ml-1 tabular-nums">then {p.next.kind === "rest" ? "a rest" : "focus"} of {periodText(p.next.ms)}</span>}
    </span>
  );
}

/** In the status bar, so in every view: starts one with a press; while it's on, what's left, pause and stop. */
export function PomodoroChip() {
  const { run, now } = useRunPulse();
  if (!isPomodoro(run, now))
    return (
      <button type="button" onClick={() => runCommand("pomodoro-toggle")} title="Start a pomodoro now: focus and rest (T)" className="flex items-center gap-1 rounded px-1 hover:bg-muted hover:text-foreground" data-testid="pomodoro-chip">
        <Tomato part={1} className="size-3.5" /> Pomodoro
      </button>
    );
  return <ChipOn run={run} />;
}
function ChipOn({ run }: { run: PomodoroRun }) {
  const p = pomodoroNow(run, useRunState(run, "clock"));
  if (!p) return null;
  const icon = "flex size-5 items-center justify-center rounded hover:bg-muted hover:text-foreground [&_svg]:size-3";
  return (
    <span className="flex items-center gap-0.5 rounded border border-[var(--tomato)]/50 bg-[var(--tomato)]/10 pl-1 text-foreground" style={TOMATO} role="group" aria-label="Pomodoro" data-testid="pomodoro-chip">
      <button type="button" onClick={() => runCommand("open-pomodoro")} title="Open Pomodoro" className="flex items-center gap-1 tabular-nums hover:underline">
        <Tomato part={p.length ? p.left / p.length : 0} rest={p.kind === "rest"} className="size-3.5" />
        {clockLeft(p.left)} <span className="text-muted-foreground">{p.paused ? "paused" : phaseText(p).toLowerCase()}</span>
      </button>
      <button type="button" className={icon} onClick={() => runCommand("pomodoro-pause")} aria-label={p.paused ? "Go on with the pomodoro" : "Pause the pomodoro"} title={p.paused ? "Go on" : "Pause"}>
        {p.paused ? <Play /> : <Pause />}
      </button>
      <button type="button" className={icon} onClick={() => runCommand("pomodoro-toggle")} aria-label="Stop the pomodoro" title={run.timer ? "Pomodoro off: the timer goes on (T)" : "Stop: the focused time is offered to log (T)"}>
        <Square />
      </button>
    </span>
  );
}

const SAID = { done: "done", skipped: "cut short", now: "now", ahead: "to come" } as const;

/** The whole cycle along its time: focus as tall solid bars, rests as low hatched ones, filled as they go by. */
export function Strip({ periods, label = "The cycle" }: { periods: RunPeriod[]; label?: string }) {
  // one skipped at once took no time
  const shown = periods.filter((p) => p.ms >= 1000);
  return (
    <ol className="flex w-full items-end gap-1" aria-label={label} style={TOMATO}>
      {shown.map((p, i) => {
        const rest = p.kind === "rest";
        return (
          <li key={i} aria-current={p.state === "now" ? "step" : undefined} className="flex min-w-1 flex-col gap-1" style={{ flex: `${p.ms} 1 0` }} title={`${KIND[p.kind]}, ${periodText(p.ms)}`}>
            <span
              aria-hidden
              className={cn("relative w-full overflow-hidden rounded-[2px]", rest ? "h-2 bg-sky-300/10 text-sky-300/60" : "h-5 bg-[var(--tomato)]/20", p.state === "now" && "outline-1 outline-offset-1 outline-foreground/60")}
              style={rest ? { backgroundImage: "repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 4px)" } : undefined}
            >
              <span className={cn("absolute inset-y-0 left-0", rest ? "bg-sky-300/70" : p.state === "now" ? "bg-[var(--tomato)]" : "bg-[var(--tomato)]/60")} style={{ width: `${p.ms ? (p.spent / p.ms) * 100 : 0}%` }} />
            </span>
            <span aria-hidden className={cn("h-4 overflow-visible text-center text-[10px] leading-4 whitespace-nowrap tabular-nums", p.state === "now" ? "text-foreground" : "text-muted-foreground")}>
              {Math.max(1, Math.round(p.ms / MIN))}
            </span>
            <span className="sr-only">{`${KIND[p.kind]}, ${periodText(p.ms)}, ${SAID[p.state]}`}</span>
          </li>
        );
      })}
    </ol>
  );
}
