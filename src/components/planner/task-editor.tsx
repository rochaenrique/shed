"use client";

import { Check, Flag, Lock, MapPin, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { addDays, formatShort, type ISODate } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import type { LogEntry } from "@/core/log";
import { fmtH, fmtLogged, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import type { PlannedBlock } from "@/core/task-rows";
import { useRunPulse } from "@/lib/pomodoro";
import { cn } from "@/lib/utils";
import type { BlockAction } from "@/logic/blocks";
import { toggleReminder } from "@/logic/checklist";
import { runCommandOn } from "@/logic/commands";
import { unfixAll } from "@/logic/work-details";
import { toggleDone } from "@/logic/log-edits";
import { seriesOfTask, stopSeriesAt } from "@/logic/repeat-stop";
import { blockMenu, daySquares, pastDays, reminderFacts, ringOf, runningOn, setProgress, shortTime, stateOf, taskActs, taskFacts, type Kind, type MenuAct } from "@/logic/selected-view";
import { selectTask } from "@/logic/selection";
import type { Mutator, RecordLog } from "@/logic/session";
import { stepsOwner } from "@/logic/steps";
import { blockToFix, canStep, endedUp, endedUpAt, fixAt, fixedText, removeFromPlan, stepTask, taskDetails, type Fact, type TaskDetails } from "@/logic/task-details";
import { clearDay, placeTasks, unfix } from "@/logic/task-edits";
import { fromGroups, inRepeatingGroup } from "@/logic/task-facts";
import { taskInfoLookup } from "@/logic/task-info";
import { onSettingsAsked, setSettingsAsked, settingsAsked } from "@/logic/task-panel";
import { splitByProject } from "@/logic/task-projects";
import { canBeEvery, canTake, clearDeadline, countFromDone, deadlineNotes, dueBefore, hasSetDay, knowTheDay, onlyWhile, putOrClear, reminderSettings, remindDays, setDoneWhenOver, setEvery, setHowOften, setMinutes, setOnCommute, setOnWeekdays, setPickAhead, setPickEach, setRemindDays, setReminder, setTimeDay, setTimeRange, setTimeStart, setWhen, toggleOnlyWhile, togglePlace, whenOf, whereItCanBe, type When } from "@/logic/task-settings";
import { timerAllowed } from "@/logic/timer";
import { taskDayRefs } from "@/logic/typed-fields";
import { useAsk } from "./ask";
import { DateField, DurationField } from "./fields";
import { LengthField } from "./length-field";
import { PacePart } from "./pace";
import { TimeField } from "./pickers";
import { PlaceDialog } from "./place-dialog";
import { hasAnimationPart, ProjectAnimation } from "./progress-animation";
import { StopField } from "./repeat-stop-field";
import { rovingKey, useRoving } from "./roving";
import { BellFace, Body, DaySquares, FaceRing, Head, Line, onColor, Part, ProgressRing, Row, RunClock } from "./selected-frame";
import { StepsSection } from "./steps";
import { DemandRow, LinksGraph, PartsList, PriorityRow, ProjectRow, RepeatField, SessionRows, WaitsFor, type SetWork } from "./task-fields";
import { TaskName } from "./task-name";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import { useDraftText } from "./use-draft-text";
import { useNow, useToday } from "./use-now";
import { MovedParts, StartNow, WaitingNote } from "./waiting-note";
import { ClearButton } from "./waits-table";
import { DayChips } from "./week-pattern";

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

/** Where a task is planned: its next blocks as chips in the project's colour, each a way to its day; what was done on it before, dim. */
export function WhereItEndedUp({ blocks, today, onShowDay, color = "#888888", picked, past = [], max = 6 }: { blocks: PlannedBlock[]; today: ISODate; onShowDay?: (date: ISODate) => void; color?: string; /** the one selected */ picked?: { date: ISODate; start: number }; /** days with time logged on it */ past?: { date: ISODate; hours: number }[]; max?: number }) {
  const [all, setAll] = useState(false);
  if (!blocks.length && !past.length) return <span className="text-xs text-muted-foreground">Not planned anywhere ahead.</span>;
  // far blocks (planned by week) by month: "~3h in Mar 2027"
  const items = endedUp(blocks);
  const shown = all ? items : items.slice(0, max);
  const days = all ? past : past.slice(-2);
  const more = Math.max(0, items.length - max) + Math.max(0, past.length - 2);
  const chip = "flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default";
  return (
    <ul className="flex flex-wrap gap-1 text-xs" aria-label="Where it ended up" data-keylist>
      {days.map((d) => (
        <li key={d.date}>
          <button type="button" disabled={!onShowDay} onClick={() => onShowDay?.(d.date)} aria-label={`${formatShort(d.date)}: ${fmtLogged(d.hours)} done`} title={`${fmtLogged(d.hours)} done${onShowDay ? ". Show this day" : ""}`} className={cn(chip, "text-foreground/80")} style={{ background: `color-mix(in oklab, ${color} 28%, var(--background))` }}>
            <Check className="size-3" /> {shortTime(d.date, null, today)}
          </button>
        </li>
      ))}
      {shown.map((it, i) => {
        const b = endedUpAt(it, today);
        const on = !!picked && "block" in it && it.block.date === picked.date && it.block.start === picked.start;
        return (
          <li key={i}>
            <button
              type="button"
              disabled={!onShowDay}
              onClick={() => onShowDay?.(b.date)}
              aria-label={`${b.text}${b.pinned ? ", fixed there" : ""}${on ? ", selected" : ""}`}
              title={b.rough ? `Planned by week this far out, so its days aren't set yet${onShowDay ? ". Show the first" : ""}` : `${b.text}${b.pinned ? ", fixed there" : ""}${b.outside ? ", outside its dates" : ""}${onShowDay ? ". Show this day" : ""}`}
              className={cn(chip, "hover:brightness-110", on && "outline outline-2 outline-offset-1 outline-white", b.outside && "ring-2 ring-red-400")}
              style={onColor(color)}
            >
              {b.pinned && <Lock className="size-3" aria-hidden />}
              {"block" in it ? `${shortTime(it.block.date, it.block.start, today)}${it.block.start !== null && it.block.end !== null ? ` · ${fmtH((it.block.end - it.block.start) / 60)}` : it.block.hours ? ` · ${fmtH(it.block.hours)}` : ""}` : b.text}
            </button>
          </li>
        );
      })}
      {more > 0 && (
        <li>
          <button type="button" className="min-h-7 px-1 text-muted-foreground underline-offset-2 hover:underline" onClick={() => setAll((v) => !v)}>
            {all ? "fewer" : `+${more} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

/** The keys on a field of the panel they are in, once it is there. */
function focusOn(...labels: string[]) {
  const panel = document.activeElement?.closest("[data-selected]") ?? document;
  setTimeout(() => {
    const el = labels.map((l) => panel.querySelector<HTMLElement>(`[data-settings] [aria-label="${l}"]:is(input, button, select)`)).find((x) => x);
    el?.scrollIntoView({ block: "nearest" });
    el?.focus();
  }, 0);
}

/**
 * One task, project or reminder, whatever opened it: the Selection view's look (selected-frame.tsx; DESIGN §7). In its own
 * tab, or floating over the page (a sheet at the bottom on a phone).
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
  /** the block picked (in any view): what the head's buttons act on */
  block?: { date: ISODate; start: number; end: number; status?: string };
  blockActions?: BlockAction[];
  /** open a day in the calendar */
  onShowDay?: (date: ISODate) => void;
  /** show it in Projects */
  onJump?: (id: string) => void;
  /** in a panel (the Selection view, dock.ts) instead of floating over the page */
  docked?: boolean;
}) {
  const today = useToday();
  const nowMinute = useNow();
  const { inputs, sched, log, workId, update, record } = p;
  const t = taskDetails(inputs, sched, log, workId, today, nowMinute);
  const { w, generated, summed, done, name, isParent } = t;
  const kind: Kind = t.tick ? "Reminder" : !isParent ? "Task" : w?.parent ? "Group" : "Project";
  const { ask, dialog: askDialog } = useAsk();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // (a list of actions or a picker open over it closes first)
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // used here: the marked blocks (mark-bar.tsx) stay for the next Esc
      e.preventDefault();
      p.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  const set: SetWork = (fn, key) =>
    update((d) => {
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
  const [fixing, setFixing] = useState(false);
  // each button group is one Tab stop; arrows inside (roving.ts)
  const panelRef = useRef<HTMLElement>(null);
  useRoving(panelRef);
  // "Open the task's details": the keys on its first setting
  const asked = useSyncExternalStore(onSettingsAsked, settingsAsked, () => false);
  useEffect(() => {
    if (!asked) return;
    setSettingsAsked(false);
    panelRef.current?.querySelector<HTMLElement>("[data-settings] :is(input, select, textarea, [role=radio]):not([disabled])")?.focus();
  }, [asked]);
  // typed text reaches the plan after a pause (use-draft-text.ts); an empty name is never saved
  const nameText = useDraftText(name, (v) => (v.trim() ? set((x) => void (x.name = v), `name-${workId}`) : false));

  // what runs on it: read again when something is pressed or a minute goes by, and its clock by itself
  const pulse = useRunPulse();
  const running = runningOn(pulse.run, log, workId, pulse.now);
  const finish = () => record(toggleDone(log, workId, today));
  // an occurrence of a repeating task: the repeat can stop here (core/repeat-stop.ts)
  const series = summed ? null : seriesOfTask(inputs.work, workId);
  const stopHere = (before: boolean) => series && void stopSeriesAt(series, before, { inputs, update, onGone: p.onClose });
  const canFix = !done && !summed && !w?.setTime && !w?.reminder && !isParent;
  const acts = taskActs({
    t,
    block: p.block,
    given: p.blockActions,
    running,
    timer: timerAllowed(inputs, today),
    command: (id) => runCommandOn(id, workId),
    finish,
    tick: () => w && record(toggleReminder(log, w, today)),
    pickTime: done || summed || (!w && !canFix) ? null : canFix ? () => (setFixing(true), focusOn("Time")) : () => focusOn(...(w?.setTime ? ["Time", "Day", "Days before to remind"] : w?.reminder ? ["Day", "Starting"] : ["Deadline"])),
  });
  const own = !!w && !generated;
  const menu: MenuAct[][] = [
    isParent || t.tick ? [] : blockMenu(p.blockActions, p.block),
    [
      ...(!t.tick && !t.hasParts ? [{ label: "Pomodoro for this", title: "Focus and rest, with its time filled in: what's left of its block, or its next block's length", keys: "cmd:pomodoro-start", ...(done ? { why: "it’s finished" } : { run: () => runCommandOn("pomodoro-start", workId) }) }] : []),
      ...(own
        ? [
            { label: "Move up", title: "Past its first sibling, into the project or group above", keys: "cmd:task-move-up", ...(canStep(inputs.work, w.id, -1) ? { run: () => update((d) => stepTask(d, w.id, -1)) } : { why: "it’s the first" }) },
            { label: "Move down", title: "Past its last sibling, into the project or group below", keys: "cmd:task-move-down", ...(canStep(inputs.work, w.id, 1) ? { run: () => update((d) => stepTask(d, w.id, 1)) } : { why: "it’s the last" }) },
            { label: "Move to…", keys: "cmd:task-move-to", run: () => setPlacing(true) },
          ]
        : []),
      ...(w && !summed ? [{ label: "Add a part", title: "A part inside it (the first one takes over its time)", keys: "cmd:task-add-part", run: () => runCommandOn("task-add-part", workId) }] : []),
      ...(own && !isParent && !done
        ? [
            { label: "Split by project…", title: "Make one copy of this task in each project (e.g. SO, IRM); each keeps its own time and progress", run: () => void splitByProject(w, { inputs, log, ask, update, record }) },
            w.reminder ? { label: "Make it a planned task", title: "shed finds time for it", run: () => set((b) => setReminder(b, false, today)) } : { label: "Make it a reminder", title: "Seen and ticked off in Today, never planned", run: () => set((b) => setReminder(b, true, today)) },
          ]
        : []),
      ...(p.onJump && w ? [{ label: "Show in Projects", keys: "cmd:task-find", run: () => p.onJump!(workId) }] : []),
      ...(p.onJump && t.home ? [{ label: "Show the series", title: "Its repeating task or project in Projects", run: () => p.onJump!(t.home!) }] : []),
    ],
    summed
      ? (p.blockActions ?? []).filter((a) => a.of === "task").map((a) => ({ label: a.label, title: a.title, keys: a.keys, danger: a.danger, run: a.run }))
      : [
          { label: done ? "Reopen the task" : "Finish the task", title: "The whole of it", keys: "cmd:task-done", run: finish },
          ...(series
            ? [
                { label: "Make it the last one", title: `“${series.template.name}” stops repeating after this one`, run: () => stopHere(false) },
                { label: "Remove this and later", title: `This one and every later “${series.template.name}” go; the earlier ones stay. Undo brings them back`, danger: true, run: () => stopHere(true) },
              ]
            : []),
          { label: workId.includes("@") ? "Remove this one" : "Delete", title: workId.includes("@") ? "This date only: it won't happen. Bring it back from its series in the task browser" : "Delete the task (Undo brings it back)", keys: "cmd:task-delete", danger: true, run: () => void removeFromPlan({ inputs, update, onGone: p.onClose }, workId, name) },
        ],
  ];

  const fact = (...labels: string[]) => t.facts.filter((f) => labels.includes(f.label));
  const factRow = (label: string, as = label) => fact(label).map((f) => <Row key={label} label={as}><span className="tabular-nums"><FactValue f={f} update={update} onShowDay={p.onShowDay} /></span></Row>);
  const says = fact("≈", "Not planned", "Overdue", "Waiting", "Planned with", "Summed");
  const bucket = sched?.buckets.find((b) => b.id === workId);
  const ring = ringOf(inputs, sched, log, t, workId);
  const blocks = t.blocks;
  const due = w?.setTime?.date ?? bucket?.deadline ?? w?.deadline;
  const squares = !done && !t.tick ? daySquares(blocks, due, today) : [];
  const open = own && !done;

  return (
    <>
      {!p.docked && <button type="button" aria-label="Close" className="fixed inset-0 z-30 cursor-default bg-black/20 sm:bg-transparent" onClick={p.onClose} />}
      <aside
        ref={panelRef}
        data-selected
        onKeyDown={rovingKey}
        data-area={p.docked ? undefined : "Task panel"}
        role={p.docked ? "region" : "dialog"}
        aria-label={`Edit ${name}`}
        className={cn(
          "@container/sel text-sm",
          !p.docked && "fixed inset-x-2 bottom-2 z-40 max-h-[80vh] overflow-y-auto rounded-lg border border-border bg-popover shadow-xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-[26rem]",
        )}
      >
        <Head
          kind={kind}
          color={ring.color}
          place={own ? t.place : t.project}
          state={stateOf(t, p.block, today, nowMinute)}
          facts={t.tick && w ? reminderFacts(w, inputs, today, t.ticks) : taskFacts(inputs, sched, log, t, workId, today)}
          onPin={p.onPin}
          onClose={p.onClose}
          acts={acts}
          menu={menu}
          actsLabel="Task actions"
          ring={
            t.tick && !ring.marked ? (
              <FaceRing part={t.tick.on ? 1 : 0} color={t.tick.on ? "#34d399" : ring.color} says={t.tick.on ? "Done for today" : "Not ticked today"}>
                <BellFace on={t.tick.on} />
              </FaceRing>
            ) : (
              <ProgressRing ring={ring} name={name} middle={running && pulse.run ? <RunClock run={pulse.run} log={log} id={workId} /> : undefined} onSet={(part) => setProgress({ inputs, log, update, record }, workId, part, today)} />
            )
          }
          name={
            own ? (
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
                className="-ml-1 block field-sizing-content w-full resize-none rounded border border-transparent bg-transparent px-1 text-base leading-snug font-semibold break-words hover:border-border focus:border-border focus:outline-none"
                aria-label="Name"
              />
            ) : (
              <h3 className="text-base leading-snug font-semibold break-words">
                <TaskName info={taskInfoLookup(inputs, sched)(workId, name)} />
              </h3>
            )
          }
          notes={
            <>
              {/* one made by a repeating task, or finished, has no "Depends on" below */}
              {w && !open && <MovedParts inputs={inputs} update={update} of={w.id} />}
              {generated && w && !done && <StartNow inputs={inputs} log={log} update={update} id={w.id} />}
              {bucket && !done && bucket.shortfall >= 0.25 && <p className="font-medium text-destructive">{fmtH(bucket.shortfall)} short: it doesn&apos;t fit before its deadline.</p>}
              {bucket && !done && bucket.shortfall < 0.25 && bucket.minDemand < bucket.demand && (
                <p className="text-muted-foreground">
                  {bucket.shrunk >= 0.25 ? `Shrunk by ${fmtH(bucket.shrunk)} to make room. ` : "Gets its planned time. "}
                  {fmtH(bucket.slack)} more could be cut before it is short.
                </p>
              )}
              {says.map((f) => (
                <div key={f.label}>
                  <span className="text-muted-foreground">{f.label}: </span>
                  <FactValue f={f} update={update} onShowDay={p.onShowDay} />
                </div>
              ))}
            </>
          }
        />
        <div data-settings>
          <Body
            left={
              <>
                <Part id="when" title="When">
                  {!w?.reminder && (
                    <Row label="Blocks">
                      <WhereItEndedUp blocks={blocks} today={today} onShowDay={p.onShowDay} color={ring.color} picked={p.block} past={pastDays(log, workId, today)} />
                      {(canFix || t.fixed.length > 0) && <FixedBlocks canFix={canFix} t={t} block={p.block} sched={sched} workId={workId} today={today} update={update} open={fixing} onOpen={setFixing} />}
                    </Row>
                  )}
                  {open && w.reminder && <ReminderFields w={w} set={set} today={today} inputs={inputs} update={update} ticks={t.ticks} />}
                  {open && !w.reminder && <Between w={w} inputs={inputs} set={set} today={today} />}
                  {squares.length > 0 && (
                    <Row label="Ahead">
                      <DaySquares days={squares} color={ring.color} onShowDay={p.onShowDay} />
                    </Row>
                  )}
                  {factRow("Window")}
                  {factRow("Exam")}
                  {open && !isParent && !w.reminder && (
                    <Row label="Who picks it">
                      <WhenField w={w} set={set} today={today} replanToday={() => update((d) => void (d.replanFrom = today))} repeats={t.repeating} />
                    </Row>
                  )}
                  {open && !w.reminder && (isParent || w.demand.kind === "fixed") && !w.setTime && !inRepeatingGroup(inputs.work, w.id) && (
                    <Row label="Repeats" title={`Every N days ${isParent ? "the whole group comes back with all its parts" : "this task comes back as its own task"}, from that day until the next one (or on the day, or within a few days). Starts is when the repeating begins; Stops, when it ends`}>
                      <RepeatField w={w} set={set} />
                      {w.repeat && <StopField key={w.id} w={w} inputs={inputs} update={update} />}
                    </Row>
                  )}
                  {open && !isParent && !w.reminder && (
                    <Row label="Where">
                      <PlacesField w={w} inputs={inputs} set={set} />
                    </Row>
                  )}
                  {open && !w.reminder && (inputs.routines?.length ?? 0) > 0 && (
                    <Row label="Only while">
                      <WhereField w={w} inputs={inputs} set={set} />
                    </Row>
                  )}
                </Part>
                <Part id="how" title="How long">
                  {open && w.reminder && <ReminderTakes w={w} set={set} />}
                  {open && !w.reminder && t.hours !== null && (
                    <Row label="Length">
                      <LengthField key={workId} w={w} inputs={inputs} sched={sched} log={log} set={set} />
                    </Row>
                  )}
                  {open && !w.reminder && <DemandRow w={w} set={set} isParent={isParent} />}
                  {factRow("Progress", isParent ? "Own done" : "Done")}
                  {factRow("Completed", "Done")}
                  {listed && !summed && (!done || listed.steps) && (
                    <Row label="Checklist" tall="narrow">
                      <StepsSection
                        w={listed}
                        id={workId}
                        inputs={inputs}
                        log={log}
                        record={record}
                        today={today}
                        color={t.color}
                        set={(fn, key) =>
                          update((d) => {
                            const x = d.work.find((y) => y.id === listed.id);
                            if (x) fn(x);
                          }, key)
                        }
                      />
                    </Row>
                  )}
                  {open && !summed && <PacePart inputs={inputs} log={log} update={update} id={w.id} color={t.color} wrap={(x) => <Row label="Pace">{x}</Row>} />}
                  {own && hasAnimationPart(inputs, w, done) && (
                    <Row label="Shown as">
                      <ProjectAnimation w={w} inputs={inputs} log={log} />
                    </Row>
                  )}
                </Part>
                {open && isParent && (
                  <Part id="deps" title="Its parts">
                    <PartsList w={w} inputs={inputs} log={log} set={set} />
                  </Part>
                )}
              </>
            }
            right={
              <>
                {open && (
                  <Part id="deps" title="Depends on">
                    <MovedParts inputs={inputs} update={update} of={w.id} />
                    <LinksGraph inputs={inputs} log={log} id={w.id} color={ring.color} />
                    <StartNow inputs={inputs} log={log} update={update} id={w.id} />
                    <WaitsFor work={w} inputs={inputs} log={log} set={set} />
                  </Part>
                )}
                {open && !w.reminder && (
                  <Part id="sessions" title="Sessions">
                    <SessionRows w={w} inputs={inputs} set={set} ask={ask} />
                  </Part>
                )}
                {own && (
                  <Part id="plan" title="In the plan">
                    {open && !isParent && <ProjectRow w={w} inputs={inputs} log={log} update={update} />}
                    {open && !w.reminder && (
                      <>
                        <PriorityRow w={w} inputs={inputs} set={set} />
                        <Row label="Essential" title="Never what gets cut first">
                          <label className="flex items-center gap-2">
                            <Switch checked={w.essential ?? !!w.setTime} onCheckedChange={(c) => set((x) => void (x.essential = c))} aria-label="Essential" />
                            <span className="text-muted-foreground">{w.essential === undefined && w.setTime ? "on because it has a set time" : "never what gets cut first"}</span>
                          </label>
                        </Row>
                        <FinishEarly w={w} inputs={inputs} set={set} />
                      </>
                    )}
                    <Row label="Status">
                      <Line>
                        <span>{fact("Status").map((f) => ("text" in f ? f.text : "")).join("") || "planned"}</span>
                        <Button size="xs" variant="outline" onClick={finish}>
                          <Flag /> {done ? "Reopen the task" : "Finish the task"}
                        </Button>
                      </Line>
                      {open && !isParent && !w.reminder && (
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={!!w.doneWhenOver} onChange={(e) => set((x) => setDoneWhenOver(x, e.target.checked))} />
                          <span>
                            Done once it&apos;s over <span className="text-muted-foreground">(a meeting)</span>
                          </span>
                        </label>
                      )}
                    </Row>
                  </Part>
                )}
                {own && <Notes key={workId} w={w} set={set} />}
              </>
            }
          />
        </div>
      </aside>
      {askDialog}
      {w && placing && (
        <PlaceDialog open={placing} onOpenChange={setPlacing} work={inputs.work} id={w.id} name={w.name} onPlace={(parent, before) => update((d) => placeTasks(d, [w.id], parent, before))} />
      )}
    </>
  );
}

/** From its first day to its deadline; a task at a set time has only the first. */
function Between({ w, inputs, set, today }: { w: Work; inputs: PlanInput; set: SetWork; today: ISODate }) {
  const from = fromGroups(inputs.work, w.id);
  const { beforeExam, follows, due } = deadlineNotes(w, inputs, today);
  const group = (own: boolean, has: boolean) => !own && has && <span className="text-[11px] text-muted-foreground">from its group</span>;
  return (
    <>
      <Row label="Starts" title="The first day this can be worked on. Empty: from the start of the plan">
        <Line>
          <DateField className="w-36" value={w.start ?? from.start ?? inputs.horizon.start} onChange={(v) => set((b) => void (b.start = v))} aria-label="Window start" refs={taskDayRefs(inputs, w, "start", set)} />
          {w.start && <ClearButton label="Clear start" onClick={() => set((b) => clearDay(b, "start"))} />}
          {group(!!w.start, !!from.start)}
        </Line>
      </Row>
      {!hasSetDay(w) && (
        <Row label="Due" title="The day it must be done by. Empty: the end of the plan">
          <Line>
            <DateField className="w-36" value={w.deadline ?? from.deadline ?? ""} onChange={(v) => set((x) => putOrClear(x, "deadline", v))} aria-label="Deadline" refs={taskDayRefs(inputs, w, "deadline", set)} />
            {w.deadline ? <ClearButton label="Clear the deadline" onClick={() => set(clearDeadline)} /> : !from.deadline && <span className="text-muted-foreground">no deadline</span>}
            {group(!!w.deadline, !!from.deadline)}
          </Line>
          {beforeExam && (
            <Button size="xs" variant="outline" className="self-start" onClick={() => set((x) => dueBefore(x, beforeExam))} title="Due the day before it, and moving with it">
              {beforeExam.label}
            </Button>
          )}
          {follows !== null && <span className="text-[11px] text-sky-200/80">follows {follows}</span>}
          {due !== null && <span className="text-[11px] text-sky-200/80">due {due}</span>}
        </Row>
      )}
    </>
  );
}

function FinishEarly({ w, inputs, set }: { w: Work; inputs: PlanInput; set: SetWork }) {
  const from = fromGroups(inputs.work, w.id).finishEarly;
  return (
    <Row label="Finish early" title="Plan to be done this many days before the deadline, as a safety margin. The real deadline still shows. Type 2d, 1w…">
      <Line>
        <DurationField unit="d" className="w-20" value={w.finishEarly ?? from ?? 0} min={0} step={1} onChange={(v) => set((b) => void (b.finishEarly = Math.max(0, Math.round(v))), `early-${w.id}`)} aria-label="Finish early, days before the deadline" />
        {w.finishEarly !== undefined ? <ClearButton label={w.parent !== undefined ? "Inherit finish early" : "Clear finish early"} onClick={() => set((b) => void delete b.finishEarly)} /> : from !== undefined && <span className="text-[11px] text-muted-foreground">from its group</span>}
      </Line>
    </Row>
  );
}

function Notes({ w, set }: { w: Work; set: SetWork }) {
  const text = useDraftText(w.notes ?? "", (v) => set((x) => putOrClear(x, "notes", v), `notes-${w.id}`));
  return (
    <Part id="notes" title="Notes">
      <textarea value={text.value} onChange={text.onChange} onBlur={text.onBlur} rows={2} placeholder="Anything to remember about it" className="field-sizing-content min-h-12 w-full rounded-md border border-input bg-card p-1.5 text-xs" aria-label="Notes" />
      <input defaultValue={w.link ?? ""} placeholder="Link" onChange={(e) => set((x) => putOrClear(x, "link", e.target.value), `link-${w.id}`)} className="w-full rounded-md border border-input bg-card px-1.5 py-1 text-xs" aria-label="Link" />
    </Part>
  );
}

/** Its blocks held at a day and time (fixed.ts), and holding one more: opened by its button, or Time… with no block picked. */
function FixedBlocks({ t, canFix, block, sched, workId, today, update, open, onOpen }: { t: TaskDetails; /** one more can be held: not for a project, or a task at a set time */ canFix: boolean; block?: { date: ISODate; start: number; end: number }; sched: Schedule | null; workId: string; today: ISODate; update: (m: Mutator) => void; open: boolean; onOpen: (open: boolean) => void }) {
  const toFix = blockToFix(t, block, today);
  const [date, setDate] = useState(toFix.date);
  const [start, setStart] = useState(toFix.start);
  const [hours, setHours] = useState(toFix.hours);
  const [expand, setExpand] = useState(false);
  return (
    <>
      <Line>
        {t.fixed.length > 0 && (
          <ul className="flex flex-wrap gap-1 text-xs" aria-label="Fixed blocks">
            {t.fixed.map((l, i) => (
              <li key={i} className="flex min-h-6 items-center gap-1 rounded border border-border px-1.5 tabular-nums">
                <Lock className="size-3 text-muted-foreground" aria-hidden /> {fixedText(l, today)}
                {l.slot && <span className="text-[10px] text-muted-foreground">time range</span>}
                <button type="button" aria-label={`Unfix ${l.date} ${l.start ?? ""}`} title={l.slot ? "Remove the time range this came from" : "Unfix: shed decides that day again"} className="text-muted-foreground hover:text-red-300" onClick={() => update((d) => unfix(d, l, today))}>
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {t.fixed.filter((l) => !l.slot).length > 1 && (
          <Button size="xs" variant="ghost" title="Every block of it held at a day and time; those from a time range stay" onClick={() => update((d) => unfixAll(d, workId))}>
            Unfix all
          </Button>
        )}
        {canFix && <Button size="xs" variant="ghost" aria-expanded={open} className="border border-dashed border-input text-muted-foreground" title="One block of it at a day and time; shed still plans the rest. (For the whole task at a time: At a set time, below)" onClick={() => onOpen(!open)}>
          <Plus /> Fix a block…
        </Button>}
      </Line>
      {canFix && open && (
        <div className="flex flex-col gap-1.5 rounded-md border border-input p-1.5" role="group" aria-label="Fix a block">
          <Line>
            <DateField className="w-36" value={date} onChange={setDate} aria-label="Day" />
            <TimeField step={300} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={small} aria-label="Time" />
            <DurationField value={hours} onChange={setHours} min={0.25} max={12} className="w-20" aria-label="How long" />
            <ExpandButton open={expand} onToggle={() => setExpand((x) => !x)} />
            <Button
              size="xs"
              onClick={() => {
                update((d) => fixAt(d, sched, { workId, date, start, hours }, today));
                onOpen(false);
              }}
            >
              Fix it there
            </Button>
          </Line>
          {expand && (
            <TimeRangeField
              value={{ start: toMinutes(start), end: toMinutes(start) + Math.round(hours * 60) }}
              onChange={(r) => {
                setStart(toClock(r.start));
                setHours((r.end - r.start) / 60);
              }}
            />
          )}
        </div>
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

/** A reminder's settings: how often, from when, until when, and minutes that come off its days. */
function ReminderFields({ w, set, today, inputs, update, ticks }: { w: Work; set: SetWork; today: ISODate; inputs: PlanInput; update: (fn: (d: PlanInput) => PlanInput | void, key?: string) => void; ticks: Set<string> }) {
  const r = w.repeat;
  const { how, fromDone, next, shows } = reminderSettings(w, inputs, today, ticks);
  return (
    <>
      <Row label="How often">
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
      </Row>
      <Row label={how === "once" ? "On" : "Starting"}>
      <Line>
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
      </Line>
      </Row>
      {how !== "once" && (
        <Row label="Until">
        <Line>
          <DateField className="w-36" value={w.deadline ?? ""} onChange={(v) => set((b) => putOrClear(b, "deadline", v))} aria-label="Until" refs={taskDayRefs(inputs, w, "deadline", set)} />
          {!w.deadline && <span className="text-muted-foreground">no end</span>}
        </Line>
        <StopField key={w.id} w={w} inputs={inputs} update={update} />
        </Row>
      )}
      <p className="text-xs text-muted-foreground">{shows}</p>
    </>
  );
}

function ReminderTakes({ w, set }: { w: Work; set: SetWork }) {
  return (
    <Row label="Takes">
      <label className="flex flex-wrap items-center gap-1.5">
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
    </Row>
  );
}
