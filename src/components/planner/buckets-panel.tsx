"use client";

import { ChevronDown, ChevronRight, FileText, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { WEEKDAY_SHORT } from "@/core/dates";
import { baseDerivedHours, demandHours } from "@/core/compile";
import { fmtH, type ScheduleBucket } from "@/core/schedule";
import type { Bucket, Demand, PlanInput } from "@/core/schema";
import { parseSubjectsText, subjectsToText } from "@/core/text-format";
import { cn } from "@/lib/utils";
import { DateField, Field, NativeSelect, NumField, PALETTE, SectionTitle, uid } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "./use-planner";

const KIND_LABEL: Record<Demand["kind"], string> = {
  fixed: "Fixed hours",
  derived: "From content",
  rate: "Hours per week/month",
  share: "Share of spare time",
  fill: "Leftover on weekdays",
};

export function BucketsPanel({ inputs, update, results }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; results: ScheduleBucket[] | undefined }) {
  const [asText, setAsText] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <SectionTitle
        action={
          <div className="flex gap-1">
            <Button size="xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} onClick={() => setAsText((v) => !v)} title="View and edit subjects as text">
              <FileText /> Text
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                update(
                  (d) =>
                    void d.buckets.push({
                      id: uid(),
                      name: `Subject ${d.buckets.length + 1}`,
                      color: PALETTE[d.buckets.length % PALETTE.length],
                      priority: 1,
                      deadline: d.horizon.end,
                      demand: { kind: "fixed", hours: 10 },
                    }),
                )
              }
            >
              <Plus /> Add
            </Button>
          </div>
        }
      >
        Subjects &amp; projects
      </SectionTitle>
      {asText && (
        <TextSource
          label="Subjects as text"
          rows={16}
          source={subjectsToText(inputs.buckets)}
          parse={(t) => parseSubjectsText(t, inputs.buckets, PALETTE, uid)}
          toText={subjectsToText}
          onValid={(buckets) => update((d) => void (d.buckets = buckets), "text-subjects")}
          hint={
            <>
              A name line, then indented <code>key: value</code> lines. <code>time:</code> is required: <code>40h</code>, <code>5h/week</code>, <code>20h/month</code>,{" "}
              <code>share 2</code>, <code>leftover Tue, Thu</code>, or <code>10 topics x 2h + 4 exams x 3h</code>. Optional: deadline, start (YYYY-MM-DD), priority, difficulty,
              volume, min session, max per day, mixing (0–1), color.
            </>
          }
        />
      )}
      {!asText && inputs.buckets.length === 0 && <p className="text-xs text-muted-foreground">Add an exam, a project or an activity to start dividing your time.</p>}
      {!asText && inputs.buckets.map((b) => <BucketCard key={b.id} bucket={b} inputs={inputs} update={update} result={results?.find((r) => r.id === b.id)} />)}
    </div>
  );
}

function BucketCard({ bucket, inputs, update, result }: { bucket: Bucket; inputs: PlanInput; update: (m: Mutator, key?: string) => void; result?: ScheduleBucket }) {
  const [open, setOpen] = useState(false);
  const set = (fn: (b: Bucket) => void, key?: string) =>
    update((d) => {
      const b = d.buckets.find((x) => x.id === bucket.id);
      if (b) fn(b);
    }, key);
  const dm = bucket.demand;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-card/40 p-2.5">
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label="Color"
          value={bucket.color}
          onChange={(e) => set((b) => void (b.color = e.target.value), `color-${bucket.id}`)}
          className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
        />
        <Input
          className="h-7 flex-1 px-2 text-sm font-medium"
          value={bucket.name}
          onChange={(e) => set((b) => void (b.name = e.target.value), `name-${bucket.id}`)}
          aria-label="Name"
        />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Remove"
          onClick={() =>
            update((d) => {
              d.buckets = d.buckets.filter((x) => x.id !== bucket.id);
              // drop pins and logged hours that pointed at it
              d.locks = d.locks.filter((l) => l.bucketId !== bucket.id);
              d.actuals = d.actuals.filter((a) => a.bucketId !== bucket.id);
            })
          }
        >
          <Trash2 />
        </Button>
      </div>

      {result && (
        <div className="flex items-center justify-between text-xs tabular-nums">
          <span className="text-muted-foreground">{result.mode === "fixed" ? `Planned ${fmtH(result.allocated)} / ${fmtH(result.demand)}` : `Gets ${fmtH(result.allocated)}`}</span>
          {result.shortfall >= 0.25 && <span className="font-medium text-destructive">{fmtH(result.shortfall)} short</span>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <Field label="Starts">
          <DateField value={bucket.start ?? inputs.horizon.start} onChange={(v) => set((b) => void (b.start = v))} aria-label="Window start" />
        </Field>
        <Field label="Deadline">
          <DateField value={bucket.deadline ?? inputs.horizon.end} onChange={(v) => set((b) => void (b.deadline = v))} aria-label="Deadline" />
        </Field>
      </div>

      <Field label="How much time">
        <NativeSelect
          aria-label="Demand type"
          value={dm.kind}
          onChange={(kind) => set((b) => void (b.demand = defaultDemand(kind, b.demand)))}
          options={(Object.keys(KIND_LABEL) as Demand["kind"][]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          className="w-full"
        />
      </Field>
      <DemandEditor bucket={bucket} set={set} />

      <Field label={`Priority ×${bucket.priority.toFixed(1)} — who gets cut last / gets spare time first`}>
        <Slider
          min={0.2}
          max={3}
          step={0.1}
          value={bucket.priority}
          onValueChange={(v) => set((b) => void (b.priority = v as number), `prio-${bucket.id}`)}
          aria-label="Priority"
        />
      </Field>

      <button type="button" className="flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />} Session rules
      </button>
      {open && (
        <div className="grid grid-cols-2 gap-1.5">
          <Field label="Min session">
            <NumField
              value={bucket.minSession ?? inputs.modifiers.minSession}
              min={0}
              step={0.25}
              suffix="h"
              onChange={(v) => set((b) => void (b.minSession = v), `mins-${bucket.id}`)}
              aria-label="Min session"
            />
          </Field>
          <Field label="Max per day">
            <NumField
              value={bucket.maxPerDay ?? 24}
              min={0}
              max={24}
              step={0.5}
              suffix="h"
              onChange={(v) => set((b) => void (b.maxPerDay = v >= 24 ? undefined : v), `maxd-${bucket.id}`)}
              aria-label="Max per day"
            />
          </Field>
          <Field label={`Mixing: ${mixLabel(bucket.mixing ?? inputs.modifiers.mixing)}${bucket.mixing === undefined ? " (default)" : ""}`} className="col-span-2">
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={bucket.mixing ?? inputs.modifiers.mixing}
              onValueChange={(v) => set((b) => void (b.mixing = v as number), `mix-${bucket.id}`)}
              aria-label="Mixing"
            />
          </Field>
        </div>
      )}
    </div>
  );
}

function DemandEditor({ bucket, set }: { bucket: Bucket; set: (fn: (b: Bucket) => void, key?: string) => void }) {
  const dm = bucket.demand;
  const k = (s: string) => `dm-${s}-${bucket.id}`;
  switch (dm.kind) {
    case "fixed":
      return <NumField value={dm.hours} min={0} step={1} suffix="h" onChange={(v) => set((b) => void ((b.demand as typeof dm).hours = v), k("h"))} aria-label="Hours" />;
    case "rate":
      return (
        <div className="flex items-center gap-1.5">
          <NumField
            className="flex-1"
            value={dm.hours}
            min={0}
            step={0.5}
            suffix="h"
            onChange={(v) => set((b) => void ((b.demand as typeof dm).hours = v), k("h"))}
            aria-label="Hours"
          />
          <span className="text-xs text-muted-foreground">per</span>
          <NativeSelect
            aria-label="Period"
            value={dm.per}
            onChange={(per) => set((b) => void ((b.demand as typeof dm).per = per))}
            options={[
              { value: "week", label: "week" },
              { value: "month", label: "month" },
            ]}
          />
        </div>
      );
    case "share":
      return (
        <Field label={`Weight ${dm.weight.toFixed(1)} — relative to other shares`}>
          <Slider
            min={0.1}
            max={5}
            step={0.1}
            value={dm.weight}
            onValueChange={(v) => set((b) => void ((b.demand as typeof dm).weight = v as number), k("w"))}
            aria-label="Share weight"
          />
        </Field>
      );
    case "fill":
      return (
        <div className="flex gap-1">
          {WEEKDAY_SHORT.map((w, i) => {
            const on = dm.weekdays.includes(i);
            return (
              <button
                key={w}
                type="button"
                aria-pressed={on}
                onClick={() => set((b) => void ((b.demand as typeof dm).weekdays = on ? dm.weekdays.filter((x) => x !== i) : [...dm.weekdays, i].sort()))}
                className={cn("h-7 flex-1 rounded-md border text-xs", on ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground")}
              >
                {w[0]}
              </button>
            );
          })}
        </div>
      );
    case "derived": {
      const base = baseDerivedHours(dm);
      const total = demandHours(dm, 1) ?? 0;
      return (
        <div className="flex flex-col gap-1.5 rounded-md bg-muted/40 p-2">
          {dm.items.map((it, idx) => (
            <div key={it.id} className="flex items-center gap-1 text-sm">
              <NumField
                className="w-12"
                value={it.units}
                min={0}
                step={1}
                onChange={(v) => set((b) => void ((b.demand as typeof dm).items[idx].units = v), k(`u${it.id}`))}
                aria-label="Units"
              />
              <Input
                className="h-7 min-w-0 flex-1 px-2 text-sm"
                value={it.label}
                onChange={(e) => set((b) => void ((b.demand as typeof dm).items[idx].label = e.target.value), k(`l${it.id}`))}
                aria-label="Item"
              />
              <span className="text-xs text-muted-foreground">×</span>
              <NumField
                className="w-20"
                value={it.hoursPerUnit}
                min={0}
                step={0.25}
                suffix="h"
                onChange={(v) => set((b) => void ((b.demand as typeof dm).items[idx].hoursPerUnit = v), k(`h${it.id}`))}
                aria-label="Hours per unit"
              />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Remove item"
                onClick={() => set((b) => void ((b.demand as typeof dm).items = dm.items.filter((x) => x.id !== it.id)))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            size="xs"
            variant="ghost"
            className="self-start"
            onClick={() => set((b) => void (b.demand as typeof dm).items.push({ id: uid(), label: "Topics", units: 1, hoursPerUnit: 1 }))}
          >
            <Plus /> Item
          </Button>
          <div className="grid grid-cols-2 gap-1.5">
            <Field label="Difficulty ×">
              <NumField value={dm.difficulty} min={0} step={0.1} onChange={(v) => set((b) => void ((b.demand as typeof dm).difficulty = v), k("diff"))} aria-label="Difficulty" />
            </Field>
            <Field label="Volume / credits ×">
              <NumField value={dm.volume} min={0} step={0.1} onChange={(v) => set((b) => void ((b.demand as typeof dm).volume = v), k("vol"))} aria-label="Volume" />
            </Field>
          </div>
          <p className="text-xs tabular-nums text-muted-foreground">
            {fmtH(base)} × {dm.difficulty} × {dm.volume} = <span className="font-medium text-foreground">{fmtH(total)}</span>
          </p>
        </div>
      );
    }
  }
}

function defaultDemand(kind: Demand["kind"], prev: Demand): Demand {
  const prevHours = demandHours(prev, 28) ?? 10;
  switch (kind) {
    case "fixed":
      return { kind, hours: Math.round(prevHours) };
    case "derived":
      return { kind, items: [{ id: uid(), label: "Topics", units: 5, hoursPerUnit: 2 }], difficulty: 1, volume: 1 };
    case "rate":
      return { kind, hours: 5, per: "week" };
    case "share":
      return { kind, weight: 1 };
    case "fill":
      return { kind, weekdays: [1] };
  }
}

export function mixLabel(m: number) {
  return m < 0.34 ? "big blocks" : m > 0.66 ? "interleaved" : "balanced";
}
