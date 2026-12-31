"use client";

import { Check, Clock, Flag, GripVertical, Plus, SlidersHorizontal, X } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { toggleDone } from "@/logic/log-edits";
import type { RecordLog } from "@/logic/session";
import { addBar, addStep, jumps, moveStep, placeStep, removeStep, renameStep, repeats, setAgain, setMark, setStepMax, startsAgain, stepAskDropped, stepName, stepsNow, stepsToAsk, toggleStep, typedStep, type RowMarks, type StepNow } from "@/logic/steps";
import { canSplit, fitSteps, setStepMinutes, splitDialog, stepTimes, timesOpen, type StepTimes } from "@/logic/steps-split";
import { giveLength } from "@/logic/length";
import { fmtMin } from "@/core/schedule";
import { DurationField } from "./fields";
import type { Switch as Setting } from "@/logic/switches";
import { useDraftText } from "./use-draft-text";
import { useNow, useToday } from "./use-now";
import { useSwitch } from "./use-stores";

/** Progress you mark yourself (logic/steps.ts; DESIGN §8.12): the ring and tint on rows, a task's checklist, and the line after a check-in. */

/** How much is marked, as a ring in the project's colour; grey when nothing was marked for a while. */
export function StepRing({ part, stale, color, title, className }: { part: number; stale?: boolean; color: string; title?: string; className?: string }) {
  const r = 6;
  const round = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 16 16" className={cn("size-3.5 shrink-0 -rotate-90", className)} role="img" aria-label={title ?? `Marked ${Math.round(part * 100)}%`} data-testid="step-ring" data-stale={stale || undefined}>
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2.5" className="stroke-foreground/15" />
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2.5" strokeDasharray={`${round * Math.min(1, part)} ${round}`} style={{ stroke: stale ? "var(--color-muted-foreground)" : color }} />
    </svg>
  );
}
/** A row's own ring, if it has one. */
export const RowRing = ({ marks }: { marks: RowMarks | null | undefined }) => (marks?.ring ? <StepRing {...marks.ring} color={marks.color} title={marks.says} /> : null);

/** The time done of a task, as a light tint behind its row (globals.css `row-tint`: more of it with the pointer on it). */
export const tint = (m: RowMarks | null | undefined): { className?: string; style?: CSSProperties } =>
  m?.time ? { className: "row-tint", style: { "--tint": m.color, "--done": `${m.time * 100}%` } as CSSProperties } : {};

/** "time 50% · marked 20%", on the row's top edge with the pointer on it: over nothing, so nothing moves. */
export const RowSays = ({ marks }: { marks: RowMarks | null | undefined }) =>
  marks ? (
    <span aria-hidden className="pointer-events-none absolute -top-2 right-2 z-10 rounded border border-border bg-popover px-1 text-[10px] leading-4 text-muted-foreground tabular-nums opacity-0 transition-opacity group-hover/row:opacity-100">
      {marks.says}
    </span>
  ) : null;

/** The view's own switch for the ring and the tint. */
export function RowMarksSwitch({ of, id }: { of: Setting; id: "progress-today" | "progress-tasks" }) {
  const on = useSwitch(of);
  return (
    <Button size="icon-xs" variant={on ? "secondary" : "ghost"} aria-pressed={on} aria-label="How far tasks are, on their rows" title={on ? "Rows show the time done as a tint, and what you marked as a ring: press to hide both" : "Show on each row the time done as a tint, and what you marked as a ring"} onClick={() => runCommand(`${id}-${on ? "off" : "on"}`)}>
      <StepRing part={0.65} color="currentColor" title="" />
    </Button>
  );
}

/** Ticked or not: the same box everywhere here. */
function Tick({ s, onClick }: { s: StepNow; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={s.done} aria-label={`Tick: ${stepName(s)}`} onClick={onClick} className={cn("flex size-4 shrink-0 items-center justify-center rounded border", s.done ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300" : "border-border hover:border-foreground/50")}>
      {s.done && <Check className="size-3" />}
    </button>
  );
}

/** A bar: dragged, or its number typed. The mark is made when it's let go, so a drag is one. */
function Bar({ s, onSet, color, compact, narrow }: { s: StepNow; onSet: (v: number) => void; color?: string; compact?: boolean; /** its row has a time too */ narrow?: boolean }) {
  const [held, setHeld] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const v = held ?? s.value;
  const keep = () => {
    const n = text === null ? NaN : Number(text.replace(",", "."));
    setText(null);
    if (text?.trim() && Number.isFinite(n) && n !== s.value) onSet(n);
  };
  const one = (x: number | readonly number[]) => (Array.isArray(x) ? x[0] : (x as number));
  return (
    <>
      <Slider
        aria-label={`How far: ${stepName(s)}`}
        className={cn("flex-1", narrow ? "min-w-10" : "min-w-20", compact && "max-w-48")}
        style={color ? ({ "--primary": color, "--color-primary": color } as CSSProperties) : undefined}
        min={0}
        max={s.max}
        step={s.max <= 2 ? 0.1 : 1}
        value={[v]}
        onValueChange={(x) => setHeld(one(x))}
        onValueCommitted={(x) => (setHeld(null), one(x) !== s.value && onSet(one(x)))}
      />
      <span className="flex shrink-0 items-center gap-0.5 tabular-nums">
        <input
          inputMode="decimal"
          aria-label={`Now at: ${stepName(s)}`}
          value={text ?? String(Math.round(v * 100) / 100)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={keep}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              keep();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              setText(null);
              onSet(Math.min(s.max, Math.max(0, s.value + (e.key === "ArrowUp" ? 1 : -1))));
            }
          }}
          className="h-6 w-9 rounded border border-transparent bg-transparent px-1 text-right hover:border-border focus:border-border focus:outline-none"
        />
      </span>
    </>
  );
}

/** The checklist and bars of a task, in its panel. With none: one quiet line to begin with. */
export function StepsSection({ w, id, inputs, log, set, record, today, color }: { /** the task the list is written on */ w: Work; /** what is shown: the task, or an occurrence of it */ id: string; inputs: PlanInput; log: LogEntry[]; set: (fn: (w: Work) => void, key?: string) => void; record: RecordLog; today: ISODate; color: string }) {
  const [text, setText] = useState("");
  const now = stepsNow(inputs.work, log, id);
  const box = useRef<HTMLDivElement>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const add = () => {
    const s = typedStep(text);
    if (!s) return;
    set((x) => void addStep(x, s, today));
    setText("");
  };
  const bar = () => {
    // the same edit on a copy says which one it makes, to put the keys on it
    setFresh(addBar(structuredClone(w), today));
    set((x) => void addBar(x, today));
  };
  // Alt+↑↓ moves an item; the keys stay on it
  const move = (s: StepNow, dir: -1 | 1) => set((x) => moveStep(x, s.id, dir));
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const again = repeats(inputs.work, w);
  const timed = useSyncExternalStore(timesOpen.subscribe, timesOpen.get, () => false);
  const times = timed && now && !now.finished && w.steps ? stepTimes(w, now.items) : null;
  return (
    <div ref={box} className="flex flex-col gap-1 text-xs" role="group" aria-label="Checklist" data-steps>
      {now && (
        <ul className="flex flex-col gap-0.5" aria-label="Checklist items">
          {now.items.map((s, i) => (
            <StepRow
              key={s.id}
              s={s}
              time={times?.items[i]}
              color={color}
              over={over === s.id && drag !== s.id}
              onDrag={(what) => {
                if (what === "start") setDrag(s.id);
                else if (what === "over") setOver(drag ? s.id : null);
                else {
                  if (what === "drop" && drag && drag !== s.id) set((x) => placeStep(x, drag, s.id));
                  setDrag(null);
                  setOver(null);
                }
              }}
              fresh={fresh === s.id} onFresh={() => setFresh(null)} onMark={(v) => record(setMark(id, s, v, today))} onTick={() => record(toggleStep(id, s, today))} onMove={(dir) => move(s, dir)} set={set} />
          ))}
        </ul>
      )}
      <div className="flex items-center gap-1">
        <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          data-step-new
          value={text}
          placeholder={now ? "New item" : "Checklist item"}
          aria-label="New item"
          title="Something to tick; “Slides 0/40” is a bar"
          onChange={(e) => setText(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
          className="h-7 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 hover:border-border focus:border-border focus:outline-none"
        />
        <Button size="icon-xs" variant="ghost" aria-label="Add a bar" title="A bar for how far you are: slides, pages, percent" onClick={bar}>
          <SlidersHorizontal />
        </Button>
        {now && !now.finished && (
          <Button size="icon-xs" variant={timed ? "secondary" : "ghost"} aria-label="Time for each item" aria-pressed={timed} title="How long each item takes, in its row" onClick={() => timesOpen.set(!timed)}>
            <Clock />
          </Button>
        )}
      </div>
      {times && <StepTimesSum w={w} t={times} now={now!.items} set={set} canSplit={canSplit(inputs, w)} />}
      {now?.all && !now.finished && (
        <Button size="xs" className="self-start" onClick={() => record(toggleDone(log, id, today))}>
          <Flag /> Everything is ticked: finish the task
        </Button>
      )}
      {now?.finished && <span className="text-muted-foreground">The task is finished, so it shows complete. Your own marks are kept.</span>}
      {now && again && w.steps && (
        <label className="flex items-center gap-2 text-muted-foreground">
          <Switch checked={startsAgain(w.steps)} onCheckedChange={(on) => set((x) => setAgain(x, on))} aria-label="Starts again each time" />
          Starts again each time
        </label>
      )}
    </div>
  );
}

/** Under the list while the times show: what they come to against the task's length, and making the items subtasks. */
function StepTimesSum({ w, t, now, set, canSplit: split }: { w: Work; t: StepTimes; now: StepNow[]; set: (fn: (w: Work) => void, key?: string) => void; canSplit: boolean }) {
  const off = t.length !== null && t.sum > 0 && t.sum !== t.length;
  return (
    <div className="flex flex-col gap-1" role="group" aria-label="Their time together">
      {t.says && <span className={cn("tabular-nums", t.length !== null && t.sum > t.length ? "text-amber-300" : "text-muted-foreground")}>{t.says}</span>}
      <div className="flex flex-wrap gap-1">
        {off && w.demand.kind === "fixed" && !w.workDays && (
          <Button size="xs" variant="outline" onClick={() => set((x) => giveLength(x, t.make / 60))}>
            Make the task {fmtMin(t.make)}
          </Button>
        )}
        {off && t.whole && (
          <Button size="xs" variant="outline" onClick={() => set((x) => fitSteps(x, now))}>
            Fit them in {fmtMin(t.length!)}
          </Button>
        )}
        {!t.whole && t.length !== null && (
          <Button size="xs" variant="outline" onClick={() => set((x) => fitSteps(x, now, true))}>
            Share {fmtMin(t.length)} equally
          </Button>
        )}
        {split && (
          <Button size="xs" variant="outline" onClick={() => splitDialog.open(w.id)}>
            Make them subtasks…
          </Button>
        )}
      </div>
    </div>
  );
}

function StepRow({ s, time, color, over, onDrag, fresh, onFresh, onMark, onTick, onMove, set }: { s: StepNow; /** how long it takes, while the times show */ time?: StepTimes["items"][number]; color: string; /** something is dragged over it */ over: boolean; onDrag: (what: "start" | "over" | "drop" | "end") => void; fresh: boolean; onFresh: () => void; onMark: (v: number) => void; onTick: () => void; onMove: (dir: -1 | 1) => void; set: (fn: (w: Work) => void, key?: string) => void }) {
  const name = useDraftText(s.name, (v) => (v.trim() || s.bar ? set((x) => renameStep(x, s.id, v.trim()), `step-${s.id}`) : false));
  const [max, setMax] = useState<string | null>(null);
  const keepMax = () => {
    const n = Number(max);
    setMax(null);
    if (max !== null && n > 0 && n !== s.max) set((x) => setStepMax(x, s.id, n));
  };
  return (
    <li
      className={cn("group/step flex min-h-7 flex-wrap items-center gap-x-1.5 rounded pr-0.5 hover:bg-muted/40", over && "ring-1 ring-sky-400/70")}
      onDragOver={(e) => (e.preventDefault(), onDrag("over"))}
      onDrop={(e) => (e.preventDefault(), onDrag("drop"))}
      onKeyDown={(e) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        e.stopPropagation();
        onMove(e.key === "ArrowUp" ? -1 : 1);
      }}
    >
      <span
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", stepName(s));
          e.dataTransfer.effectAllowed = "move";
          onDrag("start");
        }}
        onDragEnd={() => onDrag("end")}
        title="Drag to move it (Alt+Up and Alt+Down in its name)"
        aria-label={`Drag ${stepName(s)}`}
        className="-mr-1 flex w-3 shrink-0 cursor-grab justify-center text-muted-foreground opacity-0 group-focus-within/step:opacity-60 group-hover/step:opacity-60 active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" />
      </span>
      <Tick s={s} onClick={onTick} />
      <input
        value={name.value}
        autoFocus={fresh}
        onFocus={onFresh}
        onChange={name.onChange}
        onBlur={name.onBlur}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          name.flush();
          // on to the next one, as in any list
          e.currentTarget.closest("[data-steps]")?.querySelector<HTMLInputElement>("[data-step-new]")?.focus();
        }}
        placeholder={s.bar ? "What? Slides, pages…" : "Item"}
        aria-label={`Name: ${stepName(s)}`}
        className={cn("h-6 min-w-14 rounded border border-transparent bg-transparent px-1 hover:border-border focus:border-border focus:outline-none", s.bar ? (time ? "w-20 shrink" : "w-28 shrink") : "flex-1", s.done && "text-muted-foreground line-through")}
      />
      {s.bar && (
        <>
          <Bar s={s} color={color} onSet={onMark} narrow={!!time} />
          <span className="flex shrink-0 items-center whitespace-nowrap text-muted-foreground tabular-nums">
            of
            <input
              inputMode="numeric"
              aria-label={`Out of: ${stepName(s)}`}
              title={s.counted ? "What the task's length counts, and follows it. Type another to have its own" : "How many there are"}
              value={max ?? String(s.max)}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setMax(e.target.value)}
              onBlur={keepMax}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), keepMax())}
              className="ml-0.5 h-6 w-9 rounded border border-transparent bg-transparent px-1 hover:border-border focus:border-border focus:outline-none"
            />
          </span>
        </>
      )}
      {time && (
        <span className="shrink-0" title={time.each ?? undefined}>
          <DurationField unit="m" value={time.minutes ?? 0} min={0} presets={[]} placeholder="time" onChange={(m) => set((x) => setStepMinutes(x, s.id, m), `step-time-${s.id}`)} className="w-16" aria-label={`Time for ${stepName(s)}`} />
        </span>
      )}
      <span className="flex opacity-0 group-focus-within/step:opacity-100 group-hover/step:opacity-100">
        <Button size="icon-xs" variant="ghost" aria-label={`Remove: ${stepName(s)}`} title="Remove it (Undo brings it back, with its marks)" onClick={() => set((x) => removeStep(x, s.id))}>
          <X />
        </Button>
      </span>
      {time?.tight && (
        <span className="basis-full pr-7 pb-0.5 text-right text-amber-300 tabular-nums" title="Hardly realistic: less than a minute for each">
          {time.each}
        </span>
      )}
    </li>
  );
}

/** After Done or Stop, for a task with a list: where are you now? One line, that goes by itself. */
export function StepAsk({ inputs, log, record, today, onOpen, className }: { inputs: PlanInput; log: LogEntry[]; record: RecordLog; today: ISODate; onOpen: (workId: string) => void; className?: string }) {
  const dropped = useSyncExternalStore(stepAskDropped.subscribe, stepAskDropped.get, () => null);
  const a = stepsToAsk(inputs, log, useToday(), useNow(), dropped);
  if (!a) return null;
  const open = a.now.items.filter((s) => !s.done);
  const bar = open.find((s) => s.bar);
  const ticks = open.filter((s) => !s.bar).slice(0, 3);
  const more = open.length - ticks.length - (bar ? 1 : 0);
  const put = (s: StepNow, v: number) => record(setMark(a.workId, s, v, today));
  return (
    <div role="group" aria-label={`How far is ${a.name}`} className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border/60 px-2 py-1 text-xs", className)}>
      <button type="button" className="min-w-0 truncate text-muted-foreground hover:text-foreground hover:underline" title="Open the task" onClick={() => onOpen(a.workId)}>
        {a.name}
      </button>
      {bar && (
        <span className="flex min-w-48 flex-1 items-center gap-1">
          <span>{stepName(bar)}</span>
          <Bar s={bar} compact onSet={(v) => put(bar, v)} />
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">of {bar.max}</span>
          {jumps(bar.max).map((n) => (
            <Button key={n} size="xs" variant="outline" onClick={() => put(bar, bar.value + n)}>
              +{n}
            </Button>
          ))}
        </span>
      )}
      {ticks.map((s) => (
        <Button key={s.id} size="xs" variant="outline" title="Tick it" onClick={() => record(toggleStep(a.workId, s, today))}>
          <Check /> {s.name}
        </Button>
      ))}
      {more > 0 && <span className="text-muted-foreground">+{more}</span>}
      {!open.length && (
        <Button size="xs" onClick={() => record(toggleDone(log, a.workId, today))}>
          <Flag /> Everything is ticked: finish the task
        </Button>
      )}
      <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label="Not now" title="Not now" onClick={() => stepAskDropped.set(a.id)}>
        <X />
      </Button>
    </div>
  );
}
