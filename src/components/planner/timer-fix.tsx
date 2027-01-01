"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LogEntry } from "@/core/log";
import type { PomodoroRun } from "@/core/pomodoro";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { AGO, fixesNow, type FixKind, fixForm, keepFix, onFixForm, openFix, readFix } from "@/logic/timer-fix";

/** Just started: it may have begun a little before. Starting stays one press; this goes by itself. */
export function BeganEarlier() {
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground" role="group" aria-label="Began earlier?">
      Began earlier?
      {AGO.map((m) => (
        <button key={m} type="button" className="h-6 rounded-md px-1.5 tabular-nums hover:bg-muted hover:text-foreground" onClick={() => runCommand(`timer-ago-${m}`)} title={`It began ${m} minutes ago (Undo takes it back)`}>
          {m}m ago
        </button>
      ))}
    </div>
  );
}

export const useFixForm = () => useSyncExternalStore(onFixForm, fixForm, () => null);
const QUICK = [-15, -5, 5, 15];

/** The timer set right while it runs (logic/timer-fix.ts): some minutes in one press, or what really happened, with what it changes said before it's kept. */
export function TimerFix({ run, now, inputs, log, kind }: { run: PomodoroRun; now: number; inputs: PlanInput; log: LogEntry[]; kind: FixKind }) {
  const all = fixesNow(run, now);
  const fix = all.find((f) => f.id === kind) ?? all[0];
  const [typed, setTyped] = useState<string[]>([]);
  const first = useRef<HTMLInputElement>(null);
  // (the palette hands the focus back as it closes: once more after it)
  useEffect(() => {
    first.current?.focus();
    const again = setTimeout(() => first.current?.focus(), 250);
    return () => clearTimeout(again);
  }, [fix.id]);
  const read = readFix(run, log, fix.id, typed, now);
  const ok = typeof read !== "string";
  const keep = () => {
    if (!ok) return;
    keepFix(read, { inputs, log, now });
    openFix(null);
  };
  return (
    <form
      aria-label="Set the timer right"
      className="flex flex-col gap-2 rounded-md border border-border bg-background/60 p-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        keep();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        openFix(null);
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-muted-foreground">Worked</span>
        {QUICK.map((m) => (
          <Button key={m} type="button" size="xs" variant="outline" className="tabular-nums" onClick={() => runCommand(`timer-${m > 0 ? "more" : "less"}-${Math.abs(m)}`)} title={m > 0 ? `${m} minutes more: it began earlier, or the last pause was shorter` : `${-m} minutes less: it began later, or the last pause was longer`}>
            {m > 0 ? `+${m}m` : `−${-m}m`}
          </Button>
        ))}
        <span className="ml-1 text-xs text-muted-foreground">or say what happened:</span>
      </div>
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="What happened">
        {all.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={f.id === fix.id} onClick={() => (setTyped([]), openFix(f.id))} className={cn("h-6 rounded-md border px-2 text-xs", f.id === fix.id ? "border-foreground/40 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
            {f.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {fix.fields.map(([label, placeholder], i) => (
          <label key={label} className="flex items-center gap-1 text-xs text-muted-foreground">
            {label}
            <Input ref={i ? undefined : first} value={typed[i] ?? ""} placeholder={placeholder} onChange={(e) => setTyped(fix.fields.map((_, k) => (k === i ? e.target.value : (typed[k] ?? ""))))} aria-label={label} className="h-7 w-24 text-sm text-foreground" />
          </label>
        ))}
        <span className="flex items-center gap-1" role="group" aria-label="How long ago">
          {AGO.map((m) => (
            <Button key={m} type="button" size="xs" variant="outline" className="tabular-nums" aria-pressed={typed[0] === `${m}m`} onClick={() => (setTyped([`${m}m`, typed[1] ?? ""]), first.current?.focus())} title={fix.id === "break" ? `From ${m} minutes ago` : `${m} minutes ago`}>
              {m}m
            </Button>
          ))}
          <span className="text-xs text-muted-foreground">ago</span>
        </span>
        <Button type="submit" size="xs" disabled={!ok}>
          Set it
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => openFix(null)}>
          Cancel
        </Button>
      </div>
      <p className={cn("text-xs", ok || !read ? "text-muted-foreground" : "text-amber-300")} role="status">
        {ok ? `${read.says}${read.pomodoro ? ` ${read.pomodoro}` : ""}` : read || "How long ago (20m), or the time (10:40). Undo takes it back."}
      </p>
    </form>
  );
}
