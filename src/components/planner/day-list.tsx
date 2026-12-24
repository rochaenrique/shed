"use client";

import { ArrowDown, ArrowUp, Check, ChevronDown, CircleSlash, Clock, Flag, Hourglass, Plus, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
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
  setListSort,
  skipRow,
  switchedByHand,
  tickRow,
  toAdd,
  undoDid,
  usualMinutes,
  whyThis,
  type Added,
  type DayTask,
  type ListView,
} from "@/logic/list-day";
import type { AskFor } from "@/logic/questions";
import { selectTask } from "@/logic/selection";
import type { TaskInfo } from "@/logic/task-info";
import type { CheckingIn } from "@/logic/today-checkins";
import { DurationField } from "./fields";
import { TaskName } from "./task-name";
import { useListSort, useSelectedTask } from "./use-stores";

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
              <Button size="xs" variant="outline" onClick={() => go("day-timeline")} title="Clock times again. What was logged stays">
                Make it a Timeline day
              </Button>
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
  /** commands on the current task or the list (block-*, day-*), from the palette or a key */
  command?: { id: string; n: number } | null;
  onCommandDone?: () => void;
  /** the day's events */
  events?: ReactNode;
}

/** The commands a List day carries out itself. */
export const onList = (id: string) => /^block-/.test(id) || ["day-add", "day-did", "day-up", "day-down", "day-finish", "day-own-order"].includes(id);

type Open = { workId: string; what: "did" | "time" } | null;

export function ListDay(p: ListProps) {
  const { inputs, sched, log, checking, info, onOpen } = p;
  const { date, today, now } = checking;
  const isToday = date === today;
  const sort = useListSort();
  const v = listView(inputs, sched, log, date, isToday ? now : null, sort);
  const selected = useSelectedTask();
  const [open, setOpen] = useState<Open>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<Added | null>(null);
  const [drag, setDrag] = useState<{ workId: string; over: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const focusOn = (workId: string) => setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-task="${CSS.escape(workId)}"] button`)?.focus(), 60);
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
    else if (command.id === "block-done") tickRow(checking, t);
    else if (command.id === "day-finish") tickRow(checking, t, true);
    else if (command.id === "block-skip") skipRow(checking, t.workId);
    else if (command.id === "block-longer") giveRow(checking, t.workId, t.left + 0.5);
    else if (command.id === "block-shorter") giveRow(checking, t.workId, Math.max(0, t.left - 0.25));
    else if (command.id === "day-up" && at >= 0) put(t, at - 1);
    else if (command.id === "day-down" && at >= 0) put(t, at + 1);
  });

  if (!v) return <p className="text-sm text-muted-foreground">Nothing planned yet.</p>;
  const moved = added?.date === date ? movedBy(added, inputs, sched, log) : [];
  const total = Math.max(v.of, v.worked, 0.25);

  const row = (t: DayTask & { why?: string }, i: number, waiting = false) => (
    <li
      key={t.workId}
      data-task={t.workId}
      data-selected={t.workId === selected || undefined}
      data-keylist-start={i === 0 && !waiting ? true : undefined}
      onFocus={() => selectTask(t.workId)}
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
      className={cn(
        "group/row flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-border/60 px-2 py-1.5 text-sm",
        i === 0 && !waiting && "border-emerald-400/60 bg-emerald-400/5",
        waiting && "opacity-60",
        t.workId === selected && "border-sky-400/70 ring-1 ring-sky-400/50",
        drag && drag.workId !== t.workId && drag.over === i && "border-dashed border-sky-400",
        p.rowClass?.(t.workId),
      )}
    >
      {!waiting && (
        <Button size="icon-xs" variant="outline" aria-label={`Done: ${t.name}`} title={t.last ? "Done: the task is finished" : `Its ${fmtLogged(t.left)} of the day are done`} onClick={() => tickRow(checking, t)} className="size-7 rounded-full text-transparent hover:text-emerald-300 focus-visible:text-emerald-300 sm:size-5">
          <Check />
        </Button>
      )}
      <TaskName info={info(t.workId, t.name)} onOpen={() => onOpen(t.workId)} className="min-w-24" />
      {t.at !== undefined && <Clock className="size-3 text-muted-foreground" aria-label="at a set time" />}
      {t.must && <span className="text-[11px] text-amber-300">needed {isToday ? "today" : "that day"}</span>}
      <span className="ml-auto text-sm font-medium tabular-nums">{fmtH(Math.ceil(t.left * 4 - 1e-6) / 4)}</span>
      {!waiting && (
        <span className="flex basis-full justify-end gap-0.5 @xl:basis-auto" role="toolbar" aria-label={`Actions for ${t.name}`}>
          <Button size="xs" variant="ghost" aria-label={`Did: ${t.name}`} title="Did…: how long you worked on it" aria-expanded={open?.workId === t.workId && open.what === "did"} onClick={() => setOpen(open?.workId === t.workId && open.what === "did" ? null : { workId: t.workId, what: "did" })}>
            Did…
          </Button>
          {!t.last && (
            <Button size="icon-xs" variant="ghost" aria-label={`Finish the task: ${t.name}`} title="The whole task is finished" onClick={() => tickRow(checking, t, true)}>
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
      {(t.why || rowNote(t, date)) && (
        <span className="basis-full text-[11px] text-muted-foreground sm:pl-7">
          {t.why && !waiting && <span className="text-emerald-300/90">First: {t.why}</span>}
          {t.why && rowNote(t, date) && " · "}
          {rowNote(t, date)}
        </span>
      )}
      {waiting && <span className="basis-full text-[11px] text-muted-foreground">waits for {v.waitsFor.get(t.workId)?.join(", ") || "another task"}</span>}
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

  return (
    <>
      <section className="flex flex-col gap-2" aria-label="Day summary">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium tabular-nums">{headText(v)}</span>
          {bufferText(v) && <span className="text-xs text-muted-foreground">{bufferText(v)}</span>}
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={v.worked > v.of + 0.01 ? "bg-amber-400/80" : "bg-emerald-400/80"} style={{ width: `${Math.min(100, (v.worked / total) * 100)}%` }} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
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
          {hasOwnOrder(inputs, date) && (
            <Button size="xs" variant="ghost" title="Drop the order you gave this day" onClick={() => checking.update((d) => dropOrder(d, date))}>
              Your order <X />
            </Button>
          )}
        </div>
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
          <span className={v.allDone ? "font-medium text-emerald-300" : "text-muted-foreground"}>{v.allDone ? (isToday ? "Done for today." : "Done.") : v.waiting.length ? "All of it waits for something else." : v.of <= 0 ? "No hours for work: nothing is planned." : "Nothing left to plan here."}</span>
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
      <DurationField unit="m" value={minutes} min={1} max={1440} presets={[]} onChange={setMinutes} className="w-20" aria-label="Time spent" />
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
      <DurationField value={hours} min={0} max={24} step={0.25} presets={[0.25, 0.5, 1, 1.5, 2, 3]} onChange={setHours} className="w-20" aria-label="Hours for it" />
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
  const on = Math.min(at, found.length - 1);
  const add = (t: DayTask) => onAdded(addToDay(checking, t));
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-2" aria-label="Add to the day" role="group">
      <input
        autoFocus
        value={query}
        onChange={(e) => (setQuery(e.target.value), setAt(0))}
        placeholder="A task…"
        aria-label="Task to add"
        className="h-8 rounded-md border border-border bg-transparent px-2 text-sm"
        onKeyDown={(e) => {
          const a = actionOf(e.nativeEvent, "list");
          if (e.key === "Escape") onClose();
          else if (e.key === "Enter" && found[on]) add(found[on]);
          else if (a === "list-down") setAt(Math.min(found.length - 1, on + 1));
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
        {!found.length && <li className="px-1.5 py-1 text-xs text-muted-foreground">{query ? "No ready task matches." : "Every ready task is on it already."}</li>}
      </ul>
    </div>
  );
}

/** Focus on a List day: the first of the list, large, and the two after it. */
export function FocusFirst(p: ListProps) {
  const { inputs, sched, log, checking, info, onOpen, command, onCommandDone } = p;
  const v: ListView | null = listView(inputs, sched, log, checking.date, checking.now, useListSort());
  const [did, setDid] = useState(false);
  const t = v?.rows[0];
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
    if (command.id === "block-done") tickRow(checking, t);
    else if (command.id === "day-finish") tickRow(checking, t, true);
    else if (command.id === "block-skip") skipRow(checking, t.workId);
  });
  if (!v) return null;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-5" aria-label="Do now">
      <span className="text-xs text-muted-foreground tabular-nums">{headText(v)}</span>
      {t ? (
        <>
          <div className="flex flex-col gap-1">
            <TaskName info={info(t.workId, t.name)} onOpen={() => onOpen(t.workId)} className="text-xl font-semibold" />
            <span className="text-2xl font-semibold tabular-nums">{fmtH(Math.ceil(t.left * 4 - 1e-6) / 4)}</span>
            {t.why && <span className="text-xs text-emerald-300/90">First: {t.why}</span>}
            {rowNote(t, checking.date) && <span className="text-xs text-muted-foreground">{rowNote(t, checking.date)}</span>}
          </div>
          <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Actions">
            <Button onClick={() => tickRow(checking, t)}>
              <Check /> Done
            </Button>
            <Button variant="outline" onClick={() => setDid((x) => !x)}>
              Did…
            </Button>
            <Button variant="outline" onClick={() => skipRow(checking, t.workId)} title="Not now: to the end of the list">
              <CircleSlash /> Not now
            </Button>
            {!t.last && (
              <Button variant="ghost" onClick={() => tickRow(checking, t, true)}>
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
