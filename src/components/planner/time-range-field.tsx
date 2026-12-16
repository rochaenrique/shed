"use client";

import { TimeField } from "./pickers";
import { Lock, LockOpen, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Slider } from "@/components/ui/slider";
import { toClock, toMinutes } from "@/core/events";
import { DAY, editRange, MIN_LENGTH, shiftRange, type Range, type RangePart } from "@/core/time-range";
import { cn } from "@/lib/utils";
import { DurationField } from "./fields";

const STEP = 5;
const shown = (m: number) => toClock(Math.min(m, DAY - 1));

/**
 * A start, an end and a length, each typed or slid, with one of them
 * locked (see core/time-range.ts). The length is locked to begin with, so
 * changing the start or the end just moves it; the move buttons do too.
 */
export function TimeRangeField({ value, onChange, initialLock = "duration" }: { value: Range; onChange: (r: Range) => void; initialLock?: RangePart | null }) {
  const [lock, setLock] = useState<RangePart | null>(initialLock);
  // what it was when the picker opened, for "restore"
  const [initial] = useState(value);
  const changed = initial.start !== value.start || initial.end !== value.end;
  const was = `${shown(initial.start)}–${initial.end >= DAY ? "24:00" : toClock(initial.end)}`;
  const len = value.end - value.start;
  // the length slider's scale is set once (up to twice the first length, at least 4h), so the thumb doesn't jump while dragging
  const [maxLen] = useState(() => Math.max(4 * 60, Math.ceil((len * 2) / 60) * 60));
  const set = (part: RangePart, v: number) => onChange(editRange(value, part, v, lock));
  const lockBtn = (part: RangePart, name: string) => {
    const on = lock === part;
    return (
      <button
        type="button"
        onClick={() => setLock(on ? null : part)}
        aria-pressed={on}
        aria-label={on ? `Unlock the ${name}` : `Lock the ${name}`}
        title={on ? `The ${name} stays when you change the others. Click to unlock.` : `Lock the ${name}: it stays when you change the others`}
        className={cn("flex size-7 shrink-0 items-center justify-center rounded border", on ? "border-amber-400/60 bg-amber-400/10 text-amber-200" : "border-border text-muted-foreground hover:text-foreground")}
      >
        {on ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
      </button>
    );
  };
  const row = (part: RangePart, label: string, input: React.ReactNode, slider: React.ReactNode) => (
    <div className={cn("flex flex-col gap-1 rounded-md px-2 py-1.5", lock === part ? "bg-amber-400/[0.06]" : "bg-muted/20")}>
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-xs text-muted-foreground">{label}</span>
        <div className="min-w-0 flex-1">{input}</div>
        {lockBtn(part, label.toLowerCase())}
      </div>
      {slider}
    </div>
  );
  const time = (part: "start" | "end", label: string) =>
    row(
      part,
      label,
      <TimeField
        step={STEP * 60}
        value={shown(value[part])}
        onChange={(e) => e.target.value && set(part, toMinutes(e.target.value))}
        aria-label={label}
        className="h-8 w-full rounded-md border border-border bg-transparent px-2 text-sm tabular-nums"
      />,
      <Slider min={0} max={DAY} step={STEP} value={value[part]} onValueChange={(v) => set(part, v as number)} aria-label={`${label} (slider)`} />,
    );
  return (
    <div className="flex flex-col gap-1.5" aria-label="Time range">
      {time("start", "Start")}
      {time("end", "End")}
      {row(
        "duration",
        "Length",
        <DurationField unit="m" value={len} min={MIN_LENGTH} presets={[]} onChange={(m) => m > 0 && set("duration", m)} aria-label="Length" className="h-8 w-full" />,
        <Slider min={MIN_LENGTH} max={maxLen} step={STEP} value={len} onValueChange={(v) => set("duration", v as number)} aria-label="Length (slider)" />,
      )}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <span className="mr-1 text-muted-foreground">Move</span>
        {[-60, -15, -5, 5, 15, 60].map((by) => (
          <button
            key={by}
            type="button"
            onClick={() => onChange(shiftRange(value, by))}
            title={`Move it ${Math.abs(by)} minutes ${by < 0 ? "earlier" : "later"}, same length`}
            className="rounded border border-border px-1.5 py-0.5 tabular-nums text-muted-foreground hover:text-foreground"
          >
            {by < 0 ? "−" : "+"}
            {Math.abs(by) >= 60 ? `${Math.abs(by) / 60}h` : `${Math.abs(by)}m`}
          </button>
        ))}
        {/* back to the time it had when opened, which it shows (the current one is in the fields above) */}
        {changed && (
          <button
            type="button"
            onClick={() => onChange(initial)}
            aria-label={`Restore ${was} (the time it had when opened)`}
            title={`Back to ${was}, as it was when opened`}
            className="ml-auto flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-muted-foreground tabular-nums hover:text-foreground"
          >
            <RotateCcw className="size-3" /> {was}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The small button that opens the full picker under a plain time input
 * (start, end, length, locks and sliders). Off by default, so simple edits
 * stay simple.
 */
export function ExpandButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={open ? "Hide the time picker" : "Adjust the time: start, end and length with locks and sliders"}
      title={open ? "Hide the time picker" : "Adjust the time: start, end and length with locks and sliders"}
      className={cn("flex size-7 shrink-0 items-center justify-center rounded border", open ? "border-sky-400/60 bg-sky-400/10 text-sky-200" : "border-border text-muted-foreground hover:text-foreground")}
    >
      <SlidersHorizontal className="size-3.5" />
    </button>
  );
}

/**
 * A row of plain time inputs with the Expand button at its end; expanded,
 * the full picker opens under the row. Times are "HH:MM".
 */
export function ExpandableRange({ start, end, onChange, className, children }: { start: string; end: string; onChange: (start: string, end: string) => void; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const a = toMinutes(start);
  const b = toMinutes(end);
  return (
    <div className="flex flex-col gap-1.5">
      <div className={className ?? "flex items-center gap-1"}>
        {children}
        {b > a && <ExpandButton open={open} onToggle={() => setOpen((o) => !o)} />}
      </div>
      {open && b > a && <TimeRangeField value={{ start: a, end: b }} onChange={(r) => onChange(toClock(r.start), r.end >= DAY ? "24:00" : toClock(r.end))} />}
    </div>
  );
}
