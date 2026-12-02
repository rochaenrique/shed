"use client";

import { AlertTriangle, Check, ChevronLeft, ChevronRight, CircleSlash, Clock, Flag, Plus, RefreshCw, SquareDashedMousePointer, Star, Undo2, X, Trash2 } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { acceptEntry, changesSinceAccepted } from "@/core/accept";
import { categoryColor } from "@/core/categories";
import { addDays, formatShort, todayISO, weekdayIndex, WEEKDAY_SHORT } from "@/core/dates";
import { changeNote, toClock } from "@/core/events";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { checklistOn, nudgesFor } from "@/core/markers";
import { overdueWork } from "@/core/review";
import { dayOverview, getAhead, missedFromAccepted, missedSinceReplan, type GetAhead, type AgendaRow, type TaskProgress } from "@/core/today";
import { generatedWork } from "@/core/generate";
import { pinOccurrence } from "@/core/repeat";
import { projectOf } from "@/core/projects";
import { hasChildren, removeWork } from "@/core/work";
import { cn } from "@/lib/utils";
import { DateField, DurationField } from "./fields";
import { PickDayCard } from "./pick-day-card";
import { QuickCapture } from "./quick-capture";
import { genNameParts } from "./gen-source";
import type { GeneratedSource } from "@/core/gen-name";
import { TaskList } from "./task-list";
import { SlotBar, SlotChips, type SlotRange } from "./slot-bar";
import { matches, taskRows } from "@/core/task-rows";
import type { Mutator, RecordLog } from "./use-planner";

/** "America/Sao_Paulo" → "Sao Paulo (UTC-3)" */
function zoneName(tz: string): string {
  const city = tz.split("/").pop()!.replace(/_/g, " ");
  try {
    const off = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    return off ? `${city} (${off.replace("GMT", "UTC")})` : city;
  } catch {
    return city;
  }
}

/** minutes since midnight, updated every minute */
function useNow(): number {
  const read = () => {
    const t = new Date();
    return t.getHours() * 60 + t.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const h = setInterval(() => setNow(read()), 60_000);
    return () => clearInterval(h);
  }, []);
  return now;
}

/**
 * Today (TODO R4.2): what to do today, at a glance. What's on now and next,
 * how much is done and ahead, the timeline with a check-in on every block,
 * time left per task, what got finished, and a nudge to re-plan when the day
 * drifts from the plan. Phone first.
 */
export function TodayView({
  inputs,
  sched,
  log,
  update,
  record,
  resolve,
  onJump,
  onSource,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  resolve: () => void;
  /** show a work item in Plan (sidebar, details open) */
  onJump?: (workId: string) => void;
  /** the ↻ on a generated task: open the class or repeating task that made it */
  onSource?: (s: GeneratedSource) => void;
}) {
  const realToday = todayISO();
  const nowMin = useNow();
  const clamp = (d: string) => (d < inputs.horizon.start ? inputs.horizon.start : d > inputs.horizon.end ? inputs.horizon.end : d);
  const [date, setDate] = useState(() => clamp(realToday));
  const [logging, setLogging] = useState(false);
  const view = viewLog(log);
  const isToday = date === realToday;
  const o = dayOverview(inputs, sched, log, date, isToday ? nowMin : null, realToday);
  const changes = sched ? changesSinceAccepted(sched, view.accepted, date) : [];
  const progress = new Map(o.tasks.map((t) => [t.workId, t]));
  // each block's project (its top-level group), generated work included
  const allWork = [...inputs.work, ...generatedWork(inputs)];
  const projectName = (id: string) => {
    const p = projectOf(allWork, id);
    return p && p.id !== id && !p.id.startsWith("gen:") ? p.name : undefined;
  };

  const checkin = (workId: string, start: number, hours: number, outcome: "done" | "partial" | "skipped") =>
    record([entry({ kind: "checkin", workId, date, hours, block: toClock(start), outcome })]);
  const undoCheckin = (workId: string, start: number) =>
    record(removeEntries(log, (e) => e.kind === "checkin" && e.workId === workId && e.date === date && e.block === toClock(start)));
  // delete: a generated task is removed for this occurrence only; a normal task is deleted (both undoable)
  const removeTask = (workId: string, name: string) => {
    if (workId.includes("@")) {
      update((d) => {
        d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
        d.locks = d.locks.filter((l) => l.workId !== workId);
      });
      return;
    }
    if (!window.confirm(`Delete "${name}"${hasChildren(inputs.work, workId) ? " and everything inside it" : ""}? Undo brings it back.`)) return;
    update((d) => {
      const { work, removed } = removeWork(d.work, workId);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId));
    });
  };
  const finish = (workId: string) => record(view.done.has(workId) ? removeEntries(log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date })]);
  /** One occurrence of an event, this day only (TODO F): cancelled frees its time; moved / replaced keep the slot taken. Re-plans today. */
  const changeEvent = (eventId: string, action: "cancel" | "move" | "replace" | "free" | "busy", title: string, start: number, end: number) => {
    // work during it: from now on it doesn't take your time (keeps any other change to it); "busy" takes that back
    if (action === "free" || action === "busy") {
      const at = toClock(Math.max(start, Math.floor(nowMin / 5) * 5));
      update((d) => {
        const prev = d.eventChanges.find((c) => c.eventId === eventId && c.date === date);
        if (action === "free") {
          if (prev) prev.free = at;
          else d.eventChanges.push({ id: Math.random().toString(36).slice(2, 9), eventId, date, free: at });
        } else if (prev) {
          delete prev.free;
          if (Object.keys(prev).every((k) => k === "id" || k === "eventId" || k === "date")) d.eventChanges = d.eventChanges.filter((c) => c !== prev);
        }
        if (date === realToday) d.replanFrom = realToday;
      });
      if (date === realToday) resolve();
      return;
    }
    let patch: { cancel?: boolean; start?: string; end?: string; title?: string; category?: string } | null = null;
    if (action === "cancel") patch = { cancel: true };
    else if (action === "move") {
      const t = window.prompt(`Time for "${title}" on ${formatShort(date)} (HH:MM-HH:MM):`, `${toClock(start)}-${toClock(end)}`);
      const m = t?.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (!m) return;
      patch = { start: m[1].padStart(5, "0"), end: m[2].padStart(5, "0") };
    } else {
      const t = window.prompt(`Replace "${title}" on ${formatShort(date)} with (e.g. "exam: Midterm"):`);
      if (!t?.trim()) return;
      const m = t.match(/^([^:]{1,30}):\s*(.+)$/);
      patch = m ? { category: m[1].trim(), title: m[2].trim() } : { title: t.trim() };
    }
    update((d) => {
      d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === eventId && c.date === date));
      d.eventChanges.push({ id: Math.random().toString(36).slice(2, 9), eventId, date, ...patch });
      if (date === realToday) d.replanFrom = realToday;
    });
    if (date === realToday) resolve();
  };

  const replanNow = () => {
    if (inputs.replanFrom !== realToday) update((p) => void (p.replanFrom = realToday));
    resolve();
  };

  const sessions = o.rows.filter((r): r is Extract<AgendaRow, { kind: "session" }> => r.kind === "session");
  const current = isToday ? o.rows.find((r) => r.now && r.kind !== "logged") : undefined;
  const next = isToday ? o.rows.find((r) => r.kind !== "logged" && !r.past && !r.now && !(r.kind === "session" && r.status)) : undefined;
  const rowName = (r: AgendaRow) => (r.kind === "event" ? r.event.title : r.kind === "session" ? sched!.buckets[r.bucketIndex].name : r.name);
  const nowIndex = isToday ? o.rows.findIndex((r) => r.start > nowMin) : -1;
  // today's timeline stays short: up to 3 blocks before now (the current one included) started in the last 5 hours,
  // the rest behind "Show earlier"; everything after now shows
  const [showAll, setShowAll] = useState({ before: false, after: true });
  const split = nowIndex === -1 ? o.rows.length : nowIndex;
  const keep = new Set<number>();
  if (isToday) {
    const before = o.rows.map((r, i) => ({ r, i })).slice(0, split).filter(({ r }) => r.now || r.start >= nowMin - 5 * 60);
    for (const { i } of before.slice(-3)) keep.add(i);
  }
  const visible = (i: number) => !isToday || keep.has(i) || (i < split ? showAll.before : showAll.after);
  const hiddenBefore = isToday && !showAll.before ? o.rows.slice(0, split).filter((_, i) => !keep.has(i)).length : 0;
  const hiddenAfter = isToday && !showAll.after ? o.rows.slice(split).filter((_, k) => !keep.has(split + k)).length : 0;

  // a slot: a range of the day you want to change (click blocks to choose it, or start from now)
  const [slot, setSlot] = useState<SlotRange | null>(null);
  const [choosing, setChoosing] = useState(false);
  const inSlot = (r: AgendaRow) => !!slot && slot.date === date && r.start < slot.end && r.end > slot.start;
  const pickRow = (r: AgendaRow) =>
    setSlot((s) => (s && s.date === date ? { ...s, start: Math.min(s.start, r.start), end: Math.max(s.end, r.end) } : { date, start: r.start, end: r.end }));
  const fromNow = () => {
    const a = Math.ceil(nowMin / 15) * 15;
    const next = o.rows.find((r) => r.kind === "event" && r.start > a);
    setSlot({ date, start: a, end: Math.min(24 * 60, next ? next.start : a + 120) });
    setChoosing(false);
  };
  // a slot change today re-plans from now, like any change to today
  const slotAlso = (d: PlanInput, day: string) => {
    if (day === realToday) d.replanFrom = realToday;
  };
  const slotApplied = (day: string) => {
    if (day === realToday) resolve();
  };

  const [focus, setFocusState] = useState(() => typeof window !== "undefined" && localStorage.getItem(FOCUS_KEY) === "1");
  const setFocus = (v: boolean) => {
    setFocusState(v);
    localStorage.setItem(FOCUS_KEY, v ? "1" : "0");
  };
  // a generated task's name: the base, and the ↻ chip that opens what made it
  const genParts = (workId: string, name: string) => {
    const g = genNameParts(inputs, workId, name, onSource);
    return g.chip ? g : null;
  };
  // the task whose details are open (a block clicked in the agenda)
  const [openTask, setOpenTask] = useState<{ workId: string; row?: AgendaRow } | null>(null);

  const rowColor = (r: AgendaRow) => (r.kind === "session" ? sched!.buckets[r.bucketIndex].color : r.kind === "logged" ? r.color : categoryColor(r.event.category));
  const partly = (r: Extract<AgendaRow, { kind: "session" }>) => {
    const m = window.prompt(`Minutes spent on ${rowName(r)}?`, String(Math.round((r.end - r.start) / 2)));
    const v = m === null ? NaN : Number(m);
    if (Number.isFinite(v) && v >= 0) checkin(r.workId, r.start, Math.round((v / 60) * 4) / 4, v > 0 ? "partial" : "skipped");
  };
  // focus: the block on now if it isn't checked in, else the next one not checked in
  // (then the earliest block still open from earlier today)
  const focusRow = isToday ? (sessions.find((s) => !s.status && s.now) ?? sessions.find((s) => !s.status && s.end > nowMin) ?? sessions.find((s) => !s.status)) : undefined;

  const renderRow = (r: AgendaRow, i: number, showNow: boolean) => (
        <AgendaItem
          key={`${r.kind}-${r.start}-${i}`}
          row={r}
          showNow={showNow}
          now={nowMin}
          name={rowName(r)}
          onEvent={r.kind === "event" && r.event.eventId ? (action) => changeEvent(r.event.eventId, action, r.event.title, r.start, r.end) : undefined}
          events={inputs.events}
          color={rowColor(r)}
          task={r.kind === "event" ? undefined : progress.get(r.workId)}
          project={r.kind === "event" ? undefined : projectName(r.workId)}
          taskDone={r.kind !== "event" && view.done.has(r.workId)}
          onOpen={r.kind === "event" ? undefined : () => setOpenTask({ workId: r.workId, row: r })}
          gen={r.kind === "event" ? null : genParts(r.workId, rowName(r))}
          onDone={() => r.kind === "session" && checkin(r.workId, r.start, (r.end - r.start) / 60, "done")}
          onPartial={() => r.kind === "session" && partly(r)}
          onSkip={() => r.kind === "session" && checkin(r.workId, r.start, 0, "skipped")}
          onUndo={() => r.kind !== "event" && undoCheckin(r.workId, r.start)}
          onMove={() => {
            if (r.kind !== "session") return;
            const t = window.prompt(`Move ${rowName(r)} to (HH:MM, this day):`, toClock(r.start));
            if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return;
            const start = t.padStart(5, "0");
            update((p) => {
              p.locks = p.locks.filter((l) => !(l.workId === r.workId && l.date === date && l.start === toClock(r.start)));
              p.locks.push({ workId: r.workId, date, hours: (r.end - r.start) / 60, start });
            });
          }}
          onFinish={() => r.kind !== "event" && finish(r.workId)}
          onDelete={r.kind === "session" ? () => removeTask(r.workId, rowName(r)) : undefined}
        />
  );

  const header = (
    <div className="flex flex-wrap items-center gap-1">
      <Button size="icon-sm" variant="ghost" aria-label="Previous day" disabled={date <= inputs.horizon.start} onClick={() => setDate((d) => addDays(d, -1))}>
        <ChevronLeft />
      </Button>
      <h2 className="text-base font-semibold">
        {isToday ? "Today" : WEEKDAY_SHORT[(new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7]} <span className="font-normal text-muted-foreground">{formatShort(date)}</span>
      </h2>
      <Button size="icon-sm" variant="ghost" aria-label="Next day" disabled={date >= inputs.horizon.end} onClick={() => setDate((d) => addDays(d, 1))}>
        <ChevronRight />
      </Button>
      {!isToday && realToday >= inputs.horizon.start && realToday <= inputs.horizon.end && (
        <Button size="xs" variant="ghost" onClick={() => setDate(realToday)}>
          Back to today
        </Button>
      )}
      {sched?.days.find((d) => d.date === date)?.tz && (
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] text-sky-200" title="This day's times are in this time zone">
          times in {zoneName(sched!.days.find((d) => d.date === date)!.tz!)}
        </span>
      )}
      <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground" title="Show only the task to do now">
        Focus
        <Switch checked={focus} onCheckedChange={setFocus} aria-label="Focus" />
      </label>
    </div>
  );

  const popover = openTask && (
    <TaskPopover
      workId={openTask.workId}
      row={openTask.row}
      inputs={inputs}
      sched={sched}
      task={progress.get(openTask.workId)}
      project={projectName(openTask.workId)}
      logged={o.tasks.find((t) => t.workId === openTask.workId)?.logged}
      taskDone={view.done.has(openTask.workId)}
      onFinish={() => finish(openTask.workId)}
      onJump={onJump && inputs.work.some((w) => w.id === openTask.workId) ? () => onJump(openTask.workId) : undefined}
      onClose={() => setOpenTask(null)}
      date={date}
      onDelete={() => {
        removeTask(openTask.workId, inputs.work.find((w) => w.id === openTask.workId)?.name ?? sched?.buckets.find((b) => b.id === openTask.workId)?.name ?? "this task");
        setOpenTask(null);
      }}
      gen={genParts(openTask.workId, inputs.work.find((w) => w.id === openTask.workId)?.name ?? sched?.buckets.find((b) => b.id === openTask.workId)?.name ?? "")}
      onFix={(at) =>
        update((d) => {
          if (at) pinOccurrence(d, openTask.workId, at.date, at.start, at.hours);
          else d.locks = d.locks.filter((l) => !(l.workId === openTask.workId && l.start));
        })
      }
    />
  );

  if (focus)
    return (
      <div className="mx-auto flex w-full flex-col gap-4 p-3 sm:p-4 lg:w-3/5" data-testid="today-view">
        {header}
        <FocusCard
          row={focusRow}
          isToday={isToday}
          now={nowMin}
          name={focusRow ? rowName(focusRow) : ""}
          color={focusRow ? rowColor(focusRow) : ""}
          project={focusRow ? projectName(focusRow.workId) : undefined}
          task={focusRow ? progress.get(focusRow.workId) : undefined}
          today={realToday}
          onDone={() => focusRow && checkin(focusRow.workId, focusRow.start, (focusRow.end - focusRow.start) / 60, "done")}
          onPartial={() => focusRow && partly(focusRow)}
          onSkip={() => focusRow && checkin(focusRow.workId, focusRow.start, 0, "skipped")}
          onFinish={() => focusRow && finish(focusRow.workId)}
          onDetails={() => focusRow && setOpenTask({ workId: focusRow.workId, row: focusRow })}
        />
        {popover}
      </div>
    );

  return (
    <div className="mx-auto flex w-full flex-col gap-4 p-3 sm:p-4 lg:w-3/5" data-testid="today-view">
      {header}

      {/* a slot: choose a range of the day and change what's in it */}
      <div className="-mb-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Button size="xs" variant={choosing ? "secondary" : "ghost"} onClick={() => setChoosing((c) => !c)} title="Click blocks to choose a time range, then change what's in it">
          <SquareDashedMousePointer /> {choosing ? "Click blocks…" : "Slot"}
        </Button>
        {isToday && (
          <Button size="xs" variant="ghost" onClick={fromNow} title="From now until the next event (or two hours)">
            From now
          </Button>
        )}
        <SlotChips inputs={inputs} sched={sched} date={date} update={update} onEdit={(r) => setSlot(r)} also={slotAlso} onApplied={slotApplied} />
      </div>
      {slot && slot.date === date && (
        <SlotBar
          inputs={inputs}
          sched={sched}
          log={log}
          update={update}
          range={slot}
          onRange={setSlot}
          onClose={() => {
            setSlot(null);
            setChoosing(false);
          }}
          also={slotAlso}
          onApplied={(day) => {
            slotApplied(day);
            setSlot(null);
            setChoosing(false);
          }}
        />
      )}

      {/* 1. the timeline: every block, then the day at a glance */}
      <ol className="flex flex-col gap-1" aria-label="Agenda">
        {hiddenBefore > 0 && (
          <li>
            <button type="button" onClick={() => setShowAll((v) => ({ ...v, before: true }))} className="w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground">
              Show {hiddenBefore} earlier
            </button>
          </li>
        )}
        {o.rows.map((r, i) =>
          !visible(i) ? null : choosing ? (
            <div
              key={`pick-${r.kind}-${r.start}-${i}`}
              role="button"
              tabIndex={0}
              aria-label={`Add ${toClock(r.start)}–${toClock(r.end)} to the slot`}
              className={cn("cursor-pointer rounded-md", inSlot(r) && "ring-2 ring-sky-400/70")}
              onClickCapture={(e) => {
                e.preventDefault();
                e.stopPropagation();
                pickRow(r);
              }}
              onKeyDown={(e) => e.key === "Enter" && pickRow(r)}
            >
              <div className="pointer-events-none">{renderRow(r, i, i === nowIndex)}</div>
            </div>
          ) : (
            renderRow(r, i, i === nowIndex)
          ),
        )}
        {isToday && nowIndex === -1 && o.rows.length > 0 && <NowLine now={nowMin} />}
        {hiddenAfter > 0 && (
          <li>
            <button type="button" onClick={() => setShowAll((v) => ({ ...v, after: true }))} className="w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground">
              Show {hiddenAfter} later
            </button>
          </li>
        )}
        {showAll.before && isToday && hiddenBefore === 0 && o.rows.slice(0, split).some((_, i) => !keep.has(i)) && (
          <li>
            <button type="button" onClick={() => setShowAll((v) => ({ ...v, before: false }))} className="w-full rounded-md py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
              Show less
            </button>
          </li>
        )}
        {o.rows.length === 0 && <li className="text-sm text-muted-foreground">Nothing planned{sched ? "" : " yet"}.</li>}
      </ol>

      <section className="flex flex-col gap-2 rounded-lg border border-border/60 p-3" aria-label="Day summary">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span>
            <span className="font-semibold tabular-nums">{fmtH(o.done)}</span> <span className="text-muted-foreground">done</span>
            <span className="text-muted-foreground"> · </span>
            <span className="font-semibold tabular-nums">{fmtH(o.ahead)}</span> <span className="text-muted-foreground">ahead</span>
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {fmtH(o.planned)} planned
            {inputs.capacity.workCap?.[weekdayIndex(date)] != null && ` · at most ${fmtH(inputs.capacity.workCap[weekdayIndex(date)]!)} of work`}
          </span>
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="bg-emerald-400/80" style={{ width: `${Math.min(100, (o.done / Math.max(o.planned, o.done, 0.25)) * 100)}%` }} />
        </div>
        {isToday && (current || next) && (
          <div className="flex flex-col gap-0.5 text-sm">
            {current && (
              <span>
                <span className="text-xs font-medium text-emerald-300 uppercase">Now</span> {rowName(current)} <span className="text-xs text-muted-foreground">until {toClock(current.end)}</span>
              </span>
            )}
            {next && (
              <span>
                <span className="text-xs font-medium text-muted-foreground uppercase">Next</span> {rowName(next)} <span className="text-xs text-muted-foreground">at {toClock(next.start)}</span>
              </span>
            )}
          </div>
        )}
        <DayStrip rows={o.rows} sched={sched} now={isToday ? nowMin : null} />
      </section>


      {(o.finishedToday.length > 0 || sessions.some((s) => s.status === "done" || s.status === "partial") || o.rows.some((r) => r.kind === "logged")) && (
        <section className="flex flex-col gap-1 text-sm" aria-label="Completed">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Completed</h3>
          {o.finishedToday.map((t) => (
            <span key={t.workId} className="flex items-center gap-2">
              <Flag className="size-3.5 text-emerald-300" /> {t.name} <span className="text-xs text-muted-foreground">finished · {fmtH(t.logged)} in all</span>
            </span>
          ))}
          {o.rows
            .filter((r) => (r.kind === "session" && (r.status === "done" || r.status === "partial")) || r.kind === "logged")
            .map((r, i) => (
              <span key={i} className="flex items-center gap-2 text-muted-foreground">
                <Check className="size-3.5 text-emerald-300" /> {rowName(r)}{" "}
                <span className="text-xs tabular-nums">{fmtH(r.kind === "logged" ? r.hours : r.kind === "session" ? (r.logged ?? 0) : 0)}</span>
              </span>
            ))}
        </section>
      )}

      {/* 2. what today is for */}
      <BigThree date={date} inputs={inputs} update={update} doneIds={view.done} sched={sched} log={log} />

      <Checklist date={date} inputs={inputs} log={log} record={record} />

      {/* 3. time spent on something the plan didn't have */}
      {logging ? (
        <LogTime sched={sched} inputs={inputs} now={isToday ? nowMin : 12 * 60} onCancel={() => setLogging(false)} onLog={(workId, start, hours) => (checkin(workId, start, hours, "done"), setLogging(false))} />
      ) : (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setLogging(true)}>
          <Plus /> Log time on something else
        </Button>
      )}

      {/* 4. add a task */}
      <QuickCapture inputs={inputs} sched={sched} log={log} update={update} today={realToday} nowMinute={nowMin} />

      {/* 5. what needs a decision: the day drifting, missed and overdue work, used-up estimates; re-plan */}
      {o.behind && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100" role="status">
          <AlertTriangle className="size-4 shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-auto">
            The day is {fmtH(o.behind.hours)} off the plan:{" "}
            {[
              o.behind.unchecked > 0 && `${fmtH(o.behind.unchecked)} not checked in`,
              o.behind.skipped > 0 && `${fmtH(o.behind.skipped)} skipped`,
              o.behind.unplanned > 0 && `${fmtH(o.behind.unplanned)} done outside the plan`,
            ]
              .filter(Boolean)
              .join(", ")}
            . Tick what you did, then re-plan.
          </span>
          <Button size="xs" variant="outline" onClick={replanNow}>
            <RefreshCw /> Re-plan from now
          </Button>
        </div>
      )}
      {isToday && <PickDayCard inputs={inputs} update={update} today={realToday} />}
      {isToday && (
        <GetAheadCard
          data={getAhead(inputs, sched, log, o.rows, realToday, nowMin)}
          onDo={(workId, start, hours) => update((d) => void d.locks.push({ workId, date: realToday, hours, start: toClock(start) }))}
        />
      )}
      {isToday && <CatchUp inputs={inputs} sched={sched} log={log} today={realToday} update={update} record={record} onDone={finish} onReplan={replanNow} projectName={projectName} />}
      {o.overrun.map((t) => (
        <Overrun key={t.workId} task={t} inputs={inputs} update={update} onDone={() => finish(t.workId)} />
      ))}
      {isToday && !o.behind && (
        <Button size="sm" variant="outline" className="self-start" onClick={replanNow} title="Keep what's checked in, plan the rest of today from now on, and leave accepted blocks where they are">
          <RefreshCw /> Re-plan from now
        </Button>
      )}

      {/* 6. accept the plan */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        {sched && (changes.length > 0 || !view.accepted) && (
          <Button size="sm" onClick={() => record([acceptEntry(sched, date)])} title="Keep this plan: later re-plans move as little of it as they can">
            <Check /> {view.accepted ? "Accept changes" : "Accept this plan"}
          </Button>
        )}
        {view.accepted && changes.length === 0 && <span className="text-xs text-muted-foreground">Plan accepted; nothing has moved since.</span>}
      </div>
      {changes.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground" aria-label="Changes since accepted">
          <li className="font-medium">Changed since you accepted the plan:</li>
          {changes.slice(0, 8).map((c) => (
            <li key={c.workId}>
              {inputs.work.find((w) => w.id === c.workId)?.name ?? c.name}:{" "}
              {[...c.less.map((x) => `−${fmtH(x.hours)} ${formatShort(x.date)}`), ...c.more.map((x) => `+${fmtH(x.hours)} ${formatShort(x.date)}`)].join(", ")}
            </li>
          ))}
          {changes.length > 8 && <li>and {changes.length - 8} more</li>}
        </ul>
      )}

      {popover}
    </div>
  );
}


const FOCUS_KEY = "shed.focus";

/**
 * Focus: only the task to do now (the block on now, or the next one not
 * checked in), how long is left in it, and how much the task still needs
 * before its deadline.
 */
function FocusCard(p: {
  row: Extract<AgendaRow, { kind: "session" }> | undefined;
  isToday: boolean;
  now: number;
  name: string;
  color: string;
  project?: string;
  task?: TaskProgress;
  today: string;
  onDone: () => void;
  onPartial: () => void;
  onSkip: () => void;
  onFinish: () => void;
  onDetails: () => void;
}) {
  if (!p.isToday) return <p className="py-10 text-center text-sm text-muted-foreground">Focus shows the task to do now; go back to today.</p>;
  if (!p.row) return <p className="py-10 text-center text-sm text-muted-foreground">Nothing left to do today: everything planned is checked in.</p>;
  const r = p.row;
  const onNow = r.now;
  const late = r.past;
  const t = p.task;
  const beforeDeadline = t?.deadline ? p.today <= t.deadline : true;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-5 sm:p-8" aria-label="Focus">
      <span className={cn("text-xs font-medium tracking-wide uppercase", onNow ? "text-emerald-300" : late ? "text-amber-300" : "text-muted-foreground")}>
        {onNow ? "Now" : late ? `Still open: was planned ${toClock(r.start)}–${toClock(r.end)}` : `Next, at ${toClock(r.start)}`}
      </span>
      <button type="button" onClick={p.onDetails} className="flex items-start gap-3 text-left" title="Details">
        <span className="mt-2 inline-block size-3.5 shrink-0 rounded-full" style={{ background: p.color }} />
        <span className="text-2xl leading-tight font-semibold break-words sm:text-3xl">
          {p.project && <span className="mr-2 rounded bg-muted px-1.5 py-0.5 align-middle text-xs font-medium text-muted-foreground">{p.project}</span>}
          {p.name}
        </span>
      </button>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground tabular-nums">
        <span>
          {toClock(r.start)}–{toClock(r.end)} ·{" "}
          {onNow ? `${fmtH((r.end - p.now) / 60)} left in this block` : late ? `${fmtH((r.end - r.start) / 60)} block; tick it, or skip it and re-plan` : `${fmtH((r.end - r.start) / 60)} block, starts in ${fmtH((r.start - p.now) / 60)}`}
        </span>
        {t && t.estimate !== null && beforeDeadline && (
          <span>
            {t.left! > 0 ? `${fmtH(t.left!)} left to complete` : "estimate used up"}
            {t.deadline ? ` · due ${formatShort(t.deadline)}` : ""}
          </span>
        )}
        {t && t.deadline && !beforeDeadline && <span className="text-amber-300">past its deadline ({formatShort(t.deadline)})</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={p.onDone}>
          <Check /> Done
        </Button>
        <Button variant="outline" onClick={p.onPartial}>
          ½ Partly
        </Button>
        <Button variant="outline" onClick={p.onSkip}>
          <CircleSlash /> Skip
        </Button>
        <Button variant="ghost" onClick={p.onFinish} title="The whole task is finished">
          <Flag /> Finish task
        </Button>
      </div>
    </section>
  );
}

/**
 * A task's details, to the side of the agenda (a sheet at the bottom on a
 * phone): everything about it, and a way to its place in the plan.
 */
function TaskPopover(p: {
  workId: string;
  row?: AgendaRow;
  inputs: PlanInput;
  sched: Schedule | null;
  task?: TaskProgress;
  project?: string;
  logged?: number;
  taskDone: boolean;
  onFinish: () => void;
  onJump?: () => void;
  onClose: () => void;
  /** fix this task (or this occurrence) at a day and time; null unfixes it */
  onFix?: (at: { date: string; start: string; hours: number } | null) => void;
  date: string;
  gen?: { base: string; chip: React.ReactNode } | null;
  onDelete?: () => void;
}) {
  const fixed = p.inputs.locks.find((l) => l.workId === p.workId && l.start);
  const [fixDate, setFixDate] = useState(fixed?.date ?? p.date);
  const [fixStart, setFixStart] = useState(fixed?.start ?? (p.row ? toClock(p.row.start) : "17:00"));
  const [fixHours, setFixHours] = useState(fixed?.hours ?? (p.row ? (p.row.end - p.row.start) / 60 : 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);
  const w = p.inputs.work.find((x) => x.id === p.workId);
  const b = p.sched?.buckets.find((x) => x.id === p.workId);
  const name = w?.name ?? b?.name ?? p.workId;
  const color = w?.color ?? b?.color ?? "#888888";
  const t = p.task;
  const ev = p.workId.includes("@") ? p.inputs.events.find((e) => e.id === p.workId.split("@")[0]) : undefined;
  const rows: [string, React.ReactNode][] = [];
  if (p.row && p.row.kind !== "event") rows.push(["This block", `${toClock(p.row.start)}–${toClock(p.row.end)}${p.row.kind === "logged" ? " (logged)" : p.row.status ? ` (${p.row.status})` : ""}`]);
  if (t?.estimate !== null && t?.estimate !== undefined) rows.push(["Progress", `${fmtH(t.logged)} of ${fmtH(t.estimate)} · ${t.left! > 0 ? `${fmtH(t.left!)} left` : "estimate used up"}`]);
  else if (p.logged) rows.push(["Logged", fmtH(p.logged)]);
  if (b && b.mode === "fixed") rows.push(["Planned in all", `${fmtH(b.allocated)}${b.shortfall >= 0.25 ? ` (${fmtH(b.shortfall)} short)` : ""}`]);
  if (b?.deadline) rows.push(["Deadline", `${formatShort(b.deadline)}${b.to < b.deadline ? ` (planned to finish ${formatShort(b.to)})` : ""}`]);
  if (b?.from) rows.push(["Window", `${formatShort(b.from)} – ${formatShort(b.to)}`]);
  if (w?.status && w.status !== "next") rows.push(["Status", w.status]);
  if (p.taskDone) rows.push(["Status", "done"]);
  if (w?.priority !== undefined) rows.push(["Priority", `×${w.priority}`]);
  if (w?.essential) rows.push(["Essential", "yes"]);
  if (w?.when) rows.push(["When", w.when]);
  if (w?.sitting) rows.push(["Sitting", w.sitting.min === w.sitting.max ? fmtH(w.sitting.min) : `${fmtH(w.sitting.min)}–${fmtH(w.sitting.max)}`]);
  if (ev) rows.push(["From event", ev.title]);
  return (
    <>
      <button type="button" aria-label="Close details" className="fixed inset-0 z-30 cursor-default bg-black/20 sm:bg-transparent" onClick={p.onClose} />
      <aside
        role="dialog"
        aria-label={`${name} details`}
        className="fixed inset-x-2 bottom-2 z-40 flex max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-4 text-sm shadow-xl sm:inset-x-auto sm:top-24 sm:right-4 sm:bottom-auto sm:w-96 sm:max-h-[80vh]"
      >
        <div className="flex items-start gap-2">
          <span className="mt-1.5 inline-block size-3 shrink-0 rounded-full" style={{ background: color }} />
          <h3 className="flex-1 text-base leading-snug font-semibold break-words">
            {p.project && <span className="mr-1.5 rounded bg-muted px-1 py-px align-middle text-[10px] font-medium text-muted-foreground">{p.project}</span>}
            {p.gen ? (
              <>
                {p.gen.base} {p.gen.chip}
              </>
            ) : (
              name
            )}
          </h3>
          <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={p.onClose}>
            <X />
          </Button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          {rows.map(([k, v], i) => (
            <Fragment key={i}>
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </Fragment>
          ))}
        </dl>
        {w?.notes && <p className="text-xs whitespace-pre-wrap">{w.notes}</p>}
        {w?.link && (
          <a href={w.link} target="_blank" rel="noreferrer" className="text-xs break-all text-sky-300 underline-offset-2 hover:underline">
            {w.link}
          </a>
        )}
        {p.onFix && !p.taskDone && (
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2 text-xs" aria-label="Fix the time">
            <span className="text-muted-foreground">
              {fixed ? `Fixed at ${formatShort(fixed.date)} ${fixed.start} for ${fmtH(fixed.hours)}.` : "Fix a time for it (you agreed it with someone, or just want it then)."}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <DateField className="w-36" value={fixDate} onChange={setFixDate} aria-label="Day" />
              <input type="time" step={900} value={fixStart} onChange={(e) => e.target.value && setFixStart(e.target.value)} className="h-7 rounded-md border border-border bg-transparent px-1 text-xs" aria-label="Time" />
              <DurationField value={fixHours} onChange={setFixHours} min={0.25} max={12} className="w-20" aria-label="How long" />
              <Button size="xs" variant="outline" onClick={() => p.onFix!({ date: fixDate, start: fixStart, hours: fixHours })}>
                {fixed ? "Change" : "Fix time"}
              </Button>
              {fixed && (
                <Button size="xs" variant="ghost" onClick={() => p.onFix!(null)}>
                  Unfix
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {p.onJump ? (
            <Button size="sm" onClick={p.onJump}>
              Jump to location in plan
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">{ev ? "Generated from an event: edit it in Plan → Schedule → Events." : ""}</span>
          )}
          <Button size="sm" variant="ghost" onClick={p.onFinish}>
            <Flag /> {p.taskDone ? "Reopen" : "Finish task"}
          </Button>
          {p.onDelete && (
            <Button size="sm" variant="ghost" className="hover:text-red-300" onClick={p.onDelete}>
              <Trash2 /> {p.workId.includes("@") ? "Remove this one" : "Delete"}
            </Button>
          )}
        </div>
      </aside>
    </>
  );
}

/** The day as one bar: events, blocks (faded once checked in), and a line at now. */
function DayStrip({ rows, sched, now }: { rows: AgendaRow[]; sched: Schedule | null; now: number | null }) {
  if (rows.length === 0) return null;
  const from = Math.floor(Math.min(...rows.map((r) => r.start), now ?? 24 * 60) / 60) * 60;
  const to = Math.ceil(Math.max(...rows.map((r) => r.end), now ?? 0) / 60) * 60;
  const span = Math.max(60, to - from);
  const pos = (m: number) => `${((m - from) / span) * 100}%`;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="relative h-5 overflow-hidden rounded bg-muted/30" aria-hidden>
        {rows.map((r, i) => {
          const color = r.kind === "event" ? categoryColor(r.event.category) : r.kind === "session" ? sched!.buckets[r.bucketIndex].color : r.color;
          const checked = r.kind === "logged" || (r.kind === "session" && !!r.status);
          return (
            <div
              key={i}
              className={cn("absolute inset-y-0.5 rounded-sm", r.kind === "event" && "opacity-50", checked && "opacity-40")}
              style={{ left: pos(r.start), width: `${((r.end - r.start) / span) * 100}%`, background: color }}
            />
          );
        })}
        {now !== null && now >= from && now <= to && <div className="absolute inset-y-0 w-0.5 bg-red-400" style={{ left: pos(now) }} />}
      </div>
      <div className="flex justify-between text-[10px] text-muted-foreground tabular-nums">
        <span>{toClock(from)}</span>
        <span>{toClock(to)}</span>
      </div>
    </div>
  );
}

function NowLine({ now }: { now: number }) {
  return (
    <li className="flex items-center gap-2 text-[10px] font-medium text-red-300" aria-label="Now">
      <span className="tabular-nums">{toClock(now)}</span>
      <span className="h-px flex-1 bg-red-400/60" />
      now
    </li>
  );
}

/** check-in buttons: finger-sized on a phone (36px), compact on a desktop */
const TOUCH = "size-9 sm:size-6";

function taskLine(t: TaskProgress | undefined): string {
  if (!t) return "";
  if (t.doneOn) return `finished · ${fmtH(t.logged)} in all`;
  if (t.estimate === null) return t.logged > 0 ? `${fmtH(t.logged)} so far` : "";
  return `${fmtH(t.logged)} of ${fmtH(t.estimate)} · ${t.left! > 0 ? `${fmtH(t.left!)} left` : "estimate used up"}${t.deadline ? ` · due ${formatShort(t.deadline)}` : ""}`;
}

function AgendaItem(p: {
  row: AgendaRow;
  showNow: boolean;
  now: number;
  name: string;
  color: string;
  task?: TaskProgress;
  project?: string;
  taskDone: boolean;
  /** open the task's details */
  onOpen?: () => void;
  /** an event occurrence: cancelled, moved or replaced, this day only */
  onEvent?: (action: "cancel" | "move" | "replace" | "free" | "busy") => void;
  /** the plan's events, to say what a changed occurrence usually is */
  events: PlanInput["events"];
  onDone: () => void;
  onPartial: () => void;
  onSkip: () => void;
  onUndo: () => void;
  onMove: () => void;
  onFinish: () => void;
  /** remove this task (a generated one: just this occurrence) */
  onDelete?: () => void;
  gen?: { base: string; chip: React.ReactNode } | null;
}) {
  const r = p.row;
  const time = (
    <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">
      {toClock(r.start)}–{toClock(r.end)}
    </span>
  );
  const nowLine = p.showNow ? <NowLine now={p.now} /> : null;
  if (r.kind === "event")
    return (
      <>
        {nowLine}
        <li className={cn("flex items-center gap-2 rounded-md bg-muted/30 px-2 py-1.5 text-sm", r.past && "opacity-60", r.now && "ring-1 ring-emerald-400/60")}>
          {time}
          <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
          <span className="min-w-24 flex-1 break-words">{p.name}</span>
          {r.event.shift ? (
            <span className="text-xs text-sky-300" title="A flexible event, moved to fit around fixed ones">
              usually {toClock(r.event.start - r.event.shift)}
            </span>
          ) : null}
          {r.event.away ? (
            <span className="text-xs text-sky-300" title={`Not at ${r.event.away}: there's no time to go and come back, so it's where you are`}>
              not at {r.event.away}
            </span>
          ) : null}
          {r.event.stuck ? (
            <span className="text-xs text-amber-300" title="No free time within how far it may move: it stays at its time. Let it move further, or Fix time for today.">
              overlaps {r.event.stuck}
            </span>
          ) : null}
          {(() => {
            const c = changeNote(p.events, r.event);
            return c ? (
              <span className={cn("rounded px-1 text-[11px]", c.tag === "replaced" ? "bg-amber-500/15 text-amber-300" : "bg-sky-500/15 text-sky-300")} title={c.detail}>
                {c.tag}
              </span>
            ) : null;
          })()}
          {r.event.freeFrom !== undefined ? (
            <span className="text-xs text-emerald-300" title="It still happens, but from then on the time is yours: tasks get planned during it">
              working from {toClock(r.event.freeFrom)}
            </span>
          ) : null}
          {r.event.category && <span className="text-xs text-muted-foreground">{r.event.category}</span>}
          {/* one tap for this occurrence only: what it generated follows (cancelled → none), and the day re-plans */}
          {p.onEvent && (
            <span className="flex gap-0.5">
              {r.now && r.event.freeFrom === undefined && (
                <Button size="xs" variant="ghost" className="text-emerald-300" title="You can do other things during it (e.g. a class you only half need): from now on its time gets planned" onClick={() => p.onEvent!("free")}>
                  Work during it
                </Button>
              )}
              {r.event.freeFrom !== undefined && (
                <Button size="xs" variant="ghost" title="It takes your time again" onClick={() => p.onEvent!("busy")}>
                  Busy again
                </Button>
              )}
              <Button size="xs" variant="ghost" title="Cancelled (e.g. the professor isn't coming): the time is free and gets planned" onClick={() => p.onEvent!("cancel")}>
                Cancelled
              </Button>
              <Button size="xs" variant="ghost" title="Set its time this day (moved, or agreed with someone); a flexible event then stays there" onClick={() => p.onEvent!("move")}>
                Fix time
              </Button>
              <Button size="xs" variant="ghost" title="Something else in this slot (e.g. an exam)" onClick={() => p.onEvent!("replace")}>
                Replaced
              </Button>
            </span>
          )}
        </li>
      </>
    );
  const status = r.kind === "logged" ? "done" : r.status;
  const label = status === "done" ? (r.kind === "logged" ? "logged" : "done") : status === "partial" ? "partly" : status === "skipped" ? "skipped" : null;
  return (
    <>
      {nowLine}
      <li
        className={cn(
          "flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border px-2 py-1.5 text-sm",
          r.now && !status ? "border-emerald-400/60 bg-emerald-400/5" : "border-border/60",
          r.past && !status && "border-amber-500/40",
          status === "skipped" && "opacity-60",
          r.kind === "logged" && "border-dashed",
        )}
      >
        {time}
        <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
        <button
          type="button"
          onClick={p.onOpen}
          title="Details"
          className={cn("min-w-0 flex-1 text-left break-words hover:underline hover:underline-offset-2", status === "skipped" && "line-through", p.taskDone && "text-muted-foreground")}
        >
          {p.project && <span className="mr-1.5 rounded bg-muted px-1 py-px text-[10px] font-medium text-muted-foreground">{p.project}</span>}
          {p.gen ? p.gen.base : p.name}
        </button>
        {p.gen?.chip}
        {r.kind === "session" && r.pinned && <Clock className="size-3 text-muted-foreground" aria-label="pinned" />}
        {r.kind === "session" && r.outside && <span className="text-[10px] text-red-300">outside free time</span>}
        <span className="text-xs text-muted-foreground tabular-nums">
          {status === "partial" && r.kind === "session" && r.logged !== undefined ? `${fmtH(r.logged)} of ` : ""}
          {fmtH((r.end - r.start) / 60)}
        </span>
        {/* on a phone the buttons get their own line, so the name stays readable */}
        <span className="flex basis-full justify-end gap-0.5 sm:basis-auto">
          {label ? (
            <>
              <span className="px-1 text-xs text-emerald-300">{label}</span>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Undo check-in for ${p.name}`} onClick={p.onUndo}>
                <Undo2 />
              </Button>
            </>
          ) : (
            <>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Done: ${p.name}`} title="Done" onClick={p.onDone}>
                <Check />
              </Button>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Partly: ${p.name}`} title="Partly (minutes)" onClick={p.onPartial}>
                <span className="text-[11px] font-semibold">½</span>
              </Button>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Skipped: ${p.name}`} title="Skipped" onClick={p.onSkip}>
                <CircleSlash />
              </Button>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Move: ${p.name}`} title="Move to another time this day" onClick={p.onMove}>
                <Clock />
              </Button>
            </>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={p.taskDone ? `Reopen ${p.name}` : `Finish task: ${p.name}`}
            title={p.taskDone ? "Marked done; click to reopen" : "The whole task is finished"}
            onClick={p.onFinish}
            className={cn(TOUCH, p.taskDone && "text-emerald-300")}
          >
            <Flag />
          </Button>
          {p.onDelete && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Delete ${p.name}`}
              title={p.gen ? "Remove this one: it won't happen (or it's already done); its time frees up" : "Delete this task"}
              onClick={p.onDelete}
              className={cn(TOUCH, "hover:text-red-300")}
            >
              <Trash2 />
            </Button>
          )}
        </span>
        {p.task && taskLine(p.task) && <span className="basis-full pl-[6.5rem] text-[11px] text-muted-foreground tabular-nums max-sm:pl-0">{taskLine(p.task)}</span>}
      </li>
    </>
  );
}

/** Time spent on something the plan didn't have here (TODO: unplanned work). */
function LogTime({
  sched,
  inputs,
  now,
  onLog,
  onCancel,
}: {
  sched: Schedule | null;
  inputs: PlanInput;
  now: number;
  onLog: (workId: string, start: number, hours: number) => void;
  onCancel: () => void;
}) {
  // anything planned (including generated work) or any task that isn't a group
  const options = [
    ...(sched?.buckets.filter((b) => !b.doneOn).map((b) => ({ id: b.id, name: b.name })) ?? []),
    ...inputs.work.filter((w) => !hasChildren(inputs.work, w.id) && !sched?.buckets.some((b) => b.id === w.id)).map((w) => ({ id: w.id, name: `${w.name} (${w.status ?? "not planned"})` })),
  ];
  const [workId, setWorkId] = useState(options[0]?.id ?? "");
  const [minutes, setMinutes] = useState(30);
  const [start, setStart] = useState(() => toClock(Math.max(0, Math.floor((now - 30) / 15) * 15)));
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-border p-2 text-sm" aria-label="Log time">
      <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-muted-foreground">
        On
        <select value={workId} onChange={(e) => setWorkId(e.target.value)} className="h-8 rounded-md border border-border bg-transparent px-1 text-sm text-foreground" aria-label="Task">
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
        From
        <input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} className="h-8 rounded-md border border-border bg-transparent px-1 text-sm text-foreground" aria-label="Start" />
      </label>
      <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
        How long
        <DurationField unit="m" value={minutes} min={0} max={720} step={15} presets={[15, 30, 45, 60, 90, 120]} onChange={setMinutes} className="w-24" aria-label="How long" />
      </label>
      <Button size="sm" disabled={!workId || minutes <= 0 || !/^\d\d:\d\d$/.test(start)} onClick={() => onLog(workId, Number(start.slice(0, 2)) * 60 + Number(start.slice(3)), Math.round((minutes / 60) * 4) / 4)}>
        Log
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

/** A task that used up its estimate without being done: finish it, or say how much is left. */
function Overrun({ task, inputs, update, onDone }: { task: TaskProgress; inputs: PlanInput; update: (m: Mutator, key?: string) => void; onDone: () => void }) {
  const w = inputs.work.find((x) => x.id === task.workId);
  const canExtend = w?.demand.kind === "fixed";
  const extend = (h: number) =>
    update((d) => {
      const x = d.work.find((y) => y.id === task.workId);
      if (x?.demand.kind !== "fixed") return;
      x.demand.hours = Math.round((task.logged + h) * 4) / 4;
      if (x.demand.max !== undefined && x.demand.max < x.demand.hours) delete x.demand.max;
    });
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm" role="status">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{task.name}</span> has used its {fmtH(task.estimate ?? 0)}. Done, or how much is left?
      </span>
      <Button size="xs" onClick={onDone}>
        <Flag /> Done
      </Button>
      {canExtend &&
        [0.5, 1, 2].map((h) => (
          <Button key={h} size="xs" variant="outline" onClick={() => extend(h)} title={`Plan ${fmtH(h)} more`}>
            +{fmtH(h)}
          </Button>
        ))}
    </div>
  );
}

/**
 * The Big 3: the three things the day is for. Chips for the picked ones, and
 * a dialog to pick from every open task, grouped by project, with what it
 * still needs, when it's due and how much is planned for that day.
 */
function BigThree({
  date,
  inputs,
  update,
  doneIds,
  sched,
  log,
}: {
  date: string;
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  doneIds: Map<string, string>;
  sched: Schedule | null;
  log: LogEntry[];
}) {
  const [open, setOpen] = useState(false);
  const picked = inputs.work.filter((w) => w.today === date);
  const toggle = (id: string) => update((d) => {
    const w = d.work.find((x) => x.id === id)!;
    if (w.today === date) delete w.today;
    else w.today = date;
  });
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Big 3">
      <Star className="size-4 text-amber-300" />
      <span className="text-xs font-medium text-muted-foreground">Big 3</span>
      {picked.map((w) => (
        <span key={w.id} className={cn("flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs", doneIds.has(w.id) && "text-muted-foreground line-through")}>
          <span className="inline-block size-2 rounded-full" style={{ background: w.color }} />
          {w.name}
          <button type="button" aria-label={`Remove ${w.name} from Big 3`} onClick={() => toggle(w.id)}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Button size="xs" variant="outline" className="border-dashed" onClick={() => setOpen(true)}>
        <Plus /> {picked.length === 0 ? "Pick" : picked.length < 3 ? "Pick more" : "Change"}
      </Button>
      {picked.length === 0 && <span className="text-xs text-muted-foreground/70">the three things today is for</span>}
      <BigThreeDialog open={open} onOpenChange={setOpen} date={date} inputs={inputs} sched={sched} log={log} doneIds={doneIds} onToggle={toggle} />
    </div>
  );
}

function BigThreeDialog({
  open,
  onOpenChange,
  date,
  inputs,
  sched,
  log,
  doneIds,
  onToggle,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  date: string;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  doneIds: Map<string, string>;
  onToggle: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const pickedCount = inputs.work.filter((w) => w.today === date).length;
  // the shared task list: open tasks, with time left, due date and time planned that day
  const rows = taskRows(inputs, sched, log, date).filter((r) => !r.done && !doneIds.has(r.w.id) && r.status === "next" && matches(r, q));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Big 3 for {formatShort(date)}</DialogTitle>
          <DialogDescription>Pick up to three things this day is for. Each gets at least one session that day.</DialogDescription>
        </DialogHeader>
        <TaskList
          rows={rows}
          query={q}
          onQuery={setQ}
          today={date}
          autoFocus
          onPick={(r) => onToggle(r.w.id)}
          selected={(r) => r.w.today === date}
          disabled={(r) => r.w.today !== date && pickedCount >= 3}
        />
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">{pickedCount} of 3 picked</span>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * What to see and tick today (TODO P3): markers on this day and the next
 * three, reminder nudges (they stay until ticked), and the daily checklist.
 */
function Checklist({ date, inputs, log, record }: { date: string; inputs: PlanInput; log: LogEntry[]; record: RecordLog }) {
  const ticks = viewLog(log).ticks;
  const ticked = (ref: string, d: string) => ticks.has(`${ref}@${d}`);
  const toggle = (ref: string, d: string) =>
    record(ticked(ref, d) ? removeEntries(log, (e) => e.kind === "tick" && e.ref === ref && e.date === d) : [entry({ kind: "tick", ref, date: d })]);
  const markers = inputs.markers.filter((m) => m.date >= date && m.date <= addDays(date, 3)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const nudges = nudgesFor(inputs, date, ticked);
  const habits = checklistOn(inputs.checklist, date);
  if (markers.length + nudges.length + habits.length === 0) return null;
  const Box = ({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) => (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick} className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-emerald-400 bg-emerald-400/20 text-emerald-300" : "border-border")}>
      {on && <Check className="size-3" />}
    </button>
  );
  return (
    <ul className="flex flex-col gap-1 rounded-md border border-border/60 p-2 text-sm" aria-label="Checklist">
      {markers.map((m) => (
        <li key={m.id} className="flex items-center gap-2">
          <Flag className={cn("size-3.5 shrink-0", m.kind === "deadline" || m.kind === "exam" ? "text-red-300" : "text-muted-foreground")} />
          <span className="flex-1 truncate">{m.title}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {m.date === date ? "today" : formatShort(m.date)}
            {m.time ? ` ${m.time}` : ""}
          </span>
        </li>
      ))}
      {nudges.map((n) => (
        <li key={n.ref} className="flex items-center gap-2">
          <Box on={false} onClick={() => toggle(n.ref, n.date)} label={`Tick: ${n.text}`} />
          <span className="flex-1 truncate">{n.text}</span>
          {n.date < date && <span className="text-[10px] text-amber-300">since {formatShort(n.date)}</span>}
        </li>
      ))}
      {habits.map((c) => {
        const on = ticked(`check:${c.id}`, date);
        return (
          <li key={c.id} className="flex items-center gap-2">
            <Box on={on} onClick={() => toggle(`check:${c.id}`, date)} label={`${on ? "Untick" : "Tick"}: ${c.title}`} />
            <span className={cn("flex-1 truncate", on && "text-muted-foreground line-through")}>{c.title}</span>
            <span className="text-xs text-muted-foreground">{c.minutes}m</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Catch up (missed and overdue work): blocks on earlier days since the last
 * re-plan that weren't done, and tasks whose deadline has passed. Re-plan puts
 * missed time back into the coming days; overdue tasks need a decision.
 */
function CatchUp({
  inputs,
  sched,
  log,
  today,
  update,
  record,
  onDone,
  onReplan,
  projectName,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  today: string;
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  onDone: (workId: string) => void;
  onReplan: () => void;
  projectName: (id: string) => string | undefined;
}) {
  // planning from today (the usual): what the accepted plan had on past days that isn't logged
  const fromToday = !inputs.planAhead && today > inputs.horizon.start;
  const missed = fromToday ? missedFromAccepted(inputs, sched, log, today) : missedSinceReplan(inputs, sched, log, today);
  const settle = (m: (typeof missed)[number], did: boolean) =>
    record((m.perDate ?? m.dates.map((date) => ({ date, hours: 0 }))).map((p) => entry({ kind: "checkin", workId: m.workId, date: p.date, hours: did ? p.hours : 0, block: "day", outcome: did ? "done" : "skipped" })));
  const overdue = overdueWork(inputs, log, today);
  if (missed.length === 0 && overdue.length === 0) return null;
  const total = missed.reduce((s, m) => s + m.hours, 0);
  const days = (ds: string[]) => ds.map((d) => WEEKDAY_SHORT[(new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7]).join(", ");
  const chip = (id: string) => {
    const p = projectName(id);
    return p ? <span className="mr-1.5 rounded bg-muted px-1 py-px text-[10px] font-medium text-muted-foreground">{p}</span> : null;
  };
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm" aria-label="Catch up">
      <h3 className="text-xs font-medium tracking-wide text-amber-200 uppercase">Catch up</h3>
      {missed.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1">
              <span className="font-semibold tabular-nums">{fmtH(total)}</span> planned on earlier days isn&apos;t logged.
              {fromToday && <span className="text-muted-foreground"> It&apos;s already back in the plan from today.</span>}
            </span>
            {!fromToday && (
              <Button size="xs" variant="outline" onClick={onReplan} title="Days before today keep what you logged; the missed time goes back into the coming days">
                <RefreshCw /> Re-plan from now
              </Button>
            )}
          </div>
          <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
            {missed.slice(0, 8).map((m) => (
              <li key={m.workId} className="flex flex-wrap items-center gap-x-2">
                <span className="min-w-0 flex-1">
                  {chip(m.workId)}
                  {m.name} <span className="tabular-nums">{fmtH(m.hours)}</span> ({days(m.dates)})
                </span>
                {fromToday && (
                  <span className="flex gap-0.5">
                    <Button size="xs" variant="ghost" onClick={() => settle(m, true)} title="Log the planned time as done on those days">
                      Did it
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => settle(m, false)} title="Didn't do it: it stays planned from today; this just clears it from here">
                      Skip
                    </Button>
                  </span>
                )}
              </li>
            ))}
            {missed.length > 8 && <li>and {missed.length - 8} more</li>}
          </ul>
          {!fromToday && <p className="text-[11px] text-muted-foreground/80">Did some of it? Go back a day (‹ above) and tick it first.</p>}
        </div>
      )}
      {overdue.length > 0 && (
        <div className="flex flex-col gap-1">
          <span>
            <span className="font-semibold">{overdue.length}</span> overdue: the deadline passed and it isn&apos;t done.
          </span>
          <ul className="flex flex-col gap-1">
            {overdue.slice(0, 8).map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {chip(w.id)}
                  {w.name}
                </span>
                <span className="text-xs text-muted-foreground">due {w.deadline ? formatShort(w.deadline) : "earlier"}</span>
                <span className="flex gap-0.5">
                  <Button size="xs" variant="ghost" onClick={() => onDone(w.id)}>
                    Done
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    title="New deadline a week from today"
                    onClick={() =>
                      update((d) => {
                        const x = d.work.find((y) => y.id === w.id)!;
                        delete x.deadlineMarker;
                        x.deadline = addDays(today, 7);
                      })
                    }
                  >
                    +1 week
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => update((d) => void (d.work.find((y) => y.id === w.id)!.status = "backlog"))}>
                    Backlog
                  </Button>
                </span>
              </li>
            ))}
            {overdue.length > 8 && <li className="text-xs text-muted-foreground">and {overdue.length - 8} more (see Review)</li>}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * "Get ahead": a short free stretch right now, and work that could use it
 * (finishable first, then by deadline). "Do now" pins it here, for as long as
 * the gap (or what's left); the plan takes that time off later days.
 */
function GetAheadCard({ data, onDo }: { data: GetAhead | null; onDo: (workId: string, start: number, hours: number) => void }) {
  const [hidden, setHidden] = useState<number | null>(null);
  if (!data || hidden === data.start) return null;
  const gap = data.end - data.start;
  return (
    <section className="flex flex-col gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm" aria-label="Get ahead">
      <div className="flex items-center gap-2">
        <span className="flex-1">
          <span className="font-semibold tabular-nums">{fmtH(gap / 60)}</span> free{data.next ? ` until ${data.next} at ${toClock(data.end)}` : " now"}
          <span className="text-muted-foreground"> · use it to get ahead</span>
        </span>
        <Button size="icon-xs" variant="ghost" aria-label="Hide" title="Not now" onClick={() => setHidden(data.start)}>
          <X />
        </Button>
      </div>
      <ul className="flex flex-col gap-1">
        {data.items.map((it) => {
          const hours = Math.max(0.25, Math.floor(Math.min(it.left, gap / 60) * 4) / 4);
          return (
            <li key={it.workId} className="flex flex-wrap items-center gap-x-2 text-xs">
              <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: it.color }} />
              <span className="min-w-0 flex-1 truncate text-sm">{it.label}</span>
              <span className="text-muted-foreground tabular-nums">
                {it.finishes ? `finish it (${fmtH(it.left)})` : `${fmtH(it.left)} left`} · due {formatShort(it.deadline)}
                {it.laterToday ? " · also later today" : ""}
              </span>
              <Button size="xs" variant="outline" onClick={() => onDo(it.workId, data.start, hours)} title={`Pin ${fmtH(hours)} of it now, from ${toClock(data.start)}`}>
                Do now ({fmtH(hours)})
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
