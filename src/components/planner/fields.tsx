"use client";

import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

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

export function DateField({ value, onChange, className, "aria-label": ariaLabel }: { value: string; onChange: (d: string) => void; className?: string; "aria-label"?: string }) {
  return (
    <Input
      type="date"
      aria-label={ariaLabel}
      value={value}
      className={cn("h-7 px-2 text-sm [color-scheme:dark]", className)}
      onChange={(e) => e.target.value && onChange(e.target.value)}
    />
  );
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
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

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{children}</h3>
      {action}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export const uid = () => Math.random().toString(36).slice(2, 9);

export const PALETTE = ["#60a5fa", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#22d3ee", "#fb923c", "#a3e635"];
