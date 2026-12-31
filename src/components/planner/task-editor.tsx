"use client";

import { TimeField } from "./pickers";
import { hasAnimationPart, ProjectAnimation } from "./progress-animation";
import { ArrowDown, ArrowUp, Bell, CalendarDays, Check, Flag, MapPin, Plus, Trash2, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { rovingKey, useRoving } from "./roving";
import { useDraftText } from "./use-draft-text";
import { PlaceDialog } from "./place-dialog";
import { selectTask } from "@/logic/selection";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { addDays, formatShort, type ISODate } from "@/core/dates";
import { Tomato } from "./pomodoro-face";
import { StopField } from "./repeat-stop-field";
import { toClock, toMinutes } from "@/core/events";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import { useNow, useToday } from "./use-now";
import type { PlanInput, Work } from "@/core/schema";
import { PacePart } from "./pace";
import { StepsSection } from "./steps";
import { stepsOwner } from "@/logic/steps";
import { MovedParts, StartNow, WaitingNote } from "./waiting-note";
import type { PlannedBlock } from "@/core/task-rows";
import { cn } from "@/lib/utils";
import { DateField, DurationField } from "./fields";
import { LengthField } from "./length-field";
import { runCommandOn } from "@/logic/commands";
import { toggleReminder } from "@/logic/checklist";
import { toggleDone } from "@/logic/log-edits";
import { seriesOfTask, stopSeriesAt } from "@/logic/repeat-stop";
import { blockToFix, canStep, endedUp, endedUpAt, fixAt, fixedText, removeFromPlan, stepTask, taskDetails, type Fact } from "@/logic/task-details";
import { placeTasks, unfix } from "@/logic/task-edits";
import { taskInfoLookup } from "@/logic/task-info";
import { canBeEvery, canTake, clearDeadline, countFromDone, deadlineNotes, dueBefore, hasSetDay, knowTheDay, onlyWhile, putOrClear, reminderSettings, remindDays, setDoneWhenOver, setEvery, setHowOften, setMinutes, setOnCommute, setOnWeekdays, setPickAhead, setPickEach, setRemindDays, setReminder, setTimeDay, setTimeRange, setTimeStart, setWhen, toggleOnlyWhile, togglePlace, whenOf, whereItCanBe, type When } from "@/logic/task-settings";
import { taskDayRefs } from "@/logic/typed-fields";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import { DayChips } from "./week-pattern";
import type { Mutator, RecordLog } from "@/logic/session";
import type { BlockAction } from "@/logic/blocks";
import { moreSettings, onMoreSettings, setMoreSettings } from "@/logic/task-panel";
import { Keycap } from "./key-hints";
import { useKeymap } from "./use-stores";
import { TaskName } from "./task-name";

type SetWork = (fn: (b: Work) => void, key?: string) => void;

const small = "h-7 rounded-md border border-border bg-transparent px-1 text-xs";

/**
 * When a task happens. Planned by shed (the usual case: it fits the task
 * around your day), at a time you set (a meeting that is work), or at a time
 * you'll pick later (and maybe a day you already know). See core/set-time.ts.
 */
export function WhenField({ w, set, today, replanToday, repeats }: { w: Work; set: SetWork; today: ISODate; replanToday?: () => void; repeats?: boolean }) {
  const [expand, setExpand] = useState(false);
  // a repeating task: each occurrence is planned, or picked each time (pickDay, asked ahead like a set time's reminder)
  if (repeats) return <RepeatWhen w={w} set={set} />;
  const mode = whenOf(w);
  const fixedLength = w.demand.kind === "fixed";
  const st = w.setTime ?? {};
  // a change to today's times re-plans the rest of today around it
  const touch = (date: ISODate | undefined) => date === today && replanToday?.();
  const choose = (m: When) => set((b) => setWhen(b, m, today));
  return (
    <div className="flex flex-col gap-1.5 text-xs" aria-label="When">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="When it happens">
        {(
          [
            ["plan", "Plan it for me", "shed fits it around your day, before its deadline"],
            ["set", "At a set time", "A day and time agreed with someone: a meeting, an appointment, picking something up"],
            ["later", "I'll pick the time later", "Happens at a time you don't know yet: you're asked to pick it, and the time is kept free meanwhile"],
          ] as const
        ).map(([k, label, tip]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={mode === k}
            title={tip}
            disabled={k !== "plan" && !fixedLength}
            onClick={() => {
              choose(k);
              touch(st.date);
            }}
            className={cn("rounded-md border px-2 py-1 disabled:opacity-40", mode === k ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      {!fixedLength && <span className="text-muted-foreground">A set time needs a length: give it fixed hours first.</span>}
      {mode === "set" && (
        <div className="flex flex-wrap items-center gap-1">
          <DateField className="w-36" value={st.date ?? today} onChange={(v) => (set((b) => setTimeDay(b, v)), touch(v))} aria-label="Day" />
          <Button size="xs" variant={st.date === today ? "secondary" : "ghost"} onClick={() => (set((b) => setTimeDay(b, today)), touch(today))}>
            Today
          </Button>
          <Button size="xs" variant={st.date === addDays(today, 1) ? "secondary" : "ghost"} onClick={() => set((b) => setTimeDay(b, addDays(today, 1)))}>
            Tomorrow
          </Button>
          <span className="text-muted-foreground">at</span>
          <TimeField
            step={300}
            value={st.start ?? ""}
            onChange={(e) => e.target.value && (set((b) => setTimeStart(b, e.target.value), `time-${w.id}`), touch(st.date))}
            className={small}
            aria-label="Time"
          />
          {fixedLength && st.start && <ExpandButton open={expand} onToggle={() => setExpand((x) => !x)} />}
        </div>
      )}
      {mode === "set" && expand && fixedLength && st.start && (
        // the whole task at a set time: its length is the task's length
        <TimeRangeField
          value={{ start: toMinutes(st.start), end: toMinutes(st.start) + Math.round((w.demand.kind === "fixed" ? w.demand.hours : 1) * 60) }}
          onChange={(r) => {
            set((b) => setTimeRange(b, r), `time-${w.id}`);
            touch(st.date);
          }}
        />
      )}
      {mode === "later" && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={!!st.date} onChange={(e) => set((b) => knowTheDay(b, e.target.checked, today))} />I know the day
            </label>
            {st.date && <DateField className="w-36" value={st.date} onChange={(v) => set((b) => setTimeDay(b, v))} aria-label="Day" />}
            {!st.date && <span className="text-muted-foreground">any day before its deadline</span>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">Remind me</span>
            <DurationField
              unit="d"
              allow={["d", "w"]}
              value={remindDays(w)}
              min={0}
              max={60}
              step={1}
              presets={[0, 1, 2, 3, 7]}
              onChange={(v) => set((b) => setRemindDays(b, v), `remind-${w.id}`)}
              className="w-20"
              aria-label="Days before to remind"
            />
            <span className="text-muted-foreground">before (in Today: Pick a time)</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** When for a repeating task: plan each one, or pick each one's day and time (asked N days ahead). */
function RepeatWhen({ w, set }: { w: Work; set: SetWork }) {
  const later = !!w.pickDay;
  return (
    <div className="flex flex-col gap-1.5 text-xs" aria-label="When">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="When each one happens">
        {(
          [
            [false, "Plan each one for me", "shed fits each one around that day or week"],
            [true, "I'll pick each one's time", "A session whose day and time are decided each time: you're asked ahead to pick it"],
          ] as const
        ).map(([k, label, tip]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={later === k}
            title={tip}
            onClick={() => set((b) => setPickEach(b, k))}
            className={cn("rounded-md border px-2 py-1", later === k ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      {w.pickDay && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Remind me</span>
          <DurationField
            unit="d"
            allow={["d", "w"]}
            value={w.pickDay.ahead}
            min={0}
            max={60}
            step={1}
            presets={[0, 1, 2, 3, 7]}
            onChange={(v) => set((b) => setPickAhead(b, v), `remind-${w.id}`)}
            className="w-20"
            aria-label="Days before to remind"
          />
          <span className="text-muted-foreground">before each one (in Today: Pick a time)</span>
        </div>
      )}
    </div>
  );
}

/**
 * Which routines' days it may be planned on (`where`, inherited): none ticked = any day. "Clean the bike"
 * only while Default, never on the Brazil trip.
 */
export function WhereField({ w, inputs, set }: { w: Work; inputs: PlanInput; set: SetWork }) {
  const { routines, from, says } = onlyWhile(w, inputs);
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Only while" data-roving>
      {routines.map(({ name: n, on }) => (
        <button
          key={n}
          type="button"
          aria-pressed={on}
          onClick={() => set((b) => toggleOnlyWhile(b, n, from))}
          className={cn("rounded-md border px-2 py-0.5", on ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
        >
          {n}
        </button>
      ))}
      <span className="text-muted-foreground">{says}</span>
    </div>
  );
}

/** Where it happens: places the plan knows; several = not decided yet. */
export function PlacesField({ w, inputs, set }: { w: Work; inputs: PlanInput; set: SetWork }) {
  const at = whereItCanBe(w, inputs);
  if (!at) return <span className="text-xs text-muted-foreground">Add places (Setup → Places) to plan commutes around it.</span>;
  return (
    <div className="flex flex-col gap-1 text-xs" aria-label="Where">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Places" data-roving>
        {at.places.map(({ name: p, on, trip }) => (
          <button
            key={p}
            type="button"
            aria-pressed={on}
            onClick={() => set((b) => togglePlace(b, p, inputs))}
            className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", on ? "border-emerald-400 bg-emerald-500/15 text-emerald-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            <MapPin className="size-3" />
            {p}
            {trip && <span className="text-[10px] text-muted-foreground">{trip}</span>}
          </button>
        ))}
      </div>
      {at.commutes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="On a commute" data-roving>
          {at.commutes.map((c) => (
            <button
              key={`${c.from}|${c.to}`}
              type="button"
              aria-pressed={c.on}
              title={`It can be done on the commute ${c.from} → ${c.to} (${c.time} of it is time to work, only for tasks allowed there)`}
              onClick={() => set((b) => setOnCommute(b, c, !c.on))}
              className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", c.on ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {c.from} → {c.to}
              <span className="text-[10px] text-muted-foreground">{c.time} work</span>
            </button>
          ))}
        </div>
      )}
      {at.notes.map((n) => (
        <span key={n} className="text-muted-foreground">
          {n}
        </span>
      ))}
    </div>
  );
}

/** Where a task ended up: its next blocks, each a way to that day. */
export function WhereItEndedUp({ blocks, today, onShowDay, max = 4 }: { blocks: PlannedBlock[]; today: ISODate; onShowDay?: (date: ISODate) => void; max?: number }) {
  const [all, setAll] = useState(false);
  if (!blocks.length) return <span className="text-xs text-muted-foreground">Not planned anywhere ahead.</span>;
  // far blocks (planned by week) by month: "~3h in Mar 2027"
  const items = endedUp(blocks);
  const shown = all ? items : items.slice(0, max);
  return (
    <ul className="flex flex-wrap gap-1 text-xs" aria-label="Where it ended up" data-keylist>
      {shown.map((it, i) => {
        const b = endedUpAt(it, today);
        return (
        <li key={i}>
          <button
            type="button"
            disabled={!onShowDay}
            onClick={() => onShowDay?.(b.date)}
            title={b.rough ? `Planned by week this far out, so its days aren't set yet${onShowDay ? ". Show the first" : ""}` : onShowDay ? "Show this day" : undefined}
            className={cn("flex items-center gap-1 rounded border border-border px-1.5 py-0.5 tabular-nums hover:bg-muted disabled:hover:bg-transparent", b.outside && "border-red-400/60")}
          >
            <CalendarDays className="size-3 text-muted-foreground" />
            {b.text}
            {b.pinned && <span className="text-[10px] text-muted-foreground">set</span>}
          </button>
        </li>
        );
      })}
      {items.length > max && (
        <li>
          <button type="button" className="px-1 text-muted-foreground underline-offset-2 hover:underline" onClick={() => setAll((v) => !v)}>
            {all ? "fewer" : `+${items.length - max} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

/**
 * Edit a task, from anywhere (Today, the task browser, Projects, the
 * calendar): a panel to the side (a sheet at the bottom on a phone) with
 * everything you usually change, where it ended up, and the rest folded away.
 */

export function TaskEditor(p: {
  workId: string;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  onClose: () => void;
  /** pin it: a tab of its own that stays on this task (the Selection view, dock.ts) */
  onPin?: () => void;
  /** the block picked (in any view): shown at the top, with what can be done to it (block-actions.tsx) */
  block?: { date: ISODate; start: number; end: number; status?: string };
  blockActions?: BlockAction[];
  /** open a day in the calendar */
  onShowDay?: (date: ISODate) => void;
  /** show it in Projects */
  onJump?: (id: string) => void;
  /** more settings (Projects' details), folded */
  more?: React.ReactNode;
  /** in a panel (the Selection view, dock.ts) instead of floating over the page */
  docked?: boolean;
}) {
  const km = useKeymap();
  // More settings stays as you last left it, for every task (one Selection, 13 Dec 2026)
  const moreOpen = useSyncExternalStore(onMoreSettings, moreSettings, () => false);
  const setMoreOpen = setMoreSettings;
  const today = useToday();
  const nowMinute = useNow();
  const { inputs, sched, workId } = p;
  const t = taskDetails(inputs, sched, p.log, workId, today, nowMinute);
  const { w, generated, summed, done, name, isParent } = t;
  // fixing one block of it at a day and time (fixed.ts)
  const toFix = blockToFix(t, p.block, today);
  const [pinDate, setPinDate] = useState(toFix.date);
  const [pinStart, setPinStart] = useState(toFix.start);
  const [pinExpand, setPinExpand] = useState(false);
  const [pinHours, setPinHours] = useState(toFix.hours);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // used here: the marked blocks (mark-bar.tsx) stay for the next Esc
      e.preventDefault();
      p.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  const set: SetWork = (fn, key) =>
    p.update((d) => {
      const x = d.work.find((y) => y.id === workId);
      if (x) fn(x);
    }, key);
  // its checklist: on the repeating task, for an occurrence of it
  const listed = isParent && !w?.steps ? undefined : stepsOwner(inputs.work, workId);
  // an open panel makes its task the selected one (commands on "the task", selection.ts)
  useEffect(() => {
    if (w) selectTask(w.id);
  }, [w?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [placing, setPlacing] = useState(false);
  // each button group is one Tab stop; arrows inside (roving.ts)
  const panelRef = useRef<HTMLElement>(null);
  useRoving(panelRef);
  // typed text reaches the plan after a pause (use-draft-text.ts); an empty name is never saved
  const nameText = useDraftText(name, (v) => (v.trim() ? set((x) => void (x.name = v), `name-${workId}`) : false));
  const notesText = useDraftText(w?.notes ?? "", (v) => set((x) => putOrClear(x, "notes", v), `notes-${workId}`));
  const replanToday = () => p.update((d) => void (d.replanFrom = today));
  const finish = () => p.record(toggleDone(p.log, workId, today));
  // an occurrence of a repeating task: the repeat can stop here (core/repeat-stop.ts)
  const series = summed ? null : seriesOfTask(inputs.work, workId);
  const stopHere = (before: boolean) => series && void stopSeriesAt(series, before, { inputs, update: p.update, onGone: p.onClose });
  const remove = () => removeFromPlan({ inputs, update: p.update, onGone: p.onClose }, workId, name);

  return (
    <>
      {!p.docked && <button type="button" aria-label="Close" className="fixed inset-0 z-30 cursor-default bg-black/20 sm:bg-transparent" onClick={p.onClose} />}
      <aside
        ref={panelRef}
        onKeyDown={rovingKey}
        data-area={p.docked ? undefined : "Task panel"}
        role={p.docked ? "region" : "dialog"}
        aria-label={`Edit ${name}`}
        className={
          p.docked
            ? "flex flex-col gap-3 p-3 text-sm"
            : "fixed inset-x-2 bottom-2 z-40 flex max-h-[80vh] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-4 text-sm shadow-xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-[26rem]"
        }
      >
        {/* where it is, with its colour and the panel's buttons; the name below has the whole width, and wraps (user, 31 Dec 2026) */}
        <div className="flex flex-col gap-1">
          <div className="flex items-start gap-2">
            <span className="mt-1.5 inline-block size-3 shrink-0 rounded-full" style={{ background: t.color }} />
            <div className="flex min-h-6 min-w-0 flex-1 flex-col justify-center">
              {w && !generated ? (
                // where it is in the tree: its parents, its place among their parts, and moving it
                <span className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground" role="toolbar" aria-label="Where it is">
                  <span className="truncate" title="Where it is in Tasks">
                    {t.place}
                  </span>
                  <button type="button" aria-label="Move up" title="Move up (past its first sibling, into the project or group above)" disabled={!canStep(inputs.work, w.id, -1)} className="rounded px-0.5 hover:text-foreground disabled:opacity-30" onClick={() => p.update((d) => stepTask(d, w.id, -1))}>
                    <ArrowUp className="size-3" />
                  </button>
                  <button type="button" aria-label="Move down" title="Move down (past its last sibling, into the project or group below)" disabled={!canStep(inputs.work, w.id, 1)} className="rounded px-0.5 hover:text-foreground disabled:opacity-30" onClick={() => p.update((d) => stepTask(d, w.id, 1))}>
                    <ArrowDown className="size-3" />
                  </button>
                  <button type="button" className="rounded px-1 underline-offset-2 hover:text-foreground hover:underline" onClick={() => setPlacing(true)}>
                    Move to…
                  </button>
                </span>
              ) : (
                t.project !== null && <span className="text-[11px] text-muted-foreground">{t.project}</span>
              )}
            </div>
            {p.onPin && (
              <Button size="xs" variant="ghost" onClick={p.onPin} title="Keep this task open in a tab of its own while Selection follows what you click">
                Pin
              </Button>
            )}
            <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={p.onClose}>
              <X />
            </Button>
          </div>
          {w && !generated ? (
            <textarea
              data-task-name={w.id}
              rows={1}
              value={nameText.value}
              // a name is one line, however many it takes to show
              onChange={(e) => nameText.onChange({ target: { value: e.target.value.replace(/\s*[\r\n]+\s*/g, " ") } })}
              onBlur={nameText.onBlur}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                nameText.flush();
              }}
              className="-mx-1 field-sizing-content resize-none rounded border border-transparent bg-transparent px-1 text-base leading-snug font-semibold break-words hover:border-border focus:border-border focus:outline-none"
              aria-label="Name"
            />
          ) : (
            <h3 className="text-base leading-snug font-semibold break-words">
              <TaskName info={taskInfoLookup(inputs, sched)(workId, name)} />
            </h3>
          )}
        </div>

        {/* a block and its task are different things: what each button changes is the group it's in (22 Dec 2026) */}
        {p.block && (
          <div className="flex flex-col gap-1.5 rounded-md border border-sky-400/40 p-2" role="group" aria-label="This block">
            <p className="text-xs">
              <span className="font-medium">This block</span>{" "}
              <span className="text-muted-foreground tabular-nums">
                {p.block.date === today ? "today" : formatShort(p.block.date)}, {toClock(p.block.start)}–{toClock(p.block.end)}
                {p.block.status ? ` (${p.block.status === "partial" ? "partly done" : p.block.status})` : ""}
              </span>
            </p>
            <ActionButtons actions={p.blockActions?.filter((a) => a.of === "block")} />
          </div>
        )}
        <div className="flex flex-col gap-1.5" role="group" aria-label="The task">
          <p className="text-xs font-medium">The task</p>
          {w && <MovedParts inputs={p.inputs} update={p.update} of={w.id} />}
          {w && !done && <StartNow inputs={p.inputs} log={p.log} update={p.update} id={w.id} />}
          {t.facts.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {t.facts.map((f, i) => (
                <Fragment key={i}>
                  <dt className="text-muted-foreground">{f.label}</dt>
                  <dd className="tabular-nums">
                    <FactValue f={f} update={p.update} onShowDay={p.onShowDay} />
                  </dd>
                </Fragment>
              ))}
            </dl>
          )}
          <ActionButtons actions={p.blockActions?.filter((a) => a.of === "task")} />
          {!w?.reminder && !t.hasParts && !done && (
            <Button size="xs" variant="outline" className="self-start" title="Focus and rest, with its time filled in: what's left of its block, or its next block's length" onClick={() => runCommandOn("pomodoro-start", workId)}>
              <Tomato part={1} className="size-3.5" /> Pomodoro for this
            </Button>
          )}
        </div>

        {/* a reminder: done for today (a repeating one comes back on its next day), as Today's checklist ticks it */}
        {w && t.tick && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Today">
            {(() => {
              const { on, does } = t.tick;
              const k = km.keys("cmd:task-done")[0] ?? km.keys("cmd:task-done-today")[0];
              return (
                <Button size="xs" variant={on ? "outline" : "default"} onClick={() => p.record(toggleReminder(p.log, w, today))} title={does}>
                  {on ? "Undo: done for today" : <><Check /> Done for today</>}
                  {k && <Keycap combo={k} className="ml-1" />}
                </Button>
              );
            })()}
          </div>
        )}

        {!w?.reminder && (
          <Section label="Where it ended up">
            <WhereItEndedUp blocks={t.blocks} today={today} onShowDay={p.onShowDay} />
          </Section>
        )}

        {listed && !summed && (!done || listed.steps) && (
          <Section label="Checklist">
            <StepsSection
              w={listed}
              id={workId}
              inputs={inputs}
              log={p.log}
              record={p.record}
              today={today}
              color={t.color}
              set={(fn, key) =>
                p.update((d) => {
                  const x = d.work.find((y) => y.id === listed.id);
                  if (x) fn(x);
                }, key)
              }
            />
          </Section>
        )}

        {w && !generated && !done && !summed && <PacePart inputs={inputs} log={p.log} update={p.update} id={w.id} color={t.color} wrap={(x) => <Section label="Pace">{x}</Section>} />}

        {w && !generated && hasAnimationPart(inputs, w, done) && (
          <Section label="Progress animation">
            <ProjectAnimation w={w} inputs={inputs} log={p.log} set={set} />
          </Section>
        )}

        {w && !generated && !done && !isParent && <KindField w={w} set={set} today={today} />}
        {w && !generated && !done && w.reminder && (
          <>
            <ReminderFields w={w} set={set} today={today} inputs={inputs} update={p.update} ticks={t.ticks} />
            {p.more && (
              <details className="text-xs" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">More settings (project, waits for, notes…)</summary>
                <div className="mt-2">{p.more}</div>
              </details>
            )}
          </>
        )}

        {w && !generated && !done && !w.reminder && (
          <>
            {t.hours !== null && (
              <Section label="How long">
                <LengthField key={workId} w={w} inputs={inputs} sched={sched} log={p.log} set={set} />
              </Section>
            )}
            {!isParent && (
              <Section label="When">
                <WhenField w={w} set={set} today={today} replanToday={replanToday} repeats={t.repeating} />
              </Section>
            )}
            {!isParent && (
              <Section label="At">
                <PlacesField w={w} inputs={inputs} set={set} />
              </Section>
            )}
            {(inputs.routines?.length ?? 0) > 0 && (
              <Section label="Only while">
                <WhereField w={w} inputs={inputs} set={set} />
              </Section>
            )}
            {!hasSetDay(w) && (
              <Section label="Deadline">
                <div className="flex items-center gap-1">
                  <DateField className="w-36" value={w.deadline ?? ""} onChange={(v) => set((x) => putOrClear(x, "deadline", v))} aria-label="Deadline" refs={taskDayRefs(inputs, w, "deadline", set)} />
                  {w.deadline && (
                    <Button size="xs" variant="ghost" onClick={() => set(clearDeadline)} title="Remove the deadline">
                      Clear
                    </Button>
                  )}
                </div>
                {(() => {
                  const { beforeExam, follows, due } = deadlineNotes(w, inputs, today);
                  return (
                    <>
                      {beforeExam && (
                        <Button size="xs" variant="outline" className="self-start" onClick={() => set((x) => dueBefore(x, beforeExam))} title="Due the day before it, and moving with it">
                          {beforeExam.label}
                        </Button>
                      )}
                      {follows !== null && <span className="text-[11px] text-sky-200/80">follows {follows}</span>}
                      {due !== null && <span className="text-[11px] text-sky-200/80">due {due}</span>}
                    </>
                  );
                })()}
              </Section>
            )}
            <label className="flex items-center gap-2 text-xs">
              <Switch checked={w.essential ?? !!w.setTime} onCheckedChange={(c) => set((x) => void (x.essential = c))} aria-label="Essential" />
              Essential <span className="text-muted-foreground">({w.essential === undefined && w.setTime ? "on because it has a set time" : "never what gets cut first"})</span>
            </label>
            {!isParent && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={!!w.doneWhenOver} onChange={(e) => set((x) => setDoneWhenOver(x, e.target.checked))} />
                Done once it&apos;s over <span className="text-muted-foreground">(a meeting: marked done when its time has passed)</span>
              </label>
            )}
            <Section label="Notes">
              <textarea
                value={notesText.value}
                onChange={notesText.onChange}
                onBlur={notesText.onBlur}
                rows={2}
                className="w-full rounded-md border border-border bg-transparent p-1.5 text-xs"
                aria-label="Notes"
              />
              <input
                defaultValue={w.link ?? ""}
                placeholder="Link"
                onChange={(e) => set((x) => putOrClear(x, "link", e.target.value), `link-${workId}`)}
                className="w-full rounded-md border border-border bg-transparent px-1.5 py-1 text-xs"
                aria-label="Link"
              />
            </Section>
            {p.more && (
              <details className="text-xs" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">More settings (priority, sessions, waits for, repeats…)</summary>
                <div className="mt-2">{p.more}</div>
              </details>
            )}
          </>
        )}

        {!done && !summed && !w?.setTime && !w?.reminder && !isParent && (
          <Section label="Fixed blocks">
            {t.fixed.length > 0 ? (
              <ul className="flex flex-wrap gap-1 text-xs" aria-label="Fixed blocks">
                {t.fixed.map((l, i) => (
                  <li key={i} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 tabular-nums">
                    {fixedText(l, today)}
                    {l.slot && <span className="text-[10px] text-muted-foreground">time range</span>}
                    <button
                      type="button"
                      aria-label={`Unfix ${l.date} ${l.start ?? ""}`}
                      title={l.slot ? "Remove the time range this came from" : "Unfix: shed decides that day again"}
                      className="text-muted-foreground hover:text-red-300"
                      onClick={() => p.update((d) => unfix(d, l, today))}
                    >
                      <X className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-xs text-muted-foreground">One block of it at a day and time; shed still plans the rest. (For the whole task at a time, use When → At a set time.)</span>
            )}
            <div className="flex flex-wrap items-center gap-1">
              <DateField className="w-36" value={pinDate} onChange={setPinDate} aria-label="Day" />
              <TimeField step={300} value={pinStart} onChange={(e) => e.target.value && setPinStart(e.target.value)} className={small} aria-label="Time" />
              <DurationField value={pinHours} onChange={setPinHours} min={0.25} max={12} className="w-20" aria-label="How long" />
              <ExpandButton open={pinExpand} onToggle={() => setPinExpand((x) => !x)} />
              <Button size="xs" variant="outline" onClick={() => p.update((d) => fixAt(d, sched, { workId, date: pinDate, start: pinStart, hours: pinHours }, today))}>
                Fix a block
              </Button>
            </div>
            {pinExpand && (
              <TimeRangeField
                value={{ start: toMinutes(pinStart), end: toMinutes(pinStart) + Math.round(pinHours * 60) }}
                onChange={(r) => {
                  setPinStart(toClock(r.start));
                  setPinHours((r.end - r.start) / 60);
                }}
              />
            )}
          </Section>
        )}

        <div className="mt-auto flex flex-wrap gap-2 border-t border-border/60 pt-3" role="toolbar" aria-label="Task actions">
          {p.onJump && w && (
            <Button size="sm" variant="outline" onClick={() => p.onJump!(workId)}>
              Show in Projects
            </Button>
          )}
          {p.onJump && t.home && (
            <Button size="sm" variant="outline" onClick={() => p.onJump!(t.home!)} title="Its repeating task or project in Projects">
              Show the series
            </Button>
          )}
          {/* one occurrence at a time: from its block (Selection's block actions) or the task browser */}
          {!summed && (
            <>
              {w && (
                <Button size="sm" variant="ghost" onClick={() => runCommandOn("task-add-part", workId)} title="A part inside it (the first one takes over its time)">
                  <Plus /> Add a part
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={finish}>
                <Flag /> {done ? "Reopen the task" : "Finish the task"}
              </Button>
              <Button size="sm" variant="ghost" className="hover:text-red-300" onClick={remove} title={workId.includes("@") ? "This date only: it won't happen. Bring it back from its series in the task browser" : "Delete the task (Undo brings it back)"}>
                <Trash2 /> {workId.includes("@") ? "Remove this one" : "Delete"}
              </Button>
              {series && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => stopHere(false)} title={`“${series.template.name}” stops repeating after this one`}>
                    Make it the last one
                  </Button>
                  <Button size="sm" variant="ghost" className="hover:text-red-300" onClick={() => stopHere(true)} title={`This one and every later “${series.template.name}” go; the earlier ones stay. Undo brings them back`}>
                    Remove this and later
                  </Button>
                </>
              )}
            </>
          )}
        </div>
      </aside>
      {w && placing && (
        <PlaceDialog open={placing} onOpenChange={setPlacing} work={inputs.work} id={w.id} name={w.name} onPlace={(parent, before) => p.update((d) => placeTasks(d, [w.id], parent, before))} />
      )}
    </>
  );
}

/** What a line about the task says, drawn by its kind. */
function FactValue({ f, update, onShowDay }: { f: Fact; update: (m: Mutator) => void; onShowDay?: (date: ISODate) => void }) {
  if (f.kind === "waiting") return <WaitingNote g={f.group} update={update} />;
  if (f.kind === "exam" && onShowDay)
    return (
      <button type="button" className="text-left underline-offset-2 hover:underline" title="Show this day" onClick={() => onShowDay(f.date)}>
        {f.text}
      </button>
    );
  if (f.kind === "off-plan") return <span className="text-sky-300">{f.text}</span>;
  if (f.kind === "overdue") return <span className="text-amber-300">{f.text}</span>;
  if (f.kind === "in-summed" || f.kind === "summed") return <span data-testid={f.kind === "summed" ? "summed-note" : "in-summed-note"}>{f.text}</span>;
  return f.text;
}

/**
 * Planned task or reminder (core/reminders.ts): a reminder is the same task,
 * seen and ticked in Today, never planned.
 */
function KindField({ w, set, today }: { w: Work; set: SetWork; today: ISODate }) {
  const on = !!w.reminder;
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs" role="radiogroup" aria-label="Kind">
      {(
        [
          [false, "Planned task", "shed finds time for it"],
          [true, "Reminder", "Seen and ticked off in Today, never planned (like the old daily checklist)"],
        ] as const
      ).map(([k, label, tip]) => (
        <button
          key={label}
          type="button"
          role="radio"
          aria-checked={on === k}
          title={tip}
          onClick={() => on !== k && set((b) => setReminder(b, k, today))}
          className={cn("flex items-center gap-1 rounded-md border px-2 py-1", on === k ? "border-violet-400 bg-violet-500/15 text-violet-100" : "border-border text-muted-foreground hover:text-foreground")}
        >
          {k && <Bell className="size-3" />}
          {label}
        </button>
      ))}
    </div>
  );
}

/** A reminder's settings: how often, from when, until when, and minutes that come off its days. */
function ReminderFields({ w, set, today, inputs, update, ticks }: { w: Work; set: SetWork; today: ISODate; inputs: PlanInput; update: (fn: (d: PlanInput) => PlanInput | void, key?: string) => void; ticks: Set<string> }) {
  const r = w.repeat;
  const { how, fromDone, next, shows } = reminderSettings(w, inputs, today, ticks);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-violet-400/25 bg-violet-400/[0.04] p-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="How often">
        {(
          [
            ["once", "Once"],
            ["days", "Every N days"],
            ["weekdays", "On weekdays"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={how === k}
            onClick={() => how !== k && set((b) => setHowOften(b, k, today))}
            className={cn("rounded-md border px-2 py-1", how === k ? "border-violet-400 bg-violet-500/15 text-violet-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      {how === "days" && r && (
        <label className="flex flex-wrap items-center gap-1.5">
          Every
          <input
            type="number"
            min={1}
            max={365}
            value={r.every}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (canBeEvery(n)) set((b) => setEvery(b, n), `rem-every-${w.id}`);
            }}
            className={cn(small, "w-16")}
            aria-label="Every how many days"
          />
          days
        </label>
      )}
      {how === "days" && r && (
        <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="The next one counts from">
          {(
            [
              [true, "From when it's done", "The next one comes that many days after you tick it, late or early"],
              [false, "On its dates", "Ticking late or early doesn't move the next one (a bill)"],
            ] as const
          ).map(([k, label, tip]) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={fromDone === k}
              title={tip}
              onClick={() => fromDone !== k && set((b) => countFromDone(b, k))}
              className={cn("rounded-md border px-2 py-1", fromDone === k ? "border-violet-400 bg-violet-500/15 text-violet-100" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {how === "weekdays" && r && <DayChips value={r.weekdays ?? []} onChange={(v) => v.length && set((b) => setOnWeekdays(b, v))} />}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">{how === "once" ? "On" : "Starting"}</span>
        <DateField className="w-36" value={w.start ?? ""} onChange={(v) => set((b) => putOrClear(b, "start", v))} aria-label={how === "once" ? "Day" : "Starting"} refs={taskDayRefs(inputs, w, "start", set)} />
        {w.reminder?.ends && w.deadline && (
          <>
            <span className="text-muted-foreground">to</span>
            <DateField className="w-36" value={w.deadline} min={w.start} onChange={(v) => set((b) => putOrClear(b, "deadline", v))} aria-label="Last day" />
            <span className="text-muted-foreground">then it goes by itself</span>
          </>
        )}
        {how === "once" && !w.start && <span className="text-muted-foreground">no day: shows until ticked</span>}
        {next && <span className="text-muted-foreground">{next}</span>}
      </div>
      {how !== "once" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Until</span>
          <DateField className="w-36" value={w.deadline ?? ""} onChange={(v) => set((b) => putOrClear(b, "deadline", v))} aria-label="Until" refs={taskDayRefs(inputs, w, "deadline", set)} />
          {!w.deadline && <span className="text-muted-foreground">no end</span>}
        </div>
      )}
      {how !== "once" && <StopField key={w.id} w={w} inputs={inputs} update={update} />}
      <label className="flex flex-wrap items-center gap-1.5">
        Takes
        <input
          type="number"
          min={0}
          max={240}
          value={w.reminder?.minutes ?? 0}
          onChange={(e) => {
            const m = Math.round(Number(e.target.value));
            if (canTake(m)) set((b) => setMinutes(b, m), `rem-min-${w.id}`);
          }}
          className={cn(small, "w-16")}
          aria-label="Minutes it takes"
        />
        min <span className="text-muted-foreground">(come off that day; never planned)</span>
      </label>
      <p className="text-muted-foreground">
        {shows} Waits for, project and notes: More settings below.
      </p>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      {children}
    </div>
  );
}

function ActionButtons({ actions }: { actions?: BlockAction[] }) {
  const km = useKeymap();
  if (!actions?.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {actions.map((a) => (
        <Button key={a.label} size="xs" variant="outline" title={a.title} onClick={a.run} className={a.danger ? "hover:text-red-300" : undefined}>
          {a.label}
          {a.keys && km.keys(a.keys)[0] && <Keycap combo={km.keys(a.keys)[0]} className="ml-1" />}
        </Button>
      ))}
    </div>
  );
}
