"use client";

import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { PlanInput } from "@/core/schema";
import { mixLabel } from "./task-fields";
import { DurationField, InfoTip, NumField } from "./fields";
import { Lit } from "./lit";
import { Setting, useAnyShown } from "./setting";
import type { Mutator } from "@/logic/session";

/** Quick global reshapers (DESIGN §3.5). They compile into the model; base input is untouched. */
export function ModifierBar({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const m = inputs.modifiers;
  if (!useAnyShown(["buffer", "ramp-up", "review-time", "mixing", "min-session"])) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-border/70 bg-card/40 px-4 py-2.5 text-sm">
      <Chip id="buffer" label={`Buffer ${Math.round(m.buffer * 100)}%`} labelCh={10} info={"Keeps this share of your time unplanned, as room for the unexpected. More buffer makes the plan safer but tighter."}>
        <div className="w-28"><Slider min={0} max={0.5} step={0.05} value={m.buffer} onValueChange={(v) => update((d) => void (d.modifiers.buffer = v as number), "mod-buffer")} aria-label="Buffer" /></div>
      </Chip>

      <Chip id="ramp-up" label="Ramp-up" info={"Plans less at the start and more as each deadline gets close, instead of an even pace. The slider sets how strong."}>
        <Switch checked={m.rampUp.enabled} onCheckedChange={(c) => update((d) => void (d.modifiers.rampUp.enabled = c))} aria-label="Ramp-up" />
        {m.rampUp.enabled && (
          <div className="w-20"><Slider min={0.2} max={3} step={0.1} value={m.rampUp.strength} onValueChange={(v) => update((d) => void (d.modifiers.rampUp.strength = v as number), "mod-ramp")} aria-label="Ramp-up strength" /></div>
        )}
      </Chip>

      <Chip id="review-time" label="Review" info={"Adds extra time (a % of each task) in its last days before the deadline, for revising."}>
        <Switch checked={m.review.enabled} onCheckedChange={(c) => update((d) => void (d.modifiers.review.enabled = c))} aria-label="Review block" />
        {m.review.enabled && (
          <>
            <NumField className="w-20" value={Math.round(m.review.extra * 100)} min={0} max={200} step={5} suffix="%" onChange={(v) => update((d) => void (d.modifiers.review.extra = v / 100), "mod-rev-x")} aria-label="Review extra" />
            <span className="text-xs text-muted-foreground">in last</span>
            <DurationField unit="d" className="w-16" value={m.review.days} min={1} step={1} onChange={(v) => update((d) => void (d.modifiers.review.days = Math.max(1, Math.round(v))), "mod-rev-d")} aria-label="Review days" />
          </>
        )}
      </Chip>

      <Chip id="mixing" label={`Mixing: ${mixLabel(m.mixing)}`} labelCh={19} info={"Blocks: fewer, longer sessions on one thing per day. Mixed: several things each day in shorter sessions. Tasks can override it."}>
        <span className="text-xs text-muted-foreground">blocks</span>
        <div className="w-24"><Slider min={0} max={1} step={0.05} value={m.mixing} onValueChange={(v) => update((d) => void (d.modifiers.mixing = v as number), "mod-mix")} aria-label="Mixing" /></div>
        <span className="text-xs text-muted-foreground">mixed</span>
      </Chip>

      <Chip id="min-session" label="Min session" info={"The shortest session worth sitting down for: a task gets at least this much on any day it is planned (tasks smaller than this get their whole time). Type 45m, 1h30m…"}>
        <DurationField className="w-24" value={m.minSession} min={0} max={8} step={0.25} onChange={(v) => update((d) => void (d.modifiers.minSession = v), "mod-mins")} aria-label="Minimum session" />
      </Chip>
    </div>
  );
}

/** `labelCh` reserves a fixed label width (in characters) so a label that changes with its control does not shift it. */
function Chip({ id, label, labelCh, info, children }: { id: string; label: string; labelCh?: number; info?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Setting id={id} className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="flex items-center gap-1 text-xs font-medium whitespace-nowrap text-muted-foreground" style={labelCh ? { minWidth: `${labelCh + 2}ch` } : undefined}>
        <Lit text={label} />
        {info && <InfoTip label={`About ${label}`}>{info}</InfoTip>}
      </span>
      {children}
    </Setting>
  );
}
