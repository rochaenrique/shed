"use client";

import { Popover } from "@base-ui/react/popover";
import { Info } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDuration, MINUTES, type DurationUnit } from "@/core/duration";
import { readLength } from "@/core/time-math";
import { cn } from "@/lib/utils";
import { DateField as PickDate, type DateRefs } from "./pickers";
import { refOf, setDay } from "@/core/date-ref";
import { todayISO } from "@/core/dates";
import { deadlineTimeOf } from "@/core/markers";
import type { PlanInput, Work } from "@/core/schema";

/** Number input that keeps local text while typing and commits valid numbers. */
export function NumField({
  value,
  onChange,
  min,
  max,
  step = 0.25,
  className,
  suffix,
  "aria-label": ariaLabel,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  suffix?: string;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(String(round(value)));
  // resync local text when the value changes from outside (undo, other inputs)
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setText(String(round(value)));
  }
  return (
    <div className={cn("relative flex items-center", className)}>
      <Input
        type="number"
        inputMode="decimal"
        aria-label={ariaLabel}
        value={text}
        min={min}
        max={max}
        step={step}
        className={cn("h-7 px-2 text-sm tabular-nums", suffix && "pr-7")}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
        }}
        onBlur={() => setText(String(round(value)))}
      />
      {suffix && <span className="pointer-events-none absolute right-2 text-xs text-muted-foreground">{suffix}</span>}
    </div>
  );
}

const PRESETS: Record<"m" | "h" | "d", number[]> = {
  m: [5, 10, 15, 30, 45, 60, 90],
  h: [0.25, 0.5, 1, 1.5, 2, 3, 4],
  d: [1, 2, 3, 7, 14],
};
const STEPS: Record<"m" | "h" | "d", number> = { m: 5, h: 0.25, d: 1 };

/**
 * A length typed as text (core/duration.ts): "1h20m", "45m", "1.5h", "1:30",
 * "2d"; a bare number is in the field's unit. While focused it shows what it
 * read and a few one-click lengths; up/down arrows step it. Valid values
 * commit as you type; on leaving, the text is tidied ("90m" → "1h30m").
 */
export function DurationField({
  value,
  onChange,
  unit = "h",
  min = 0,
  max,
  allow,
  presets,
  step,
  className,
  placeholder,
  "aria-label": ariaLabel,
}: {
  /** in `unit` */
  value: number;
  onChange: (n: number) => void;
  /** what the value is stored in, and what a bare number means */
  unit?: "m" | "h" | "d";
  min?: number;
  max?: number;
  allow?: DurationUnit[];
  /** one-click lengths, in `unit`; [] for none */
  presets?: number[];
  step?: number;
  className?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const largest: DurationUnit = unit === "d" ? "d" : "h";
  const units = allow ?? (unit === "d" ? (["h", "d", "w"] as DurationUnit[]) : (["m", "h"] as DurationUnit[]));
  const show = (v: number) => formatDuration(Math.round(v * MINUTES[unit] * 100) / 100, largest);
  const [text, setText] = useState(show(value));
  const [prev, setPrev] = useState(value);
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // resync when the value changes from outside (undo, another input), unless typing
  if (value !== prev) {
    setPrev(value);
    if (!focused) setText(show(value));
  }
  const read = (t: string): { ok: true; v: number } | { ok: false; error: string } => {
    const x = readLength(t, unit, units);
    if (!x.ok) return x;
    const v = x.minutes / MINUTES[unit];
    if (v < min) return { ok: false, error: `At least ${show(min)}.` };
    if (max !== undefined && v > max) return { ok: false, error: `At most ${show(max)}.` };
    return { ok: true, v };
  };
  const r = read(text);
  const commit = (v: number) => {
    setText(show(v));
    setPrev(v);
    onChange(v);
  };
  const st = step ?? STEPS[unit];
  const quick = (presets ?? PRESETS[unit]).filter((p) => p >= min && (max === undefined || p <= max));
  const examples = `1h20m, 45m, 1.5h, 30m * 5, 2h + 15m${unit === "d" ? ", 3d, 1w" : ""}`;
  return (
    <div className={cn("relative", className)}>
      <Input
        ref={input}
        aria-label={ariaLabel}
        aria-invalid={!r.ok}
        value={text}
        placeholder={placeholder ?? (unit === "d" ? "3d" : unit === "m" ? "45m" : "1h30m")}
        title={r.ok ? `A length, like ${examples}` : r.error}
        className={cn("h-7 px-2 text-sm tabular-nums", !r.ok && "border-red-400/70 focus-visible:ring-red-400/40")}
        onFocus={(e) => {
          setFocused(true);
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const x = read(e.target.value);
          if (x.ok) onChange(x.v);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const base = r.ok ? r.v : value;
            const next = Math.round((base + (e.key === "ArrowUp" ? st : -st)) / st) * st;
            commit(Math.max(min, max === undefined ? next : Math.min(max, next)));
          } else if (e.key === "Enter") input.current?.blur();
          else if (e.key === "Escape") {
            e.stopPropagation();
            setText(show(value));
            input.current?.blur();
          }
        }}
        onBlur={() => {
          setFocused(false);
          setText(show(value));
        }}
      />
      {focused && (
        <div
          className="absolute top-full left-0 z-50 mt-1 flex w-max max-w-64 flex-col gap-1 rounded-md border border-border bg-popover p-1.5 text-xs shadow-lg"
          onMouseDown={(e) => e.preventDefault()}
          aria-label="Quick lengths"
        >
          <span className={r.ok ? "text-muted-foreground" : "text-red-300"}>{r.ok ? `= ${show(r.v)}` : r.error}</span>
          {quick.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {quick.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={r.ok && r.v === p}
                  onClick={() => {
                    commit(p);
                    input.current?.blur();
                  }}
                  className={cn("rounded border border-border px-1.5 py-0.5 tabular-nums hover:bg-muted", r.ok && r.v === p && "border-foreground/50 bg-muted")}
                >
                  {show(p)}
                </button>
              ))}
            </div>
          )}
          <span className="text-[10px] text-muted-foreground">Type {examples} · ↑↓ to step</span>
        </div>
      )}
    </div>
  );
}

/**
 * A small (i) that explains a setting: opens on hover or click, closes on
 * leaving, Escape or clicking elsewhere. For beginners; never required.
 */
export function InfoTip({ children, label = "What is this?", className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={200}
        aria-label={label}
        className={cn(
          "inline-flex size-4 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <Info className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} className="z-[100]">
          <Popover.Popup className="max-w-72 rounded-md border border-border bg-popover px-2.5 py-2 text-xs leading-relaxed font-normal tracking-normal text-popover-foreground normal-case shadow-lg">
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A day, with the app's picker (pickers.tsx): quick picks, typing, a month. */
export function DateField({ value, onChange, className, "aria-label": ariaLabel, min, max, refs }: { value: string; onChange: (d: string) => void; className?: string; "aria-label"?: string; min?: string; max?: string; refs?: DateRefs }) {
  return <PickDate aria-label={ariaLabel} value={value} min={min} max={max} refs={refs} className={cn("h-7", className)} onChange={(e) => e.target.value && onChange(e.target.value)} />;
}

/**
 * What a task's deadline or start field needs to take a date that follows another (date-ref.ts): the things it
 * may point at, what it follows now, and the one edit that sets the day and the reference together.
 */
export function taskDayRefs(inputs: PlanInput, w: Work, field: "deadline" | "start", set: (fn: (x: Work) => void) => void): DateRefs {
  return { input: inputs, value: refOf(w, field), work: { id: w.id, field }, onPick: (date, ref, time) => set((x) => setDay(x, field, date, ref, x.repeat ? undefined : time)), ...(field === "deadline" && w.deadline && { time: deadlineTimeOf({ ...inputs, now: { date: todayISO() } }, w) }) };
}

export function Field({ label, children, className, info }: { label: string; children: ReactNode; className?: string; info?: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {info && <InfoTip label={`About ${label}`}>{info}</InfoTip>}
      </Label>
      {children}
    </div>
  );
}

export function NativeSelect<T extends string>({
  value,
  onChange,
  options,
  className,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn("h-7 rounded-md border border-input bg-input/30 px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50", className)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-popover">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function SectionTitle({ children, action, info }: { children: ReactNode; action?: ReactNode; info?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="flex items-center gap-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {children}
        {info && <InfoTip>{info}</InfoTip>}
      </h3>
      {action}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export const uid = () => Math.random().toString(36).slice(2, 9);

export const PALETTE = ["#60a5fa", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#22d3ee", "#fb923c", "#a3e635"];

/**
 * A flexible event (a routine): it keeps its preferred time when it can and
 * otherwise moves up to these amounts to the closest free time.
 */
export function FlexField({ flex, onChange, id }: { flex: { earlier: number; later: number } | undefined; onChange: (f: { earlier: number; later: number } | undefined) => void; id: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={!!flex} onChange={(e) => onChange(e.target.checked ? { earlier: 30, later: 30 } : undefined)} />
        Flexible
      </label>
      {flex && (
        <>
          may move
          <DurationField unit="m" value={flex.earlier} onChange={(v) => onChange({ ...flex, earlier: Math.round(v) })} min={0} max={720} presets={[0, 15, 30, 60, 120]} className="w-20" aria-label={`Earlier, ${id}`} />
          earlier,
          <DurationField unit="m" value={flex.later} onChange={(v) => onChange({ ...flex, later: Math.round(v) })} min={0} max={720} presets={[0, 15, 30, 60, 180]} className="w-20" aria-label={`Later, ${id}`} />
          later
        </>
      )}
      <InfoTip label="About flexible events">
        For routines like lunch, dinner or the gym: it stays at its time when that&apos;s free, and otherwise moves the least it can (up to these amounts) around fixed events and their buffers. Fix its time on a day from Today or Setup → Dates.
      </InfoTip>
    </div>
  );
}

/** How generated tasks show their occurrence: "Prep ↻ Tue Dec 8", "Prep ↻ wk Dec 7" or "Prep ↻". */
export function GeneratedNamesField({ value, onChange }: { value: "none" | "date" | "week" | "weekdates" | undefined; onChange: (v: "none" | "date" | "week" | "weekdates") => void }) {
  return (
    <label className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      Generated task names
      <select value={value ?? "date"} onChange={(e) => onChange(e.target.value as "none" | "date" | "week" | "weekdates")} className="h-7 rounded-md border border-input bg-input/30 px-1.5 text-xs text-foreground" aria-label="Generated task names">
        <option value="date">Prep ↻ Tue Dec 8 (the date)</option>
        <option value="week">Prep ↻ W50 (the week number)</option>
        <option value="weekdates">Prep ↻ 7–13/12 (the week&apos;s dates)</option>
        <option value="none">Prep ↻ (no date)</option>
      </select>
      <InfoTip label="About generated task names">
        Tasks made by recurring events&apos; rules and by repeating tasks carry ↻. After it: the date of the class or occurrence that made it, its week (its number, W50, or its dates, 7–13/12), or nothing.
      </InfoTip>
    </label>
  );
}
