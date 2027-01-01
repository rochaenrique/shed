"use client";

import { ArrowDown, ArrowUp, Check, ChevronDown, CircleSlash, Clock, Flag, Hourglass, Play, Plus, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { fmtH, fmtLogged, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { actionOf } from "@/logic/keymap";
import {
  addToDay,
  bufferText,
  daysName,
  didChoices,
  didMinutes,
  dropOrder,
  finishRow,
  giveRow,
  hasOwnOrder,
  HAVE,
  haveNow,
  haveTime,
  headText,
  hoursToAdd,
  isListDay,
  keepMoved,
  kindName,
  LIST_SORTS,
  listView,
  movedBy,
  movedText,
  putRow,
  rowNote,
  rowProgress,
  setListSort,
  skipRow,
  switchedByHand,
  toAdd,
  undoDid,
  usualMinutes,
  whyThis,
  type Added,
  type DayTask,
  hoursByWeek,
  type ListView,
} from "@/logic/list-day";
import type { AskFor } from "@/logic/questions";
import { extendSelection, focusSelected, moveCursor, selectedTask, selectedTasks, selectRange, selectTask, toggleSelected } from "@/logic/selection";
import type { TaskInfo } from "@/logic/task-info";
import type { CheckingIn } from "@/logic/today-checkins";
import { hoursText, riskText, riskToday, weekHours } from "@/logic/behind";
import { listPercents } from "@/logic/switches";
import { runCommandOn } from "@/logic/commands";
import { addForDay, describeCapture, readForDay } from "@/logic/quick-capture";
import { tick, timerRun } from "@/logic/timer";
import { useTimer } from "@/lib/pomodoro";
import { Tomato } from "./pomodoro-face";
import { DurationField } from "./fields";
import { SeveralTasks } from "./several-tasks";
import { TaskName } from "./task-name";
import { StartNow } from "./waiting-note";
import { RowRing, RowSays, tint } from "./steps";
import type { RowMarks } from "@/logic/steps";
import { useLeftRisks, useListSort, useSelectedTask, useSelection, useSwitch } from "./use-stores";

/**
 * A List day in Today (docs/list-days-plan.md §1, §2): how much is done and left, the day's tasks in order with how long
 * to spend on each, what waits, and what was done. What's read and what each button does is in logic/list-day.ts.
 */

/** What kind of day it is, by its title: pressed, how to change it. Each choice is a command (commands.ts, `day-*`) on this day. */
export function DayKind({ inputs, dates, today }: { inputs: PlanInput; dates: string[]; today: string }) {
  const [open, setOpen] = useState(false);
  const lists = dates.filter((d) => isListDay(inputs, d)).length;
  const list = lists === dates.length;
  const over = dates.every((d) => d < today);
  const week = open ? (dates.map((d) => hoursByWeek(inputs, d)).find((h) => h !== null) ?? null) : null;
  const go = (id: string) => {
    setOpen(false);
    runCommand(id);
  };
  return (
    <>
      <Button size="xs" variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)} title={list ? "Hours and an order, with no clock times. Change it here" : "Planned at clock times. Change it here"} data-testid="day-kind">
        {lists && !list ? `${lists} List days, ${dates.length - lists} Timeline days` : `${kindName(list ? "list" : "timeline")}${dates.length > 1 ? "s" : ""}`} <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
      </Button>
      {open && (
        <span className="flex basis-full flex-wrap items-center gap-1 rounded-md border border-border/60 p-1.5" role="toolbar" aria-label="Kind of day">
          {over ? (
            <span className="px-1 text-xs text-muted-foreground">A day that is over stays as it was.</span>
          ) : list ? (
            <>
              <Button size="xs" variant="outline" onClick={() => go("day-hours")}>
                Hours for {daysName(dates, today)}…
              </Button>
              {week !== null && (
                <Button size="xs" variant="outline" onClick={() => go("day-week-hours")} title="Your work time that day less its events, and it follows them when they change">
                  As your week has it{dates.length === 1 ? `: ${fmtH(week)}` : ""}
                </Button>
              )}
              <Button size="xs" variant="outline" onClick={() => go("day-timeline")} title="Clock times again. What was logged stays">
                Make it a Timeline day
              </Button>
              <label className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground" title="Says each day how this week's List days stand against their hours. It never adds hours to a day">
                <Switch checked={!!inputs.keepHours} onCheckedChange={(on) => runCommand(on ? "day-keep-on" : "day-keep-off")} aria-label="Keep me to my hours" />
                Keep me to my hours
              </label>
            </>
          ) : (
            <>
              <Button size="xs" variant="outline" onClick={() => go("day-list")} title="About how many hours, and an ordered list of tasks with no clock times">
                Make {dates.length > 1 ? "them List days" : "it a List day"}…
              </Button>
              {lists > 0 && (
                <Button size="xs" variant="outline" onClick={() => go("day-timeline")}>
                  Make them Timeline days
                </Button>
              )}
            </>
          )}
          {!over && switchedByHand(inputs, dates) && (
            <Button size="xs" variant="ghost" onClick={() => go("day-usual")} title="As the plan or its routine has it">
              As usual
            </Button>
          )}
        </span>
      )}
    </>
  );
}

export interface ListProps {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  /** the day, and what a check-in needs */
  checking: CheckingIn;
  info: (id: string, name?: string) => TaskInfo;
  ask: AskFor;
  onOpen: (workId: string) => void;
  onSwitchDay?: () => void;
  /** a row's own colours while blocks are marked (block-marks.ts) */
  rowClass?: (workId: string) => string | undefined;
  /** how far each is: its ring and tint (logic/steps.ts); null with those hidden */
  marks: (workId: string) => RowMarks | null;
  /** commands on the current task or the list (block-*, day-*), from the palette or a key */
  command?: { id: string; n: number } | null;
  onCommandDone?: () => void;
  /** the day's events */
  events?: ReactNode;
}

/** The commands a List day carries out itself. */
export const onList = (id: string) => /^block-/.test(id) || ["day-add", "day-have", "day-did", "day-up", "day-down", "day-finish", "day-own-order"].includes(id);

type Open = { workId: string; what: "did" | "time" } | null;

export function ListDay(p: ListProps) {
  const { inputs, sched, log, checking, info, onOpen } = p;
  const { date, today, now } = checking;
  const isToday = date === today;
  const sort = useListSort();
  const percents = useSwitch(listPercents);
  const left = useLeftRisks();
  // hours on the timer count as they go, each minute
  const timer = useListTimer(log, date);
  const v = listView(inputs, sched, log, date, isToday ? now : null, sort, timer);
  const going = timer?.going ?? false;
  const name = (id: string) => info(id).base;
  const selected = useSelectedTask();
  const all = useSelection().ids;
  const [open, setOpen] = useState<Open>(null);
  const [adding, setAdding] = useState(false);
  const [having, setHaving] = useState(false);
  const [added, setAdded] = useState<Added | null>(null);
  const [drag, setDrag] = useState<{ workId: string; over: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const focusOn = (workId: string) => setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-task="${CSS.escape(workId)}"] button`)?.focus(), 60);
  // several rows picked as in Tasks (selection.ts): what is done to them is a command on the selected tasks
  const ids = v ? [...v.rows, ...v.waiting].map((t) => t.workId) : [];
  const picked = all.length > 1 ? ids.filter((id) => all.includes(id)) : [];
  const nameOf = (id: string | null) => (id ? box.current?.querySelector<HTMLElement>(`[data-task="${CSS.escape(id)}"] [data-row-name] button`) : null);
  /** Shift and Ctrl on a row; on one of its buttons they are the button's (the timer's). */
  const onRowMouse = (e: MouseEvent, id: string) => {
    if (!(e.shiftKey || e.ctrlKey || e.metaKey) || e.button !== 0) return false;
    const control = (e.target as HTMLElement).closest("button, input");
    return !control || !!control.closest("[data-row-name]") ? id : false;
  };
  const onPickKeys = (e: KeyboardEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-task]")?.dataset.task;
    if (!id || (e.target as HTMLElement).closest("input, [role='slider']")) return;
    const a = actionOf(e.nativeEvent, "list");
    if (e.key === "Escape" && picked.length > 1) selectTask(id);
    else if (a === "list-extend-down" || a === "list-extend-up") extendSelection(ids, id, a === "list-extend-down" ? 1 : -1);
    else if (a === "list-toggle-one") toggleSelected(id);
    else if (a === "list-cursor-down" || a === "list-cursor-up") {
      const to = ids[ids.indexOf(id) + (a === "list-cursor-down" ? 1 : -1)];
      if (to) moveCursor(to);
    } else return;
    e.preventDefault();
    e.stopPropagation();
    nameOf(selectedTask())?.focus();
  };
  const put = (t: DayTask, to: number) => {
    if (v && putRow({ ...checking, inputs }, v.rows, t.workId, to)) focusOn(t.workId);
  };

  // a command: on the selected task when the list has it, else on the first
  const { command, onCommandDone } = p;
  const target = v && ([...v.rows, ...v.waiting].find((x) => x.workId === selected) ?? v.rows[0]);
  // those that open something here
  const [opened, setOpened] = useState(0);
  if (command && v && command.n !== opened && onList(command.id)) {
    setOpened(command.n);
    if (command.id === "day-add") setAdding(true);
    else if (command.id === "day-have") setHaving(true);
    else if (target && (command.id === "block-partial" || command.id === "day-did")) setOpen({ workId: target.workId, what: "did" });
    else if (target && command.id === "block-fix") setOpen({ workId: target.workId, what: "time" });
  }
  const ran = useRef(0);
  useEffect(() => {
    if (!command || !onList(command.id) || ran.current === command.n || !v) return;
    ran.current = command.n;
    onCommandDone?.();
    const t = target;
    const at = v.rows.findIndex((x) => x.workId === t?.workId);
    if (command.id === "day-own-order") checking.update((d) => dropOrder(d, date));
    else if (!t) return;
    else if (command.id === "block-done") tick(checking, t, name);
    else if (command.id === "day-finish") tick(checking, t, name, true);
    else if (command.id === "block-skip") skipRow(checking, t.workId);
    else if (command.id === "block-longer") giveRow(checking, t.workId, t.left + 0.5);
    else if (command.id === "block-shorter") giveRow(checking, t.workId, Math.max(0, t.left - 0.25));
    else if (command.id === "day-up" && at >= 0) put(t, at - 1);
    else if (command.id === "day-down" && at >= 0) put(t, at + 1);
  });

  if (!v) return <p className="text-sm text-muted-foreground">Nothing planned yet.</p>;
  const moved = added?.date === date ? movedBy(added, inputs, sched, log) : [];
  const total = Math.max(v.of, v.worked, 0.25);
  const risk = isToday ? riskToday({ inputs, sched, log, today, now, onTimer: timer?.hours }, left) : null;
  const week = isToday && inputs.keepHours ? weekHours(inputs, log, today, timer?.hours) : null;

  const row = (t: DayTask & { why?: string }, i: number, waiting = false) => {
    const how = rowProgress(t, percents);
    const far = p.marks(t.workId);
    const done = tint(far);
    return (
    <li
      key={t.workId}
      data-task={t.workId}
      data-selected={t.workId === selected || picked.includes(t.workId) || undefined}
      data-keylist-start={i === 0 && !waiting ? true : undefined}
      // focus coming to one of several picked, or to where Ctrl+arrows put the cursor, leaves them picked
      onFocus={() => (selectedTasks().includes(t.workId) ? focusSelected(t.workId) : selectedTask() !== t.workId && selectTask(t.workId))}
      onMouseDown={(e) => {
        if (!onRowMouse(e, t.workId)) return;
        e.preventDefault();
        if (e.shiftKey) selectRange(ids, t.workId);
        else toggleSelected(t.workId);
      }}
      onClickCapture={(e) => {
        if (!onRowMouse(e, t.workId)) return;
        // its name doesn't open it then
        e.preventDefault();
        e.stopPropagation();
        nameOf(selectedTask())?.focus();
      }}
      onClick={() => selectTask(t.workId)}
      draggable={!waiting}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.name);
        setDrag({ workId: t.workId, over: i });
      }}
      onDragOver={(e) => {
        if (!drag || waiting) return;
        e.preventDefault();
        if (drag.over !== i) setDrag({ ...drag, over: i });
      }}
      onDragEnd={() => setDrag(null)}
      onDrop={(e) => {
        e.preventDefault();
        const x = v.rows.find((r) => r.workId === drag?.workId);
        setDrag(null);
        if (x) put(x, i);
      }}
      style={done.style}
      className={cn(
        done.className,
        "group/row relative flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-border/60 px-2 py-1.5 text-sm",
        waiting && "opacity-60",
        // the first stands apart under its own heading; a background only ever says how far a task is
        i === 0 && !waiting && v.rows.length > 1 && "mb-2",
        t.workId === selected && "border-sky-400",
        // a background only says how far a task is: the picked ones have the line at their side too
        picked.includes(t.workId) && "border-sky-400 shadow-[inset_3px_0_0_var(--color-sky-400)]",
        drag && drag.workId !== t.workId && drag.over === i && "border-dashed border-sky-400",
        p.rowClass?.(t.workId),
      )}
    >
      {going && isToday && !waiting && (
        <span className="w-3 text-center text-[11px] text-muted-foreground tabular-nums" title={i < 9 ? `${i + 1}: the timer goes to it; Shift+${i + 1}: it too` : undefined}>
          {i < 9 ? i + 1 : ""}
        </span>
      )}
      {!waiting && (
        <Button size="icon-xs" variant="outline" aria-label={`Done: ${t.name}`} title={t.last ? "Done: the task is finished" : `Its ${fmtLogged(t.left)} of the day are done`} onClick={() => tick(checking, t, name)} className="size-7 rounded-full text-transparent hover:text-emerald-300 focus-visible:text-emerald-300 sm:size-5">
          <Check />
        </Button>
      )}
      <RowRing marks={far} />
      <RowSays marks={far} />
      <span className="flex min-w-32 flex-1 flex-col gap-0.5">
        <span data-row-name className="flex min-w-0">
          <TaskName info={info(t.workId, t.name)} onOpen={() => onOpen(t.workId)} />
        </span>
        {(how || rowNote(t, date)) && (
          <span className="text-[11px] text-muted-foreground">
            {how && (
              <span className="text-foreground/80 tabular-nums" title={how.title} data-testid="row-progress">
                {how.text}
              </span>
            )}
            {how && rowNote(t, date) && " · "}
            {rowNote(t, date)}
          </span>
        )}
        {waiting && <span className="text-[11px] text-muted-foreground">waits for {v.waitsFor.get(t.workId)?.join(", ") || "another task"}</span>}
        {waiting && <StartNow inputs={inputs} log={log} update={checking.update} id={t.workId} row />}
      </span>
      {/* its time over its buttons, so the name has the room; on a phone the buttons have a line of their own */}
      <span className="contents @xl:flex @xl:flex-none @xl:flex-col @xl:items-end @xl:gap-0.5">
        <span className="flex max-w-1/2 flex-wrap items-center justify-end gap-x-2 @xl:max-w-none">
          {t.at !== undefined && <Clock className="size-3 text-muted-foreground" aria-label="at a set time" />}
          {t.must && <span className="text-[11px] text-amber-300">needed {isToday ? "today" : "that day"}</span>}
          {(timer?.of.get(t.workId) ?? 0) >= 1 / 60 && <span className="text-[11px] text-emerald-300 tabular-nums">{fmtLogged(timer!.of.get(t.workId)!)} on the timer</span>}
          <span className="text-sm font-medium tabular-nums">
            {t.noLength && "~"}
            {fmtH(Math.ceil(t.left * 4 - 1e-6) / 4)}
          </span>
        </span>
        {!waiting && (
          <span className="flex basis-full justify-end gap-0.5 @xl:basis-auto" role="toolbar" aria-label={`Actions for ${t.name}`}>
            {isToday && (
              <Button
                size="icon-xs"
                variant="ghost"
                className={cn(timer?.on.includes(t.workId) && "text-emerald-300")}
                aria-pressed={timer?.on.includes(t.workId) ?? false}
                aria-label={`${going ? "The timer goes to" : "Start the timer on"}: ${t.name}`}
                title={going ? "The time goes to it from now on (Shift: it too)" : "Start the timer on it (S)"}
                onClick={(e) => runCommandOn(going && e.shiftKey ? "timer-add" : "timer-start", t.workId)}
              >
                <Play />
              </Button>
            )}
            <Button size="xs" variant="ghost" aria-label={`Did: ${t.name}`} title="Did…: how long you worked on it" aria-expanded={open?.workId === t.workId && open.what === "did"} onClick={() => setOpen(open?.workId === t.workId && open.what === "did" ? null : { workId: t.workId, what: "did" })}>
              Did…
            </Button>
            {!t.last && (
              <Button size="icon-xs" variant="ghost" aria-label={`Finish the task: ${t.name}`} title="The whole task is finished" onClick={() => tick(checking, t, name, true)}>
                <Flag />
              </Button>
            )}
            <Button size="icon-xs" variant="ghost" aria-label={`Time for it: ${t.name}`} title={`How long for it ${isToday ? "today" : "that day"}…`} onClick={() => setOpen({ workId: t.workId, what: "time" })}>
              <Hourglass />
            </Button>
            <Button size="icon-xs" variant="ghost" aria-label={`${t.skipped ? "Back up" : "Not now"}: ${t.name}`} title={t.skipped ? "Back where it was" : "Not now: to the end of the list"} onClick={() => skipRow(checking, t.workId)}>
              {t.skipped ? <Undo2 /> : <CircleSlash />}
            </Button>
            <Button size="icon-xs" variant="ghost" aria-label={`Move up: ${t.name}`} title="Up, this day only (Alt+Up, or drag it)" disabled={i === 0} onClick={() => put(t, i - 1)}>
              <ArrowUp />
            </Button>
            <Button size="icon-xs" variant="ghost" aria-label={`Move down: ${t.name}`} title="Down, this day only (Alt+Down, or drag it)" disabled={i === v.rows.length - 1} onClick={() => put(t, i + 1)}>
              <ArrowDown />
            </Button>
          </span>
        )}
      </span>
      {open?.workId === t.workId && open.what === "did" && (
        <Did
          planned={t.left}
          usual={usualMinutes(inputs, log, t.workId)}
          onClose={() => (setOpen(null), focusOn(t.workId))}
          onLog={(m) => {
            setOpen(null);
            didMinutes(checking, t, m);
          }}
        />
      )}
      {open?.workId === t.workId && open.what === "time" && (
        <TimeFor
          left={t.left}
          onClose={() => (setOpen(null), focusOn(t.workId))}
          onSet={(h) => {
            setOpen(null);
            giveRow(checking, t.workId, h);
          }}
        />
      )}
    </li>
    );
  };

  return (
    <>
      <section className="flex flex-col gap-2" aria-label="Day summary">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium tabular-nums">{headText(v)}</span>
          {bufferText(v) && <span className="text-xs text-muted-foreground">{bufferText(v)}</span>}
          {week && (
            <span className={cn("ml-auto text-xs tabular-nums", week.done < week.of - 0.125 ? "text-amber-300" : "text-muted-foreground")} title="Worked on this week's List days up to yesterday, and what today has beyond its hours" data-testid="week-hours">
              this week {hoursText(week)}
            </span>
          )}
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={v.worked > v.of + 0.01 ? "bg-amber-400/80" : "bg-emerald-400/80"} style={{ width: `${Math.min(100, (v.worked / total) * 100)}%` }} />
        </div>
        {risk && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-sm text-amber-100" role="group" aria-label="Deadline at risk">
            <span className="min-w-48 flex-1">{riskText(risk, today)}.</span>
            {risk.give !== null && (
              <Button size="xs" onClick={() => runCommand("day-risk-hours")} title={v.worked > 0 ? "From now, on top of what's done" : undefined}>
                Make today {fmtH(risk.give + Math.round(v.worked * 4) / 4)}
              </Button>
            )}
            <Button size="xs" variant="outline" onClick={() => runCommand("day-risk-deadline")}>
              Move the deadline…
            </Button>
            <Button size="xs" variant="ghost" onClick={() => runCommand("day-risk-leave")} title="It isn't said again today">
              Leave it
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {isToday && !timer && (
            <>
              <Button size="xs" onClick={() => runCommand("timer-toggle")} title="Start the timer on the selected task, else the first (S)">
                <Play /> Start
              </Button>
              <Button size="xs" variant="outline" onClick={() => runCommand("pomodoro-toggle")} title="The timer with rests: focus and rest, over and over (T)">
                <Tomato part={1} className="size-3.5" /> Pomodoro
              </Button>
              <Button size="xs" variant="ghost" onClick={() => runCommand("timer-unsure")} title="Start the timer and say later what you worked on (0)">
                Not sure yet
              </Button>
            </>
          )}
          {isToday && (
            <Button size="xs" variant="outline" aria-expanded={having} onClick={() => setHaving((x) => !x)} title="Say how long you have, and get a task for it (H)">
              I have…
            </Button>
          )}
          <Button size="xs" variant="outline" aria-expanded={adding} onClick={() => setAdding((x) => !x)} title="Another task on this day; what can best wait makes room">
            <Plus /> Add to {isToday ? "today" : "this day"}
          </Button>
          <label className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
            Sort
            <select value={sort} onChange={(e) => setListSort(e.target.value as typeof sort)} aria-label="Sort the list by" className="h-7 rounded-md border border-border bg-transparent px-1 text-xs text-foreground">
              {LIST_SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <PercentSwitch />
          {hasOwnOrder(inputs, date) && (
            <Button size="xs" variant="ghost" title="Drop the order you gave this day" onClick={() => checking.update((d) => dropOrder(d, date))}>
              Your order <X />
            </Button>
          )}
        </div>
        {having && <HaveTime {...p} starts={[]} onStart={(id) => (setHaving(false), runCommandOn("timer-start", id))} onClose={() => setHaving(false)} />}
        {adding && <AddToDay {...p} onAdded={(a) => (setAdded(a), setAdding(false))} onClose={() => setAdding(false)} />}
        {moved.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-100" role="status">
            <span className="min-w-0 flex-1">To make room, moved: {movedText(moved)}</span>
            <Button size="xs" variant="outline" onClick={() => (keepMoved(checking, moved, v), setAdded(null))} title="The day keeps its hours, and says how much is over">
              Keep {moved.length === 1 ? "it" : "them"} {isToday ? "today" : "that day"} too
            </Button>
            <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={() => setAdded(null)}>
              <X />
            </Button>
          </div>
        )}
      </section>

      <div ref={box} className="contents" onKeyDown={onPickKeys}>
      {v.rows.length > 0 && (
        <p className="-mb-1 text-xs text-emerald-300/90" data-testid="day-first">
          <span className="font-medium tracking-wide uppercase">First</span>
          {v.rows[0].why && <span className="text-muted-foreground"> · {v.rows[0].why}</span>}
        </p>
      )}
      {v.rows.length > 0 && (
        <ol
          ref={list}
          className="flex flex-col gap-1"
          aria-label="The day's list"
          data-keylist
          onKeyDown={(e) => {
            const a = actionOf(e.nativeEvent, "grid");
            if (a !== "grid-move-up" && a !== "grid-move-down") return;
            const id = (e.target as HTMLElement).closest<HTMLElement>("[data-task]")?.dataset.task;
            const i = v.rows.findIndex((t) => t.workId === id);
            if (i < 0) return;
            e.preventDefault();
            e.stopPropagation();
            put(v.rows[i], i + (a === "grid-move-up" ? -1 : 1));
          }}
        >
          {v.rows.map((t, i) => row(t, i))}
        </ol>
      )}
      {!v.rows.length && (
        <div className="flex flex-col gap-1 text-sm">
          <span className={v.allDone ? "font-medium text-emerald-300" : "text-muted-foreground"}>{v.allDone ? (isToday ? "Done for today." : "Done.") : v.waiting.length ? "All of it waits for something else." : v.of <= 0 ? "No hours for work: nothing is planned." : inputs.work.length ? "Nothing left to plan here." : "No tasks yet. Add what you have to do, and it's put in order here, today and the days after."}</span>
          {!inputs.work.length && !adding && (
            <Button size="xs" className="self-start" onClick={() => setAdding(true)}>
              <Plus /> Add the first one
            </Button>
          )}
          {v.extra.length > 0 && (
            <>
              <span className="text-xs text-muted-foreground">If you want to go on:</span>
              <ol className="flex flex-col gap-0.5" data-keylist aria-label="Next tasks">
                {v.extra.map((t) => (
                  <li key={t.workId} className="flex items-center gap-2">
                    <TaskName info={info(t.workId, t.name)} onOpen={() => onOpen(t.workId)} className="min-w-24" />
                    <span className="text-xs text-muted-foreground">{whyThis(t)}</span>
                    <Button size="xs" variant="ghost" className="ml-auto" aria-label={`Did: ${t.name}`} aria-expanded={open?.workId === t.workId} onClick={() => setOpen(open?.workId === t.workId ? null : { workId: t.workId, what: "did" })}>
                      Did…
                    </Button>
                    {open?.workId === t.workId && <Did planned={hoursToAdd(inputs, t)} usual={usualMinutes(inputs, log, t.workId)} onClose={() => setOpen(null)} onLog={(m) => (setOpen(null), didMinutes(checking, t, m))} />}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
      {v.waiting.length > 0 && (
        <section className="flex flex-col gap-1" aria-label="Waiting">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Waiting</h3>
          <ol className="flex flex-col gap-1" data-keylist>
            {v.waiting.map((t, i) => row(t, i, true))}
          </ol>
        </section>
      )}
      {picked.length > 1 && <SeveralTasks ids={picked} inputs={inputs} />}
      </div>
      {p.events}
      {v.did.length > 0 && (
        <section className="flex flex-col gap-1 text-sm" aria-label="Completed">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Done {isToday ? "today" : "that day"}</h3>
          <ol className="flex flex-col gap-0.5" data-keylist>
            {v.did.map((w) => (
              <li key={w.workId} className="flex items-center gap-2 text-muted-foreground">
                {w.finished ? <Flag className="size-3.5 shrink-0 text-emerald-300" aria-label="finished" /> : <Check className="size-3.5 shrink-0 text-emerald-300" aria-hidden />}
                <TaskName info={info(w.workId, w.name)} onOpen={() => onOpen(w.workId)} done className="flex-none" />
                <span className="text-xs tabular-nums">
                  {w.finished ? "finished" : ""}
                  {w.finished && w.hours > 0 ? " · " : ""}
                  {w.hours > 0 ? fmtLogged(w.hours) : ""}
                </span>
                {w.finished ? (
                  <Button size="xs" variant="ghost" onClick={() => finishRow(checking, w.workId)} title="The task isn't finished: its time stays">
                    Reopen
                  </Button>
                ) : null}
                <Button size="xs" variant="ghost" aria-label={`Undo ${w.name}`} title="Take back its time of the day" onClick={() => undoDid(checking, w)}>
                  <Undo2 /> Undo
                </Button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

/** How far the day's tasks are as percentages or as time: by the sort of a List day, by the title of a Timeline day. */
export function PercentSwitch() {
  const percents = useSwitch(listPercents);
  return (
    <Button size="xs" variant={percents ? "secondary" : "ghost"} aria-pressed={percents} aria-label="How far tasks are as percentages" title={percents ? "Shows how far each task is, and where this takes it, in percent. Press for time instead" : "Show how far each task is, and where this takes it, in percent"} onClick={() => runCommand(percents ? "day-percent-off" : "day-percent-on")}>
      %
    </Button>
  );
}

/** "Did…": how long you worked on it. Buttons, a slider, or typed; Enter logs, Esc closes. */
export function Did({ planned, usual, onLog, onClose }: { planned: number; usual: number | null; onLog: (minutes: number) => void; onClose: () => void }) {
  const choices = didChoices(planned, usual);
  const [minutes, setMinutes] = useState(choices[0]?.minutes ?? 30);
  const most = Math.max(120, Math.ceil((planned * 60 * 1.5) / 30) * 30, usual ?? 0);
  return (
    <form
      aria-label="How long"
      className="flex basis-full flex-wrap items-center gap-2 border-t border-border/60 pt-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (minutes > 0) onLog(minutes);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <span className="flex flex-wrap gap-1" role="toolbar" aria-label="Lengths">
        {choices.map((c, i) => (
          <Button key={c.minutes} type="button" size="xs" variant="outline" autoFocus={i === 0} title={c.usual ? "What you usually log on it" : c.planned ? "What was planned" : undefined} onClick={() => onLog(c.minutes)}>
            {fmtLogged(c.minutes / 60)}
            {c.usual ? <span className="text-muted-foreground">usual</span> : c.planned ? <span className="text-muted-foreground">planned</span> : null}
          </Button>
        ))}
      </span>
      <Slider aria-label="Minutes" className="min-w-32 flex-1" min={0} max={most} step={5} value={[Math.min(most, minutes)]} onValueChange={(x) => setMinutes(Array.isArray(x) ? x[0] : (x as number))} />
      <DurationField unit="m" value={minutes} min={1} max={1440} presets={[]} onChange={setMinutes} onEnter={() => minutes > 0 && onLog(minutes)} className="w-20" aria-label="Time spent" />
      <Button type="submit" size="xs">
        Log {fmtLogged(minutes / 60)}
      </Button>
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
        <X />
      </Button>
    </form>
  );
}

/** How long the day gives a task: more or less than planned, or none of it. */
function TimeFor({ left, onSet, onClose }: { left: number; onSet: (hours: number) => void; onClose: () => void }) {
  const [hours, setHours] = useState(Math.ceil(left * 4 - 1e-6) / 4);
  return (
    <form
      aria-label="Time for it"
      className="flex basis-full flex-wrap items-center gap-2 border-t border-border/60 pt-1.5 text-xs text-muted-foreground"
      onSubmit={(e) => {
        e.preventDefault();
        onSet(hours);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      Give it
      <DurationField value={hours} min={0} max={24} step={0.25} presets={[0.25, 0.5, 1, 1.5, 2, 3]} onChange={setHours} onEnter={() => onSet(hours)} className="w-20" aria-label="Hours for it" />
      <Button type="submit" size="xs">
        Set
      </Button>
      <Button type="button" size="xs" variant="ghost" onClick={() => onSet(0)} title="None of it this day: it goes to another">
        Not this day
      </Button>
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
        <X />
      </Button>
    </form>
  );
}

/** "Add to today": the ready tasks, found by typing; Enter puts the marked one on the day. */
export function AddToDay({ inputs, sched, log, checking, info, onAdded, onClose }: Pick<ListProps, "inputs" | "sched" | "log" | "checking" | "info"> & { onAdded: (a: Added | null) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const isToday = checking.date === checking.today;
  const found = toAdd(inputs, sched, log, checking.date, isToday ? checking.now : null, query).slice(0, 8);
  // what is typed as a task of its own, after those it finds
  const made = readForDay(query, inputs, checking.today, checking.now);
  const last = found.length - (made ? 0 : 1);
  const on = Math.min(at, last);
  const add = (t: DayTask) => onAdded(addToDay(checking, t));
  const make = () => made && (addForDay(checking, made), onAdded(null));
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-2" aria-label="Add to the day" role="group">
      <input
        autoFocus
        value={query}
        onChange={(e) => (setQuery(e.target.value), setAt(0))}
        placeholder="A task, or a new one: Write the letter 1h"
        aria-label="Task to add"
        className="h-8 rounded-md border border-border bg-transparent px-2 text-sm"
        onKeyDown={(e) => {
          const a = actionOf(e.nativeEvent, "list");
          if (e.key === "Escape") onClose();
          else if (e.key === "Enter" && found[on]) add(found[on]);
          else if (e.key === "Enter" && made) make();
          else if (a === "list-down") setAt(Math.min(last, on + 1));
          else if (a === "list-up") setAt(Math.max(0, on - 1));
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <ul className="flex flex-col" data-keylist>
        {found.map((t, i) => (
          <li key={t.workId}>
            <button type="button" onClick={() => add(t)} className={cn("flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-muted/50", i === on && "bg-muted/60")}>
              <TaskName info={info(t.workId, t.name)} className="min-w-24" />
              {t.left > 0 && <span className="text-[11px] text-muted-foreground">on the list, more of it</span>}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">+{fmtH(hoursToAdd(inputs, t))}</span>
            </button>
          </li>
        ))}
        {made && (
          <li>
            <button type="button" onClick={make} className={cn("flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-muted/50", on === found.length && "bg-muted/60")}>
              <Plus className="size-3.5 shrink-0" /> <span className="min-w-0 truncate">New task: {describeCapture(made)}</span>
            </button>
          </li>
        )}
        {!found.length && !query && <li className="px-1.5 py-1 text-xs text-muted-foreground">{inputs.work.length ? "Every ready task is on it already. Type a new one." : "No tasks yet. Type the first one, with about how long it takes if you know."}</li>}
      </ul>
    </div>
  );
}

/** Hours on the timer that this day's list counts already, and the tasks on. Null with no timer that day. */
function useListTimer(log: LogEntry[], date: string) {
  const t = useTimer(log, "minute");
  const run = timerRun();
  if (!t || !run || run.date !== date) return null;
  return { hours: t.pending.hours, of: t.pending.of, parts: (run.timer!.parts ?? []).filter((id) => !t.view.on.some((x) => x.id === id)), going: t.view.state === "going", on: t.view.state === "going" ? t.view.on.map((x) => x.id) : [] };
}

/** "I have 30m": a length, and what to do in it: one with its reason, up to two others. Enter starts the first; the others are a Tab and the arrows away. */
export function HaveTime({ inputs, sched, log, checking, info, starts, startLabel = "Start", onStart, onClose }: Pick<ListProps, "inputs" | "sched" | "log" | "checking" | "info"> & { /** when things with a time begin (a Timeline day) */ starts: number[]; startLabel?: string; onStart: (workId: string, hours: number) => void; onClose: () => void }) {
  const { date, now } = checking;
  const [minutes, setMinutes] = useState(() => haveNow(inputs, starts, date, now));
  const { offers } = haveTime(inputs, sched, log, date, now, minutes);
  const take = () => offers[0] && onStart(offers[0].task.workId, offers[0].hours);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector<HTMLElement>("input")?.focus(), []);
  return (
    <div
      ref={box}
      className="flex flex-col gap-1.5 rounded-md border border-border p-2 text-sm"
      role="group"
      aria-label="I have"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <form
        className="flex flex-wrap items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          take();
        }}
      >
        I have
        <DurationField unit="m" value={minutes} min={1} max={1440} presets={[]} onChange={setMinutes} onEnter={take} className="w-20" aria-label="Time I have" />
        <span className="flex gap-1" role="toolbar" aria-label="Lengths">
          {HAVE.map((m) => (
            <Button key={m} type="button" size="xs" variant={m === minutes ? "secondary" : "ghost"} onClick={() => setMinutes(m)}>
              {fmtLogged(m / 60)}
            </Button>
          ))}
        </span>
        <Button type="submit" size="xs" disabled={!offers.length}>
          <Play /> {startLabel}
        </Button>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="Close" className="ml-auto" onClick={onClose}>
          <X />
        </Button>
      </form>
      <ul className="flex flex-col" data-keylist aria-label="What to do">
        {offers.map((o, i) => (
          <li key={o.task.workId}>
            <button type="button" onClick={() => onStart(o.task.workId, o.hours)} className={cn("flex w-full flex-wrap items-center gap-x-2 rounded px-1.5 py-1 text-left hover:bg-muted/50", !i && "bg-muted/60")}>
              <TaskName info={info(o.task.workId, o.task.name)} className="min-w-24" />
              <span className={cn("text-xs", i ? "text-muted-foreground" : "text-emerald-300")}>
                {o.why}
                {o.extra && ", from a later day"}
              </span>
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{o.how}</span>
            </button>
          </li>
        ))}
        {!offers.length && <li className="px-1.5 py-1 text-xs text-muted-foreground">Nothing is ready to be worked on.</li>}
      </ul>
    </div>
  );
}

/** Focus on a List day: the first of the list, large, and the two after it. */
export function FocusFirst(p: ListProps) {
  const { inputs, sched, log, checking, info, onOpen, command, onCommandDone } = p;
  const timer = useListTimer(log, checking.date);
  const v: ListView | null = listView(inputs, sched, log, checking.date, checking.now, useListSort(), timer);
  const name = (id: string) => info(id).base;
  const [did, setDid] = useState(false);
  const t = v?.rows[0];
  const percents = useSwitch(listPercents);
  const how = t && rowProgress(t, percents);
  const [opened, setOpened] = useState(0);
  if (command && t && command.n !== opened && (command.id === "block-partial" || command.id === "day-did")) {
    setOpened(command.n);
    setDid(true);
  }
  const ran = useRef(0);
  useEffect(() => {
    if (!command || !onList(command.id) || ran.current === command.n) return;
    ran.current = command.n;
    onCommandDone?.();
    if (!t) return;
    if (command.id === "block-done") tick(checking, t, name);
    else if (command.id === "day-finish") tick(checking, t, name, true);
    else if (command.id === "block-skip") skipRow(checking, t.workId);
  });
  if (!v) return null;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 bg-background/85 p-5" aria-label="Do now">
      <span className="text-xs text-muted-foreground tabular-nums">{headText(v)}</span>
      {t ? (
        <>
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-2">
              <RowRing marks={p.marks(t.workId)} />
              <TaskName info={info(t.workId, t.name)} onOpen={() => onOpen(t.workId)} className="text-xl font-semibold" />
            </span>
            <span className="text-2xl font-semibold tabular-nums">{fmtH(Math.ceil(t.left * 4 - 1e-6) / 4)}</span>
            {t.why && <span className="text-xs text-emerald-300/90">First: {t.why}</span>}
            {how && (
              <span className="text-xs text-foreground/80 tabular-nums" title={how.title}>
                {how.text}
              </span>
            )}
            {rowNote(t, checking.date) && <span className="text-xs text-muted-foreground">{rowNote(t, checking.date)}</span>}
          </div>
          <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Actions">
            <Button onClick={() => tick(checking, t, name)}>
              <Check /> Done
            </Button>
            {!timer && (
              <Button variant="outline" onClick={() => runCommandOn("timer-start", t.workId)} title="Start the timer on it (S)">
                <Play /> Start
              </Button>
            )}
            <Button variant="outline" onClick={() => setDid((x) => !x)}>
              Did…
            </Button>
            <Button variant="outline" onClick={() => skipRow(checking, t.workId)} title="Not now: to the end of the list">
              <CircleSlash /> Not now
            </Button>
            {!t.last && (
              <Button variant="ghost" onClick={() => tick(checking, t, name, true)}>
                <Flag /> Whole task finished
              </Button>
            )}
          </div>
          {did && <Did key={t.workId} planned={t.left} usual={usualMinutes(inputs, log, t.workId)} onClose={() => setDid(false)} onLog={(m) => (setDid(false), didMinutes(checking, t, m))} />}
        </>
      ) : (
        <span className="text-sm">{v.allDone ? "Done for today." : "Nothing to do now."}</span>
      )}
      {v.rows.length > 1 && (
        <ol className="flex flex-col gap-1 border-t border-border/60 pt-3 text-sm text-muted-foreground" aria-label="Then">
          {v.rows.slice(1, 3).map((x) => (
            <li key={x.workId} className="flex items-center gap-2">
              Then <TaskName info={info(x.workId, x.name)} onOpen={() => onOpen(x.workId)} className="min-w-24" />
              <span className="ml-auto tabular-nums">{fmtH(Math.ceil(x.left * 4 - 1e-6) / 4)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
