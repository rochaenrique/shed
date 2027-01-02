"use client";

import { Check, ChevronDown, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { WEEKDAY_SHORT } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { fmtH } from "@/core/schedule";
import type { Demand, PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { contentHours, demandAs, roundedUp, setInRange, setRanged } from "@/logic/demand";
import { uid } from "@/logic/ids";
import { giveLength, sureLength } from "@/logic/length";
import { ownTimeText } from "@/logic/outline";
import { linksOf, partsOfProject } from "@/logic/selected-view";
import { runCommandOn } from "@/logic/commands";
import type { Update } from "@/logic/session";
import { fromGroups, projectOfTask } from "@/logic/task-facts";
import { projectsToPick, putInNewProject, putInProject } from "@/logic/task-projects";
import { findWaitChoices, stopWaitingFor, waitChoices, waitFor } from "@/logic/waits-for";
import { clearSessionRules, hasSessionRules, setInOrder, setRepeating, setRepeatWindow, setSitting } from "@/logic/work-details";
import type { AskFor } from "@/logic/questions";
import { DurationField, Field, NativeSelect, NumField } from "./fields";
import { Line, Row } from "./selected-frame";
import { ProjectList, TaskList } from "./task-list";
import { useToday } from "./use-now";
import { useSearchMode } from "./use-stores";
import { ClearButton, WaitsTable } from "./waits-table";

/** A task's settings that need more than one control, for its sections in Selection (task-editor.tsx). */
export type SetWork = (fn: (b: Work) => void, key?: string) => void;

const KIND_LABEL: Record<Demand["kind"], string> = {
  fixed: "Fixed hours",
  derived: "From content",
  rate: "Hours per week/month",
  share: "Share of spare time",
  fill: "Leftover on weekdays",
};

/** "Repeats every N days": the task becomes a template, each occurrence its own task (core/repeat.ts). */
export function RepeatField({ w, set }: { w: Work; set: SetWork }) {
  const r = w.repeat;
  const win = r?.window === undefined ? "next" : r.window === 0 ? "day" : "within";
  return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <NativeSelect
          aria-label="Repeats"
          value={r ? "yes" : "no"}
          onChange={(v) => set((b) => setRepeating(b, v === "yes"))}
          options={[
            { value: "no", label: "Doesn't repeat" },
            { value: "yes", label: "Every" },
          ]}
        />
        {r && (
          <>
            <DurationField
              unit="d"
              allow={["d", "w"]}
              value={r.every}
              min={1}
              max={365}
              step={1}
              presets={[1, 2, 3, 7, 10, 14, 30]}
              onChange={(v) => set((b) => void (b.repeat = { ...b.repeat!, every: Math.max(1, Math.round(v)) }), `rep-${w.id}`)}
              className="w-20"
              aria-label="Every how many days"
            />
            <NativeSelect
              aria-label="Done when"
              value={win}
              onChange={(v) => set((b) => setRepeatWindow(b, v as "next" | "day" | "within"))}
              options={[
                { value: "next", label: "before the next one" },
                { value: "day", label: "on the day" },
                { value: "within", label: "within some days" },
              ]}
            />
            {win === "within" && (
              <DurationField
                unit="d"
                allow={["d", "w"]}
                value={r.window ?? 1}
                min={1}
                max={365}
                step={1}
                presets={[1, 2, 3, 5, 7]}
                onChange={(v) => set((b) => void (b.repeat = { ...b.repeat!, window: Math.max(1, Math.round(v)) }), `repw-${w.id}`)}
                className="w-20"
                aria-label="Within how many days"
              />
            )}
            <select
            aria-label="Names of its copies"
            value={w.generatedNames ?? ""}
            onChange={(e) => set((b) => {
                const v = e.target.value as "date" | "week" | "weekdates" | "none" | "";
                if (v) b.generatedNames = v;
                else delete b.generatedNames;
              })}
            className="h-7 rounded-md border border-input bg-input/30 px-1.5 text-xs text-foreground"
            title="How each copy shows its date after the ↻"
          >
            <option value="">names: plan default</option>
            <option value="date">names: ↻ Tue Dec 8</option>
            <option value="week">names: ↻ W50</option>
            <option value="weekdates">names: ↻ 7–13/12</option>
            <option value="none">names: ↻ only</option>
          </select>
          </>
        )}
      </div>
  );
}

// ───────────────────────── what it waits for, and what waits for it ─────────────────────────

/** A small picture of it: what it waits for on the left, this one in the middle, what waits for it on the right. Each is a way to that task. */
export function LinksGraph({ inputs, log, id, color }: { inputs: PlanInput; log: LogEntry[]; id: string; color: string }) {
  const { before, after } = linksOf(inputs, log, id);
  if (!before.length && !after.length) return null;
  const side = (of: typeof before, label: string, none: string) => (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      {of.length ? (
        <ul className="flex flex-col gap-1" aria-label={label} data-keylist>
          {of.map((x) => (
            <li key={x.id}>
              <button type="button" title={`Open ${x.name}`} onClick={() => runCommandOn("task-open", x.id)} className="flex min-h-7 w-full items-center gap-1.5 rounded-md border border-border bg-card px-1.5 py-0.5 text-left text-xs outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring">
                <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} aria-hidden />
                <span className={cn("line-clamp-2 min-w-0 flex-1 break-words", x.done && "text-muted-foreground line-through")}>{x.name}</span>
                {x.done && <Check className="size-3 shrink-0 text-emerald-300" aria-label="done" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <span className="rounded-md border border-dashed border-input px-1.5 py-1 text-[11px] leading-4 text-muted-foreground">{none}</span>
      )}
    </div>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_14px_18px_14px_minmax(0,1fr)] items-center @min-[401px]/sel:grid-cols-[minmax(0,1fr)_24px_18px_24px_minmax(0,1fr)]">
      {side(before, "Waits for", "nothing: it can start")}
      <span aria-hidden className="mt-5 h-0.5" style={{ background: before.length ? before[0].color : "var(--input)" }} />
      <span aria-hidden className="mt-5 size-[18px] rounded-full ring-4" style={{ background: color, "--tw-ring-color": `color-mix(in oklab, ${color} 25%, transparent)` } as React.CSSProperties} />
      <span aria-hidden className="mt-5 h-0.5" style={{ background: after.length ? color : "var(--input)" }} />
      {side(after, "Waits for this", "nothing")}
    </div>
  );
}

/** A project's or a group's parts, each with how far it is, and whether they go in order. */
export function PartsList({ w, inputs, log, set }: { w: Work; inputs: PlanInput; log: LogEntry[]; set: SetWork }) {
  const parts = partsOfProject(inputs, log, w.id);
  return (
    <>
      <ul className="flex flex-col gap-1" aria-label="Its parts" data-keylist>
        {parts.map((p) => (
          <li key={p.id}>
            <button type="button" title={`Open ${p.name}`} onClick={() => runCommandOn("task-open", p.id)} className="flex min-h-7 w-full items-center gap-2 rounded-md border border-border px-2 py-0.5 text-left text-xs outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring" style={{ background: `linear-gradient(to right, color-mix(in oklab, ${p.color} 26%, var(--card)) ${p.percent ?? 0}%, var(--card) ${p.percent ?? 0}%)` }}>
              <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
              <span className={cn("min-w-0 flex-1 break-words", p.done && "text-muted-foreground line-through")}>{p.name || "unnamed"}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{[p.hours > 0 && fmtH(p.hours), p.percent !== null && `${p.percent}%`].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
      <label className="flex min-h-7 items-center gap-2 text-xs">
        <Switch checked={!!w.inOrder} onCheckedChange={(c) => set((b) => setInOrder(b, c))} aria-label="Parts in order" />
        <span>
          In order <span className="text-muted-foreground">(each starts once the one above is done)</span>
        </span>
      </label>
      {w.repeat && w.inOrder && (
        <label className="flex min-h-7 items-center gap-2 text-xs">
          <Switch checked={!!w.overlap} onCheckedChange={(c) => set((b) => void (c ? (b.overlap = true) : delete b.overlap))} aria-label="Occurrences overlap" />
          <span>
            Occurrences overlap <span className="text-muted-foreground">(each starts without waiting for the one before; off: a missed one holds up the rest)</span>
          </span>
        </label>
      )}
    </>
  );
}

/** What this waits for, as rows (waits-table.tsx), and the shared task picker to add or remove more (no loops, not its own parent or parts). */
export function WaitsFor({ work: w, inputs, log, set }: { work: Work; inputs: PlanInput; log: LogEntry[]; set: SetWork }) {
  const after = w.after ?? [];
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <WaitsTable work={w} inputs={inputs} set={set} />
      <div className="flex flex-wrap items-center gap-1">
        <Button size="xs" variant="outline" className="border-dashed" onClick={() => setOpen(true)}>
          <Plus /> {after.length ? "Change" : "Pick"}
        </Button>
        {after.length === 0 && <span className="text-xs text-muted-foreground/70">nothing: it can start any time</span>}
      </div>
      {open && <WaitsForDialog work={w} inputs={inputs} log={log} onOpenChange={setOpen} onToggle={(id) => set((b) => (after.includes(id) ? stopWaitingFor(b, id) : waitFor(b, id)))} />}
    </div>
  );
}

/** Picks what a task waits for from the shared task list: tasks, and the groups and projects it could wait for as a whole. */
function WaitsForDialog({ work: w, inputs, log, onOpenChange, onToggle }: { work: Work; inputs: PlanInput; log: LogEntry[]; onOpenChange: (o: boolean) => void; onToggle: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const today = useToday();
  const after = w.after ?? [];
  // worked out once, not on every letter typed
  const choices = useMemo(() => waitChoices(inputs, w, log, today), [inputs, w, log, today]);
  const rows = findWaitChoices(choices, q, mode, today, inputs);
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{w.name || "This task"} waits for…</DialogTitle>
          <DialogDescription>Pick what has to be done before it starts (as many as you like). A project or group counts as done when everything in it is.</DialogDescription>
        </DialogHeader>
        <TaskList rows={rows} query={q} onQuery={setQ} today={today} autoFocus series={false} onPick={(r) => onToggle(r.w.id)} selected={(r) => after.includes(r.w.id)} />
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">{after.length ? `Waits for ${after.length}` : "Waits for nothing"}</span>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── how long ─────────────────────────

/** What its time is counted by, and the numbers of that; a fixed length has its own field (length-field.tsx). */
export function DemandRow({ w, set, isParent }: { w: Work; set: SetWork; isParent: boolean }) {
  const dm = w.demand;
  const planned = roundedUp(dm);
  return (
    <Row label={isParent ? "Its own time" : "Counted as"} title="Fixed: a total (10h). Rate: hours per day or week. Share: a part of whatever time is left. From content: items × hours each.">
      <NativeSelect
        aria-label="Demand type"
        value={dm.kind}
        onChange={(kind) =>
          set((b) => {
            sureLength(b);
            b.demand = demandAs(kind, b.demand, isParent);
          })
        }
        options={(Object.keys(KIND_LABEL) as Demand["kind"][]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
        className="w-full max-w-56 text-xs"
      />
      {(isParent || dm.kind !== "fixed") && <DemandEditor work={w} set={set} />}
      {isParent && ownTimeText(w) === null && <p className="text-muted-foreground">Usually 0h: the time comes from its parts.</p>}
      {planned !== null && <p className="text-muted-foreground">Planned as {fmtH(planned)}: plans use 15-minute slots.</p>}
    </Row>
  );
}

export function DemandEditor({ work, set }: { work: Work; set: SetWork }) {
  const dm = work.demand;
  const k = (s: string) => `dm-${s}-${work.id}`;
  switch (dm.kind) {
    case "fixed": {
      const ranged = dm.min !== undefined || dm.max !== undefined;
      const toggle = (
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" title="Let the plan shrink it toward a minimum when time is tight">
          <Switch
            checked={ranged}
            onCheckedChange={(on) => set((b) => setRanged(b, on))}
            aria-label="Range estimate"
          />
          Range
        </label>
      );
      if (!ranged)
        return (
          <div className="flex items-center gap-2">
            <DurationField className="flex-1" value={dm.hours} min={0} step={1} onChange={(v) => set((b) => giveLength(b, v), k("h"))} aria-label="Hours" />
            {toggle}
          </div>
        );
      // keep min ≤ plan ≤ max as any of them is edited
      const put = (which: "min" | "hours" | "max", v: number) =>
        set((b) => setInRange(b, which, v), k(which));
      return (
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <Field label="At least">
              <DurationField value={dm.min ?? dm.hours} min={0} step={0.25} onChange={(v) => put("min", v)} aria-label="At least" />
            </Field>
            <Field label="Plan">
              <DurationField value={dm.hours} min={0} step={0.25} onChange={(v) => put("hours", v)} aria-label="Planned hours" />
            </Field>
            <Field label="At most">
              <DurationField value={dm.max ?? dm.hours} min={0} step={0.25} onChange={(v) => put("max", v)} aria-label="At most" />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Shrinks toward &ldquo;at least&rdquo; when the plan is tight.</p>
            {toggle}
          </div>
        </div>
      );
    }
    case "rate":
      return (
        <div className="flex items-center gap-1.5">
          <DurationField
            className="flex-1"
            value={dm.hours}
            min={0}
            step={0.5}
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
          {dm.per === "week" && (
            <label className="flex items-center gap-1 text-xs text-muted-foreground" title="Hold every calendar week to its own total (a habit), instead of one total over the whole window">
              <input
                type="checkbox"
                checked={!!dm.each}
                onChange={(e) => set((b) => void (e.target.checked ? ((b.demand as typeof dm).each = true) : delete (b.demand as typeof dm).each))}
              />
              each week
            </label>
          )}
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
      const { base, total } = contentHours(dm);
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
              <DurationField
                className="w-20"
                value={it.hoursPerUnit}
                min={0}
                step={0.25}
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

// ───────────────────────── its sessions ─────────────────────────

/** Named times of day for `when`; anything else is a range of its own. */
const TIMES = [
  ["", "Any"],
  ["morning", "Morning"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
] as const;

export function SessionRows({ w, inputs, set, ask }: { w: Work; inputs: PlanInput; set: SetWork; ask: AskFor }) {
  const from = fromGroups(inputs.work, w.id); // what it would get from its parents
  const nested = w.parent !== undefined;
  const tag = (own: boolean, has: boolean) => !own && has && <span className="text-[11px] text-muted-foreground">from its group</span>;
  const when = w.when ?? from.when ?? "";
  const custom = !TIMES.some(([k]) => k === when);
  const mixing = w.mixing ?? from.mixing ?? inputs.modifiers.mixing;
  const askRange = () => {
    const [a0, b0] = (w.when && /^\d\d:\d\d-\d\d:\d\d$/.test(w.when) ? w.when : "18:00-22:00").split("-");
    void ask({
      title: `Time of day for ${w.name}`,
      fields: [
        { label: "From", value: a0, type: "time" },
        { label: "To", value: b0, type: "time" },
      ],
      check: ([a, b]) => (a && b && a < b ? null : "The end must be after the start."),
    }).then((r) => r && set((x) => void (x.when = `${r[0]}-${r[1]}`)));
  };
  const time = (on: boolean) => cn("min-h-7 flex-auto border-b-[3px] px-1 whitespace-nowrap text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-amber-400 bg-amber-400/25 font-semibold text-foreground" : "border-transparent bg-muted text-muted-foreground hover:text-foreground");
  return (
    <>
      <Row label="One sitting" title="How long one sitting is: a day's time for it is never split into pieces shorter than the first number, and is split once it is longer than the second. 0: no limit">
        <Line>
          <DurationField value={(w.sitting ?? from.sitting)?.min ?? 0} min={0} max={24} step={0.25} onChange={(v) => set((b) => setSitting(b, "min", v), `sit-${w.id}`)} className="w-20" aria-label="Sitting at least" />
          <span className="text-muted-foreground">–</span>
          <DurationField value={(w.sitting ?? from.sitting)?.max ?? 0} min={0} max={24} step={0.25} onChange={(v) => set((b) => setSitting(b, "max", v), `sit-${w.id}`)} className="w-20" aria-label="Sitting at most" />
          {tag(w.sitting !== undefined, from.sitting !== undefined)}
        </Line>
      </Row>
      <Row label="A day" title="On a day it is planned, it gets at least the first number (its shortest session) and never more than the second">
        <Line>
          <DurationField value={w.minSession ?? from.minSession ?? inputs.modifiers.minSession} min={0} step={0.25} onChange={(v) => set((b) => void (b.minSession = v), `mins-${w.id}`)} className="w-20" aria-label="Min session" />
          <span className="text-muted-foreground">–</span>
          <DurationField value={w.maxPerDay ?? from.maxPerDay ?? 24} min={0} max={24} step={0.5} onChange={(v) => set((b) => void (b.maxPerDay = v >= 24 ? undefined : v), `maxd-${w.id}`)} className="w-20" aria-label="Max per day" />
          <span className="text-[11px] text-muted-foreground">{(w.maxPerDay ?? from.maxPerDay ?? 24) >= 24 ? "no most" : "at most"}</span>
          {tag(w.minSession !== undefined || w.maxPerDay !== undefined, from.minSession !== undefined || from.maxPerDay !== undefined)}
        </Line>
      </Row>
      <Row label="Time of day" title="Which part of the day this goes in when the day is laid out. Only a preference: it never changes how many hours it gets">
        <div className="flex flex-wrap gap-0.5" role="radiogroup" aria-label="Time of day">
          {TIMES.map(([k, label]) => (
            <button key={label} type="button" role="radio" aria-checked={when === k} onClick={() => when !== k && set((b) => void (k ? (b.when = k) : delete b.when))} className={time(when === k)}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={custom} title="From one time to another" onClick={askRange} className={time(custom)}>
            {custom ? when : "Range…"}
          </button>
        </div>
        {tag(w.when !== undefined, from.when !== undefined)}
      </Row>
      <Row label="Spread" title="Spaced sittings, for reviews: at most one day with time for it in this many days running (2 = never two days in a row). 1 = no limit">
        <Line>
          <span className="text-muted-foreground">one day in</span>
          <span className="w-20">
            <NumField value={w.spread ?? from.spread ?? 1} min={1} max={30} step={1} onChange={(v) => set((b) => void (b.spread = v >= 2 ? Math.round(v) : undefined), `spread-${w.id}`)} aria-label="Spread" />
          </span>
          {tag(w.spread !== undefined, from.spread !== undefined)}
        </Line>
      </Row>
      <Row label="Mixing" title="Blocks: longer sessions, one thing per day (a preference). At the minimum it's a rule for short tasks: one with 1h30 or less left is done in one session, never spread over days. Mixed: shorter sessions shared with other tasks">
        <Line>
          <Slider className="min-w-24 flex-1" min={0} max={1} step={0.05} value={mixing} onValueChange={(v) => set((b) => void (b.mixing = v as number), `mix-${w.id}`)} aria-label="Mixing" />
          <span className="min-w-20 text-right">{mixLabel(mixing)}</span>
        </Line>
        {w.mixing === undefined && <span className="text-[11px] text-muted-foreground">{from.mixing !== undefined ? "from its group" : "the plan's"}</span>}
      </Row>
      {hasSessionRules(w) && (
        <Button size="xs" variant="ghost" className="justify-self-start" onClick={() => set(clearSessionRules)}>
          {nested ? "Inherit session rules" : "Use default session rules"}
        </Button>
      )}
    </>
  );
}

// ───────────────────────── in the plan ─────────────────────────

export function PriorityRow({ w, inputs, set }: { w: Work; inputs: PlanInput; set: SetWork }) {
  const from = fromGroups(inputs.work, w.id).priority;
  const priority = w.priority ?? from ?? 1;
  const nested = w.parent !== undefined;
  return (
    <Row label="Priority" title="When there is not enough time, lower priority is cut first; when there is spare time, higher priority gets it first">
      <Line>
        <Slider className="min-w-24 flex-1" min={0.2} max={3} step={0.1} value={priority} onValueChange={(v) => set((b) => void (b.priority = v as number), `prio-${w.id}`)} aria-label="Priority" />
        <span className="w-10 text-right font-medium tabular-nums">×{priority.toFixed(1)}</span>
        {w.priority !== undefined && <ClearButton label={nested ? "Inherit priority" : "Reset priority"} onClick={() => set((b) => void delete b.priority)} />}
        {w.priority === undefined && from !== undefined && <span className="text-[11px] text-muted-foreground">from its group</span>}
      </Line>
    </Row>
  );
}

/** Its project: pressed, the projects to pick from, or a new one. */
export function ProjectRow({ w, inputs, log, update }: { w: Work; inputs: PlanInput; log: LogEntry[]; update: Update }) {
  const [open, setOpen] = useState(false);
  const project = w.parent ? projectOfTask(inputs.work, w.id) : undefined;
  return (
    <Row label="Project">
      <button type="button" aria-expanded={open} title="Move this task to another project" onClick={() => setOpen((o) => !o)} className={cn("flex min-h-7 max-w-full items-center gap-1.5 self-start rounded-md border px-2 text-left outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring", project ? "border-input bg-card" : "border-dashed border-input text-muted-foreground")}>
        {project && <span className="size-2 shrink-0 rounded-full" style={{ background: project.color }} aria-hidden />}
        <span className="min-w-0 break-words">{w.parent ? (project?.name ?? "?") : "No project"}</span>
        <ChevronDown className="size-3 shrink-0" />
      </button>
      {open && (
        <ProjectList
          projects={projectsToPick(inputs, log)}
          value={project?.id ?? null}
          allowNone
          onPick={(id) => {
            update((d) => putInProject(d, w.id, id));
            setOpen(false);
          }}
          onNew={(name) => {
            update((d) => putInNewProject(d, w.id, name));
            setOpen(false);
          }}
        />
      )}
    </Row>
  );
}

export function mixLabel(m: number) {
  return m <= 0 ? "minimum: short tasks in one go" : m < 0.34 ? "big blocks" : m > 0.66 ? "interleaved" : "balanced";
}
