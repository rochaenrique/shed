"use client";

import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { PlanInput } from "@/core/schema";
import { mixLabel } from "./buckets-panel";
import { NumField } from "./fields";
import type { Mutator } from "./use-planner";

/** Quick global reshapers (DESIGN §3.5). They compile into the model; base input is untouched. */
export function ModifierBar({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const m = inputs.modifiers;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-border/70 bg-card/40 px-4 py-2.5 text-sm">
      <Chip label={`Buffer ${Math.round(m.buffer * 100)}%`} labelCh={10}>
        <div className="w-28"><Slider min={0} max={0.5} step={0.05} value={m.buffer} onValueChange={(v) => update((d) => void (d.modifiers.buffer = v as number), "mod-buffer")} aria-label="Buffer" /></div>
      </Chip>

      <Chip label="Ramp-up">
        <Switch checked={m.rampUp.enabled} onCheckedChange={(c) => update((d) => void (d.modifiers.rampUp.enabled = c))} aria-label="Ramp-up" />
        {m.rampUp.enabled && (
          <div className="w-20"><Slider min={0.2} max={3} step={0.1} value={m.rampUp.strength} onValueChange={(v) => update((d) => void (d.modifiers.rampUp.strength = v as number), "mod-ramp")} aria-label="Ramp-up strength" /></div>
        )}
      </Chip>

      <Chip label="Review">
        <Switch checked={m.review.enabled} onCheckedChange={(c) => update((d) => void (d.modifiers.review.enabled = c))} aria-label="Review block" />
        {m.review.enabled && (
          <>
            <NumField className="w-20" value={Math.round(m.review.extra * 100)} min={0} max={200} step={5} suffix="%" onChange={(v) => update((d) => void (d.modifiers.review.extra = v / 100), "mod-rev-x")} aria-label="Review extra" />
            <span className="text-xs text-muted-foreground">in last</span>
            <NumField className="w-16" value={m.review.days} min={1} step={1} suffix="d" onChange={(v) => update((d) => void (d.modifiers.review.days = Math.max(1, Math.round(v))), "mod-rev-d")} aria-label="Review days" />
          </>
        )}
      </Chip>

      <Chip label={`Mixing: ${mixLabel(m.mixing)}`} labelCh={19}>
        <span className="text-xs text-muted-foreground">blocks</span>
        <div className="w-24"><Slider min={0} max={1} step={0.05} value={m.mixing} onValueChange={(v) => update((d) => void (d.modifiers.mixing = v as number), "mod-mix")} aria-label="Mixing" /></div>
        <span className="text-xs text-muted-foreground">mixed</span>
      </Chip>

      <Chip label="Min session">
        <NumField className="w-24" value={m.minSession} min={0} max={8} step={0.25} suffix="h" onChange={(v) => update((d) => void (d.modifiers.minSession = v), "mod-mins")} aria-label="Minimum session" />
      </Chip>
    </div>
  );
}

/** `labelCh` reserves a fixed label width (in characters) so a label that changes with its control does not shift it. */
function Chip({ label, labelCh, children }: { label: string; labelCh?: number; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-xs font-medium whitespace-nowrap text-muted-foreground" style={labelCh ? { width: `${labelCh}ch` } : undefined}>
        {label}
      </span>
      {children}
    </div>
  );
}
