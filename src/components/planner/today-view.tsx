"use client";

import { setDay } from "@/core/date-ref";
import { actionOf } from "@/logic/keymap";
import { TimeField } from "./pickers";
import { confirmDelete } from "@/logic/questions";
import { AlertTriangle, Check, Layers, ChevronLeft, ChevronRight, CircleSlash, Clock, Flag, Inbox, ListPlus, Plus, RefreshCw, Timer, Undo2, X, Trash2 } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { acceptEntry, changeDates, changesSinceAccepted } from "@/core/accept";
import { eventColor } from "@/core/color-rules";
import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT } from "@/core/dates";
import { nextSlot } from "@/core/quick-time";
import { changeNote, isTail, occurrenceLabel, originOf, rangeLabel, toClock, toMinutes, wholeEnd, workingLabel, type Occurrence } from "@/core/events";
import { applyEdit, moveDayProblem } from "@/core/schedule-edits";
import { WorkDuring, type WorkAmount } from "./work-during";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { fmtH, fmtMin, summedOccurrence, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { deadlineOf, deadlineTimeOf } from "@/core/markers";
import { duePassed, withTime } from "@/core/due-time";
import { catchUpLists, dayOverview, dayResults, duringHosts, getAhead, mergeSessions, partsOf, shareMinutes, type AgendaRow, type DayResult, type TaskProgress } from "@/core/today";
import { generatedWork } from "@/core/generate";
import { fixBlock, unfixBlock } from "@/core/fixed";
import { useAsk } from "./ask";
import { readRange, writeRange } from "@/core/time-range";
import { useNow, useToday } from "./use-now";
import { TaskName, taskInfoLookup, type TaskInfo } from "./task-name";
import { pathText, projectPath } from "@/core/task-path";
import { hasChildren, inherited, removeWork } from "@/core/work";
import { cn } from "@/lib/utils";
import { DurationField } from "./fields";
import { uid } from "@/logic/ids";
import { PickDayCard } from "./pick-day-card";
import type { Reveal } from "./desktop-bridge";
import { TaskEditor } from "./task-editor";
import { Checklist } from "./checklist";
import { blockSays, blockStatus, SKIP_TITLE, skipIt } from "@/logic/blocks";
import { runCommand } from "@/logic/commands";
import { claimSelection, releaseSelection } from "@/logic/selection-owner";
import { InSelection, useInSelection } from "./selection-slot";
import { selectTask } from "@/logic/selection";
import { useSelectedTask } from "./use-stores";
import { useShowSelected } from "./use-show-selected";
import { matchesFind, useViewFind } from "./view-find";
import { FADED, FADED_SELECTED, MARKED, MARKED_INSIDE, showBlock, useMarkGo, useMarks } from "./block-marks";
import { leaveBlock, noteBlock } from "@/logic/marks";
import { genNameParts } from "./gen-source";
import type { GeneratedSource } from "@/core/gen-name";
import { SlotBar, SlotChips, useTimeRange } from "./slot-bar";
import { useBlockTime } from "./use-block-time";
import { type BlockTime } from "@/logic/block-time";
import type { Mutator, RecordLog, Update } from "@/logic/session";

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
  renderMore,
  reveal,
  command,
  onCommandDone,
  onOpenTask,
  focus = false,
  blockTime,
  undo,
  canUndo,
}: {
  /** changing a block's day, start or length: the planner's (one dialog and note for every view), else its own */
  blockTime?: BlockTime;
  /** the app's undo, beside the time range's changes */
  undo?: () => void;
  canUndo?: boolean;
  /** the Focus view (its own tab since 14 Dec 2026, no longer a switch in Today): only the task to do now and the time around it */
  focus?: boolean;
  /** the command was carried out (or there was no block for it), so it isn't run again when a view mounts */
  onCommandDone?: () => void;
  /** a command on the current block (block-done, block-partial, block-skip, block-longer, block-shorter, block-fix), today-from-now (the time range from now), today-new-range (a time range to type) or today-log-time (time on something the plan didn't have), from the palette or a key */
  command?: { id: string; n: number } | null;
  /** a block to show highlighted (or, without a start, a task to open), from Peek today */
  reveal?: Reveal | null;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: Update;
  record: RecordLog;
  resolve: () => void;
  /** show a work item in Plan (sidebar, details open) */
  onJump?: (workId: string) => void;
  /** the ↻ on a generated task: open the class or repeating task that made it */
  onSource?: (s: GeneratedSource) => void;
  /** a task's other settings (Projects' details), folded in its editor */
  renderMore?: (workId: string) => React.ReactNode;
  /** open a task in the Selection view (dock.ts) instead of Today's own floating editor; `block` is the one clicked */
  onOpenTask?: (t: { workId: string; block?: { date: string; start: number; end: number } }) => void;
}) {
  const realToday = useToday();
  const nowMin = useNow();
  const { ask, dialog: askDialog } = useAsk();
  const ownTime = useBlockTime({ inputs, sched, log, update, resolve, undo, name: (id) => sched?.buckets.find((b) => b.id === id)?.name ?? inputs.work.find((w) => w.id === id)?.name ?? "this task" });
  const time = blockTime ?? ownTime.time;
  const clamp = (d: string) => (d < inputs.horizon.start ? inputs.horizon.start : d > inputs.horizon.end ? inputs.horizon.end : d);
  const [pickedDate, setDate] = useState(() => clamp(realToday));
  // Focus is always today
  const date = focus ? clamp(realToday) : pickedDate;
  const [logging, setLogging] = useState(false);
  const view = viewLog(log);
  const isToday = date === realToday;
  const o = dayOverview(inputs, sched, log, date, isToday ? nowMin : null, realToday);
  const changes = sched ? changesSinceAccepted(sched, view.accepted, date) : [];
  const progress = new Map(o.tasks.map((t) => [t.workId, t]));
  // back-to-back blocks of one task show as one row (today.ts)
  const rows = mergeSessions(o.rows);
  // the task picked anywhere in the app: one of its rows is marked, and commands on "the task" act on it
  const selected = useSelectedTask();
  // the row picked here. A task can have several blocks in a day; only the picked one is marked (the user, 22 Dec 2026)
  const [picked, setPicked] = useState<{ date: string; start: number; workId?: string; eventId?: string } | null>(null);
  const mark = picked?.date === date ? picked : null;
  // another day showing: the block picked on the last one is no longer what commands act on
  const shownDate = useRef(date);
  useEffect(() => {
    if (focus || shownDate.current === date) return;
    shownDate.current = date;
    leaveBlock(date);
  }, [date, focus]);
  const marked = markedRow(rows, selected, mark);
  const agenda = useRef<HTMLOListElement>(null);
  useShowSelected(agenda, focus || !selected ? null : `${selected}|${mark?.workId === selected ? mark.start : ""}`, () => "[data-task][data-selected]");
  // closed on a block from earlier: the earlier ones stay, or it would go with the search
  const find = useViewFind("today", agenda, { sel: "[data-row]", leave: (_, el) => el && Number(el.dataset.row) < split && !keep.has(Number(el.dataset.row)) && setShowAll((v) => ({ ...v, before: true })) });
  // every block of what's marked (block-marks.ts) is outlined, the rest fades; next / previous go to its day here too
  const marks = useMarks(inputs, sched);
  const markOf = (r: AgendaRow): "on" | "off" | "source" | undefined =>
    !marks || focus ? undefined : r.kind === "event" ? (marks.target.kind === "event" && marks.target.id === r.event.eventId ? "source" : "off") : marks.ids.has(r.workId) ? "on" : "off";
  useMarkGo((go) => {
    if (focus) return;
    setDate(clamp(go.date));
    setPicked({ date: go.date, start: go.start, workId: go.workId });
    showBlock(agenda.current, () =>
      [...(agenda.current?.querySelectorAll<HTMLElement>(`[data-date="${go.date}"][data-task="${CSS.escape(go.workId)}"]`) ?? [])].findLast((el) => Number(el.dataset.block!.slice(el.dataset.block!.lastIndexOf("|") + 1)) <= go.start),
    );
  });
  // each block's project (its top-level group), generated work included
  const allWork = [...inputs.work, ...generatedWork(inputs)];
  // how each task is shown (dot, project, name, ↻ date), the same everywhere
  const info = taskInfoLookup(inputs, sched);
  // its project and the groups down to its own: `SO › Section 5 › Problems` (core/task-path.ts)
  const projectName = (id: string) => {
    const path = projectPath(allWork, id);
    return path.length ? pathText(path) : undefined;
  };

  /**
   * A check-in. With the block's `end`: ticked before it's over (done or partly), the time counts for the
   * task but holds none of the day (log.ts `free`), and today re-plans from now, so the block's time goes
   * to other work (the user's ask, 14 Dec 2026). Logged at a time (Log time) or skipped: as it says.
   */
  // a summed far task's block (a far day, lazy.ts): acting on it acts on the occurrence whose window holds this day
  const occ = (workId: string) => {
    const b = sched?.buckets.find((x) => x.id === workId);
    return b?.summed ? summedOccurrence(b, date) : workId;
  };
  const checkinParts = (shown: string, parts: { start: number; end?: number; hours: number }[], outcome: "done" | "partial" | "skipped") => {
    const workId = occ(shown);
    const isEarly = (x: { end?: number; hours: number }) => x.end !== undefined && outcome !== "skipped" && x.hours > 0 && (date > realToday || (date === realToday && x.end > nowMin));
    record(parts.map((x) => entry({ kind: "checkin", workId, date, hours: x.hours, block: toClock(x.start), outcome: outcome === "partial" && x.hours === 0 ? "skipped" : outcome, ...(isEarly(x) && { free: true }) })));
    if (parts.some(isEarly) && date === realToday) {
      if (inputs.replanFrom !== realToday) update((d) => void (d.replanFrom = realToday));
      resolve();
    }
  };
  const skip = (shown: string, parts: { start: number; end: number }[]) => skipIt({ inputs, sched, log, record, update, resolve }, occ(shown), date, parts);
  const checkin = (shown: string, start: number, hours: number, outcome: "done" | "partial" | "skipped", end?: number) => checkinParts(shown, [{ start, end, hours }], outcome);
  /** A whole row checked in: done or skipped, every block of it. */
  const checkinRow = (r: Extract<AgendaRow, { kind: "session" }>, outcome: "done" | "skipped") =>
    outcome === "skipped" ? skip(r.workId, partsOf(r)) : checkinParts(r.workId, partsOf(r).map((x) => ({ ...x, hours: (x.end - x.start) / 60 })), outcome);
  const undoCheckin = (workId: string, ...starts: number[]) =>
    record(removeEntries(log, (e) => e.kind === "checkin" && e.workId === workId && e.date === date && starts.map(toClock).includes(e.block)));
  // delete: a generated task is removed for this occurrence only; a normal task is deleted (both undoable)
  const removeTask = async (shown: string, name: string) => {
    const workId = occ(shown);
    if (workId.includes("@")) {
      update((d) => {
        d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
        d.locks = d.locks.filter((l) => l.workId !== workId);
      });
      return;
    }
    if (!(await confirmDelete(name, hasChildren(inputs.work, workId)))) return;
    update((d) => {
      const { work, removed } = removeWork(d.work, workId);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId));
    });
  };
  const finish = (shown: string) => {
    const workId = occ(shown);
    record(view.done.has(workId) ? removeEntries(log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date })]);
  };
  /** One occurrence of an event, this day only (TODO F): cancelled frees its time; moved / replaced keep the slot taken. Re-plans today. */
  const changeEvent = async (eventId: string, action: "cancel" | "move" | "day" | "replace" | "free" | "busy", title: string, start: number, end: number, amount?: WorkAmount, span?: Occurrence["span"]) => {
    // an event across days: the day it starts, for one of its later days too
    const on = span?.date ?? date;
    // one moved here from another day keeps its change under that day
    const key = originOf(inputs, eventId, date);
    // another day, at its time: this day and that one re-plan when either is today
    if (action === "day") {
      const v = await ask({
        title: `Move ${title} to another day, ${formatShort(on)}'s only`,
        hint: "It happens that day instead, at its time; what it makes follows it.",
        fields: [{ label: "Day", value: addDays(date, 1), type: "date" }],
        check: ([to]) => (!to ? "Pick a day." : to === on ? "That's the day it's on." : moveDayProblem(inputs, eventId, date, to)),
        ok: "Move",
      });
      if (!v) return;
      const to = v[0];
      const touchesToday = date === realToday || to === realToday;
      update((d) => {
        applyEdit(d, { kind: "day", eventId, date, to }, () => Math.random().toString(36).slice(2, 9));
        if (touchesToday) d.replanFrom = realToday;
      });
      if (touchesToday) resolve();
      return;
    }
    // work during it: from now on it doesn't take your time (keeps any other change to it); "busy" takes that back
    if (action === "free" || action === "busy") {
      // from now when it's on now, else from its start (keeps an earlier "from" when only the amount changes)
      const old = inputs.eventChanges.find((c) => c.eventId === eventId && c.date === key)?.free;
      const later = span && span.part > 0 && !old ? { freeDay: span.part } : {};
      const at = old ?? toClock(date === realToday ? Math.max(start, Math.floor(nowMin / 5) * 5) : start);
      const share = amount?.share !== undefined && amount.share < 1 ? amount.share : undefined;
      update((d) => {
        const prev = d.eventChanges.find((c) => c.eventId === eventId && c.date === key);
        if (action === "free") {
          if (prev) Object.assign(prev, { free: at, ...later, freeShare: share, freeMinutes: amount?.minutes });
          else d.eventChanges.push({ id: Math.random().toString(36).slice(2, 9), eventId, date: key, free: at, ...later, ...(share !== undefined && { freeShare: share }), ...(amount?.minutes !== undefined && { freeMinutes: amount.minutes }) });
          if (prev) for (const k of ["freeShare", "freeMinutes"] as const) if (prev[k] === undefined) delete prev[k];
        } else if (prev) {
          delete prev.free;
          delete prev.freeShare;
          delete prev.freeMinutes;
          delete prev.freeDay;
          if (Object.keys(prev).every((k) => k === "id" || k === "eventId" || k === "date")) d.eventChanges = d.eventChanges.filter((c) => c !== prev);
        }
        if (date === realToday) d.replanFrom = realToday;
      });
      if (date === realToday) resolve();
      return;
    }
    // moved here from another day: a new time or a replacement keeps it here (cancelled, it's gone from both)
    const here = key !== on ? { day: on } : {};
    let patch: { cancel?: boolean; day?: string; start?: string; end?: string; title?: string; category?: string } | null = null;
    if (action === "cancel") patch = { cancel: true };
    else if (action === "move") {
      const v = await ask({
        title: `Move ${title}, ${formatShort(date)} only`,
        hint: span ? "Each time by the clock of the place it's in." : "Lock what should stay: the length (to move it), the start or the end.",
        // across days: its two times on their own (the range is one day's)
        fields: span
          ? [
              { label: "Starts", value: toClock(span.start), type: "time" },
              { label: "Ends (before the start: the next day)", value: toClock(span.end === 24 * 60 ? 0 : span.end), type: "time" },
            ]
          : [{ label: "When", value: writeRange({ start, end }), type: "range" }],
        check: ([a, b]) => (span ? (a && b ? null : "Say when it starts and ends.") : readRange(a) ? null : "The end must be after the start."),
        ok: "Move",
      });
      if (!v) return;
      const [a, b] = span ? v : v[0].split("-");
      patch = { ...here, start: a, end: b };
    } else {
      const v = await ask({
        title: `Replace ${title}, ${formatShort(date)} only`,
        hint: "The time stays taken under another name. A category before a colon, e.g. “exam: Midterm”.",
        fields: [{ label: "With", value: "", placeholder: "exam: Midterm" }],
        check: ([t]) => (t.trim() ? null : "Say what replaces it."),
        ok: "Replace",
      });
      if (!v) return;
      const m = v[0].match(/^([^:]{1,30}):\s*(.+)$/);
      patch = { ...here, ...(m ? { category: m[1].trim(), title: m[2].trim() } : { title: v[0].trim() }) };
    }
    update((d) => {
      d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === eventId && c.date === key));
      d.eventChanges.push({ id: Math.random().toString(36).slice(2, 9), eventId, date: key, ...patch });
      if (date === realToday) d.replanFrom = realToday;
    });
    if (date === realToday) resolve();
  };

  const replanNow = () => {
    if (inputs.replanFrom !== realToday) update((p) => void (p.replanFrom = realToday));
    resolve();
  };

  const inboxed = inputs.work.filter((w) => w.status === "inbox" && !view.done.has(w.id)).length;
  const sessions = rows.filter((r): r is Extract<AgendaRow, { kind: "session" }> => r.kind === "session");
  const current = isToday ? rows.find((r) => r.now && r.kind !== "logged") : undefined;
  const next = isToday ? rows.find((r) => r.kind !== "logged" && !r.past && !r.now && !(r.kind === "session" && r.status)) : undefined;
  const rowName = (r: AgendaRow) => (r.kind === "event" ? r.event.title : r.kind === "session" ? sched!.buckets[r.bucketIndex].name : r.name);
  const nowIndex = isToday ? rows.findIndex((r) => r.start > nowMin) : -1;
  // today's timeline stays short: up to 3 blocks before now (the current one included) started in the last 5 hours,
  // the rest behind "Show earlier"; everything after now shows
  const [showAll, setShowAll] = useState({ before: false, after: true });
  const split = nowIndex === -1 ? rows.length : nowIndex;
  const keep = new Set<number>();
  if (isToday) {
    const before = rows.map((r, i) => ({ r, i })).slice(0, split).filter(({ r }) => r.now || r.start >= nowMin - 5 * 60);
    for (const { i } of before.slice(-3)) keep.add(i);
    // a marked block shows, however early it was
    if (marks) rows.forEach((r, i) => markOf(r) === "on" && keep.add(i));
  }
  // while finding, every match shows, earlier ones too
  const found = (r: AgendaRow) => !find.query || (r.kind === "event" ? matchesFind(find.query, r.event.title, r.event.category) : matchesFind(find.query, rowName(r), projectName(r.workId)));
  const visible = (i: number) => (find.query ? found(rows[i]) : !isToday || keep.has(i) || (i < split ? showAll.before : showAll.after));
  const hiddenBefore = !find.query && isToday && !showAll.before ? rows.slice(0, split).filter((_, i) => !keep.has(i)).length : 0;
  const hiddenAfter = !find.query && isToday && !showAll.after ? rows.slice(split).filter((_, k) => !keep.has(split + k)).length : 0;

  // where the range by keys or Shift+click started (a row's index); the cursor is the row with the focus
  const anchor = useRef<number | null>(null);
  // a slot: a range of the day you want to change (click blocks to choose it, or start from now)
  // a change of it today re-plans from now, like any change to today
  const slotAlso = (d: PlanInput, day: string) => {
    if (day === realToday) d.replanFrom = realToday;
  };
  const slotApplied = (day: string) => {
    if (day === realToday) resolve();
  };
  const [slot, setSlot] = useTimeRange({ inputs, sched, log, update, also: slotAlso, onApplied: slotApplied });
  // the time range's bar: in the Selection view when there is one (selection-slot.tsx)
  const inSelection = useInSelection("range");
  const slotShown = !!slot && slot.date === date;
  useEffect(() => {
    if (slotShown) claimSelection("time-range");
    else releaseSelection("time-range");
  }, [slotShown]);
  const inSlot = (r: AgendaRow) => !!slot && slot.date === date && r.start < slot.end && r.end > slot.start;
  // click a block to add it; click a selected block at either end to take it back out
  const pickRow = (r: AgendaRow, i: number) => {
    if (!slotShown) anchor.current = i;
    setSlot((s) => {
      if (!s || s.date !== date) return { id: uid(), date, start: r.start, end: r.end };
      if (!(r.start < s.end && r.end > s.start)) return { ...s, start: Math.min(s.start, r.start), end: Math.max(s.end, r.end) };
      if (r.start <= s.start && r.end >= s.end) return null;
      if (r.start <= s.start) return { ...s, start: r.end };
      if (r.end >= s.end) return { ...s, end: r.start };
      return s;
    });
  };
  // a time range of your own, with no block ticked: an hour from the next quarter (9:00 on another day), its start
  // ready to type (command "New time range")
  const [typeStart, setTypeStart] = useState(0);
  const newRange = () => {
    const a = Math.min(23 * 60, date === realToday ? nextSlot(nowMin) : 9 * 60);
    anchor.current = null;
    setSlot({ id: uid(), date, start: a, end: Math.min(24 * 60, a + 60) });
    setTypeStart((n) => n + 1);
  };
  useEffect(() => {
    if (!typeStart) return;
    // its tab may take a frame or two to open
    let tries = 10;
    let id = requestAnimationFrame(function go() {
      const el = document.querySelector<HTMLElement>('[aria-label="Range start"]');
      if (el) el.focus();
      else if (tries-- > 0) id = requestAnimationFrame(go);
    });
    return () => cancelAnimationFrame(id);
  }, [typeStart]);
  const fromNow = () => {
    const a = nextSlot(nowMin);
    const next = o.rows.find((r) => r.kind === "event" && r.start > a);
    anchor.current = null;
    setSlot({ id: uid(), date, start: a, end: Math.min(24 * 60, next ? next.start : a + 120) });
  };
  // "from now" sits on the next event's row (or, with none ahead, the next row): from now until then
  const fromNowRow = !isToday
    ? -1
    : (() => {
        const a = nextSlot(nowMin);
        const ev = rows.findIndex((r) => r.kind === "event" && r.start > a);
        return ev >= 0 ? ev : rows.findIndex((r) => r.start >= a);
      })();
  // the select box in a row's left margin: shown on hover or focus, and always once a range is being chosen
  const selectBox = (r: AgendaRow, i: number) => (
    // aside: the list keys land on the row itself, and Left reaches this (roving.ts)
    <span data-keylist-aside className="absolute top-1/2 right-full mr-1 flex -translate-y-1/2 items-center gap-1">
      {i === fromNowRow && !slotShown && (
        <button
          type="button"
          onClick={fromNow}
          title="From now until this event (or two hours)"
          className="rounded-sm border border-sky-500/40 bg-background px-1 text-[10px] leading-4 whitespace-nowrap text-sky-200 opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-sky-500/15 focus-visible:opacity-100"
        >
          from now
        </button>
      )}
      <button
        type="button"
        aria-pressed={inSlot(r)}
        aria-label={`${inSlot(r) ? "Selected" : "Select"} ${rangeLabel(r.start, r.end)} for the time range`}
        title={inSlot(r) ? "Take it out of the time range (an end block)" : slotShown ? "Add it to the time range" : "Select it: a time range to change what's in it"}
        onClick={(e) => {
          e.stopPropagation();
          pickRow(r, i);
        }}
        className={cn(
          "flex size-4 items-center justify-center rounded-[3px] border transition-opacity focus-visible:opacity-100",
          inSlot(r) ? "border-sky-400 bg-sky-500 text-background" : "border-muted-foreground/50 bg-background hover:border-sky-400",
          inSlot(r) || slotShown ? "opacity-100" : "opacity-0 group-hover/row:opacity-100",
        )}
      >
        {inSlot(r) && <Check className="size-3" strokeWidth={3} />}
      </button>
    </span>
  );
  // an event's own details, in Selection (a task opened there takes its place; the event's row brings it back)
  const [eventKey, setEventKey] = useState<{ date: string; eventId: string } | null>(null);
  const openedEvent = eventKey && eventKey.date === date ? rows.find((r): r is Extract<AgendaRow, { kind: "event" }> => r.kind === "event" && r.event.eventId === eventKey.eventId) : undefined;
  const openEventRow = (r: AgendaRow) => {
    if (r.kind !== "event" || !r.event.eventId) return;
    setEventKey({ date, eventId: r.event.eventId });
    claimSelection("event");
  };
  // gone from the day (cancelled, moved away, another day showing): nothing to show
  const eventGone = !openedEvent;
  useEffect(() => {
    if (eventGone) releaseSelection("event");
  }, [eventGone]);
  /** The time range from where it started (else row `from`) to row `to`, and the keys go there. */
  const rangeTo = (to: number, from: number) => {
    const a = rows[anchor.current ?? from] ?? rows[from];
    setSlot({ date, start: Math.min(a.start, rows[to].start), end: Math.max(a.end, rows[to].end) });
    // after the range is drawn: a row coming into it is a new element, and focus set before would go with the old one
    requestAnimationFrame(() => agenda.current?.querySelector<HTMLElement>(`[data-row="${to}"] button:not([data-keylist-aside] button)`)?.focus());
  };
  /** Shift+click on a row: the time range from the marked row (or where the range started) to it, as Shift+arrows do. */
  const shiftClick = (e: React.MouseEvent) => {
    const li = e.shiftKey ? (e.target as HTMLElement).closest<HTMLElement>("[data-row]") : null;
    if (!li) return;
    // the press would select the page's text; the click would open the row, or tick it
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== "click") return;
    const to = Number(li.dataset.row);
    // a range not started from a row ("from now", typed times) grows from its far end
    if (slotShown && anchor.current === null) {
      const inside = rows.flatMap((r, i) => (inSlot(r) ? [i] : []));
      anchor.current = (to < (inside[0] ?? to) ? inside[inside.length - 1] : inside[0]) ?? to;
    } else if (!slotShown) anchor.current = marked >= 0 && visible(marked) ? marked : to;
    rangeTo(to, to);
  };
  const extendRange = (e: React.KeyboardEvent) => {
    const a = actionOf(e.nativeEvent, "grid");
    if (a === "grid-cancel" && slotShown) {
      const row = (e.target as HTMLElement).closest<HTMLElement>("[data-row]")?.dataset.row;
      setSlot(null);
      anchor.current = null;
      // the rows that were in the range are drawn anew: the keys stay on this one
      if (row !== undefined) requestAnimationFrame(() => agenda.current?.querySelector<HTMLElement>(`[data-row="${row}"] button:not([data-keylist-aside] button)`)?.focus());
    } else if (a === "grid-extend-up" || a === "grid-extend-down") {
      const li = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
      if (!li) return false;
      const at = Number(li.dataset.row);
      const step = a === "grid-extend-up" ? -1 : 1;
      let to = at + step;
      while (to >= 0 && to < rows.length && !visible(to)) to += step;
      if (!rows[to]) to = at;
      if (!slotShown || anchor.current === null) anchor.current = at;
      rangeTo(to, at);
    } else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  const ranges = (inputs.slots ?? []).filter((s) => s.date === date).length;

  // a generated task's name: the base, and the ↻ chip that opens what made it
  const genParts = (workId: string, name: string) => {
    const g = genNameParts(inputs, workId, name, onSource);
    return g.chip ? g : null;
  };
  // the task whose details are open (a block clicked in the agenda)
  const [openTask, setOpenTaskState] = useState<{ workId: string; row?: AgendaRow } | null>(null);
  const blockOf = (row?: AgendaRow) =>
    row && row.kind !== "event" ? { date, start: row.start, end: row.end, ...(row.kind === "session" && row.status && { status: row.status }), ...(row.kind === "session" && row.parts && { parts: row.parts }) } : undefined;
  // with a Selection view, a task opened here goes there
  const setOpenTask = (t: { workId: string; row?: AgendaRow } | null) => {
    if (t && onOpenTask) onOpenTask({ workId: t.workId, block: blockOf(t.row) });
    else setOpenTaskState(t);
  };

  // Peek today asked to see a block: today, the timeline, that block lit for 3 s
  const [revealed, setRevealed] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  if (reveal && reveal.n !== revealed) {
    setRevealed(reveal.n);
    setDate(realToday);
    // a task to open: the planner opens it in Selection itself when there is one
    if (reveal.start === undefined) {
      if (!onOpenTask) setOpenTaskState({ workId: reveal.workId });
    }
    else {
      const at = rows.find((r) => r.kind === "session" && r.workId === reveal.workId && partsOf(r).some((x) => x.start === reveal.start));
      setFlash(`${reveal.workId}|${at?.start ?? reveal.start}`);
    }
  }
  // phone: the time range's sheet covers the lower half; bring the selected blocks above it
  useEffect(() => {
    if (!slot || slot.date !== date || !window.matchMedia("(max-width: 639px)").matches) return;
    const id = requestAnimationFrame(() => {
      const first = document.querySelector("[data-slot-selected]");
      const sheet = document.querySelector("[data-slot-sheet]");
      if (!first || !sheet) return;
      const r = first.getBoundingClientRect();
      if (r.top < 0 || r.bottom > sheet.getBoundingClientRect().top - 8) first.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [slot, date]);
  useEffect(() => {
    if (!flash) return;
    document.querySelector(`[data-block="${CSS.escape(flash)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    const h = setTimeout(() => setFlash(null), 3000);
    return () => clearTimeout(h);
  }, [flash]);

  const rowColor = (r: AgendaRow) => (r.kind === "session" ? sched!.buckets[r.bucketIndex].color : r.kind === "logged" ? r.color : eventColor(inputs, r.event));
  const partly = async (r: Extract<AgendaRow, { kind: "session" }>) => {
    const a = await ask({
      title: `${r.past ? "Minutes it took" : "Partly done"}: ${rowName(r)}`,
      fields: [{ label: "Minutes spent", value: String(Math.round((r.end - r.start) / 2)), type: "number" }],
      check: ([m]) => (m !== "" && Number.isFinite(Number(m)) && Number(m) >= 0 ? null : "Minutes, 0 or more."),
      ok: "Log it",
    });
    if (!a) return;
    const v = Math.round(Number(a[0]) / 15) * 15;
    if (v > 0) checkinParts(r.workId, shareMinutes(partsOf(r), v), v < r.end - r.start ? "partial" : "done");
    else skip(r.workId, partsOf(r));
  };
  // focus: the block on now if it isn't checked in, else the next one not checked in
  // (then the earliest block still open from earlier today)
  const focusRow = isToday ? (sessions.find((s) => !s.status && s.now) ?? sessions.find((s) => !s.status && s.end > nowMin) ?? sessions.find((s) => !s.status)) : undefined;
  const blockAt = (r: { start: number; end: number }) => ({ date, start: r.start, end: r.end });
  /** A block dragged on the day bar, or moved by keys: it's fixed at its new start (as Week's drag), and the day re-plans around it. */
  const shiftBlock = (r: Extract<AgendaRow, { kind: "session" }>, start: number) => {
    const len = r.end - r.start;
    const to = Math.max(0, Math.min(24 * 60 - len, Math.round(start / 15) * 15));
    if (to !== r.start) void time.change(r.workId, blockAt(r), { date, start: to, end: to + len });
  };
  /** Its end dragged: longer or shorter. */
  const resizeBlock = (r: Extract<AgendaRow, { kind: "session" }>, end: number) => {
    if (end !== r.end) void time.change(r.workId, blockAt(r), { date, start: r.start, end });
  };
  // what a "Current block" command is on: the marked row (picked here, or the selected task's), else the one on now
  const pickedRow = !focus && rows[marked]?.kind !== "event" ? (rows[marked] as Exclude<AgendaRow, { kind: "event" }> | undefined) : undefined;
  const onPicked = !!command?.id.startsWith("block-") && !!pickedRow;
  /** The row picked: the marked one, and what the block commands act on. */
  const markRow = (r: AgendaRow, clicked: boolean) => {
    setPicked({ date, start: r.start, ...(r.kind === "event" ? { eventId: r.event.eventId ?? r.event.title } : { workId: r.workId }) });
    if (r.kind !== "event") noteBlock({ workId: r.workId, ...blockAt(r), ...(r.kind === "session" && r.parts && { parts: r.parts }) }, clicked);
  };
  // a row's actions run through the latest handlers (Selection keeps them while Today re-renders)
  // a command on the current block (the palette, or its key): today's focus block; Today first turns to today
  const [turned, setTurned] = useState(0);
  // "Time range from now": chosen once Today shows today
  const [fromNowAsked, setFromNowAsked] = useState(false);
  if (command && command.n !== turned) {
    setTurned(command.n);
    // a new time range is on the day showing; the others turn to today
    if (command.id === "today-new-range") newRange();
    // the form under Completed, on the day showing; it scrolls into sight
    else if (command.id === "today-log-time") {
      setLogging(true);
      requestAnimationFrame(() => document.querySelector('[aria-label="Log time"]')?.scrollIntoView({ block: "center" }));
    }
    else if (!onPicked) {
      if (date !== realToday) setDate(clamp(realToday));
      if (command.id === "today-from-now") setFromNowAsked(true);
    }
  }
  if (fromNowAsked && date === realToday) {
    setFromNowAsked(false);
    fromNow();
  }
  const ran = useRef(0);
  useEffect(() => {
    if (!command || ran.current === command.n || !sched || (date !== realToday && !onPicked)) return;
    ran.current = command.n;
    onCommandDone?.();
    if (command.id === "today-event") {
      const e = rows.find((r) => r.kind === "event" && (!isToday || !r.past));
      if (e) openEventRow(e);
      return;
    }
    if (command.id === "today-from-now" || command.id === "today-new-range" || command.id === "today-log-time") return;
    if (onPicked) {
      // it stays the picked one: the same command again says it's done, and doesn't go on to the next block
      markRow(pickedRow, false);
      // one ticked early shows no tick on its row (its time went to something else), but it's done
      const status = pickedRow.kind === "session" ? (pickedRow.status ?? blockStatus(log, occ(pickedRow.workId), blockAt(pickedRow))) : "done";
      if (pickedRow.kind !== "session" || status || (pickedRow.past && (command.id === "block-longer" || command.id === "block-shorter"))) return void time.say?.(blockSays(command.id, rowName(pickedRow), pickedRow, status));
    }
    const r = onPicked ? (pickedRow as Extract<AgendaRow, { kind: "session" }>) : focusRow;
    if (!r) return;
    if (command.id === "block-done") checkinRow(r, "done");
    else if (command.id === "block-skip") checkinRow(r, "skipped");
    else if (command.id === "block-partial") void partly(r);
    else if (command.id === "block-fix") time.open(r.workId, blockAt(r));
    else if (command.id === "block-longer") void time.by(r.workId, blockAt(r), 30);
    else if (command.id === "block-shorter") void time.by(r.workId, blockAt(r), -15);
  });

  // where the keys enter the agenda: the selected task's row, else what's on now or next
  const startRow = rows[marked] ?? current ?? next;
  const eventActions = (r: Extract<AgendaRow, { kind: "event" }>) =>
    r.event.eventId ? (action: EventAction, amount?: WorkAmount) => changeEvent(r.event.eventId, action, r.event.title, r.start, r.end, amount, r.event.span) : undefined;

  const renderRow = (r: AgendaRow, i: number, showNow: boolean) => (
        <AgendaItem
          key={`${r.kind}-${r.start}-${i}`}
          row={r}
          index={i}
          selected={i === marked}
          date={date}
          mark={markOf(r)}
          onPickRow={(clicked) => {
            markRow(r, clicked);
            // an event is no task: none stays selected behind it
            selectTask(r.kind === "event" ? null : r.workId);
          }}
          onOpenEvent={r.kind === "event" && r.event.eventId ? () => openEventRow(r) : undefined}
          select={selectBox(r, i)}
          during={(() => {
            const h = hosts[i];
            const host = h === null ? undefined : rows[h];
            return host?.kind === "event" ? { title: host.event.title, color: rowColor(host), nested: h! < i } : undefined;
          })()}
          alongside={
            r.kind === "event" && hosts.includes(i)
              ? rows.flatMap((x, j) => (hosts[j] === i ? [{ start: x.start, end: x.end, color: rowColor(x), name: rowName(x) }] : []))
              : undefined
          }
          link={link[i]}
          showNow={showNow}
          countdown={isToday}
          onFromNow={slotShown ? undefined : fromNow}
          start={r === startRow}
          now={nowMin}
          name={rowName(r)}
          onEvent={r.kind === "event" ? eventActions(r) : undefined}
          events={inputs.events}
          color={rowColor(r)}
          task={r.kind === "event" ? undefined : progress.get(r.workId)}
          project={r.kind === "event" ? undefined : projectName(r.workId)}
          taskDone={r.kind !== "event" && view.done.has(r.workId)}
          onOpen={r.kind === "event" ? undefined : () => setOpenTask({ workId: r.workId, row: r })}
          flash={r.kind === "session" && flash === `${r.workId}|${r.start}`}
          gen={r.kind === "event" ? null : genParts(r.workId, rowName(r))}
          info={r.kind === "session" ? info(r.workId, rowName(r)) : undefined}
          pinnedEarly={(() => {
            if (r.kind !== "session" || !sched) return undefined;
            const pe = sched.buckets[r.bucketIndex].pinnedEarly.find((x) => x.date === date);
            if (!pe) return undefined;
            const workId = r.workId;
            return { before: sched.buckets.find((b) => b.id === pe.before)?.label ?? pe.before, onUnpin: () => update((d) => unfixBlock(d, workId, date, undefined, realToday)) };
          })()}
          onDone={() => r.kind === "session" && checkinRow(r, "done")}
          onPartial={() => r.kind === "session" && partly(r)}
          onSkip={() => r.kind === "session" && checkinRow(r, "skipped")}
          onUndo={() => r.kind !== "event" && undoCheckin(r.workId, ...(r.kind === "session" ? partsOf(r).map((x) => x.start) : [r.start]))}
          onMove={() => r.kind === "session" && time.open(r.workId, blockAt(r))}
          onResize={r.kind === "session" && !r.status ? (end) => resizeBlock(r, end) : undefined}
          onFinish={() => r.kind !== "event" && finish(r.workId)}
          onDelete={r.kind === "session" ? () => removeTask(r.workId, rowName(r)) : undefined}
          onlyDone={!!onOpenTask}
        />
  );

  // work during an event or a commute: two things at once, drawn as such (the user's ask, 11 Dec 2026)
  const hosts = duringHosts(rows);
  // the rows of one event and its blocks share a rail: first, middle, last
  const link: ("first" | "middle" | "last" | undefined)[] = rows.map(() => undefined);
  hosts.forEach((h) => {
    if (h === null) return;
    const group = rows.map((_, j) => j).filter((j) => j === h || hosts[j] === h);
    group.forEach((j, k) => (link[j] = k === 0 ? "first" : k === group.length - 1 ? "last" : "middle"));
  });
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
    </div>
  );

  const popover = openTask && !onOpenTask && (
    <TaskEditor
      workId={openTask.workId}
      inputs={inputs}
      sched={sched}
      log={log}
      update={update}
      record={record}
      onClose={() => setOpenTask(null)}
      block={blockOf(openTask.row)}
      onShowDay={(d) => {
        setOpenTask(null);
        setDate(clamp(d));
      }}
      onJump={onJump && inputs.work.some((w) => w.id === openTask.workId) ? (id) => onJump(id) : undefined}
      more={renderMore?.(openTask.workId)}
    />
  );

  if (focus)
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-3 @xl:p-4" data-testid="today-view">
        <h2 className="text-base font-semibold">
          Focus <span className="font-normal text-muted-foreground">{formatShort(date)}</span>
        </h2>
        <FocusCard
          row={focusRow}
          // what's on now when it isn't the task (an event: a class, a ride), shown above it as Peek has it
          onNow={(() => {
            if (!isToday || focusRow?.now) return undefined;
            const e = rows.find((r): r is Extract<AgendaRow, { kind: "event" }> => r.kind === "event" && r.start <= nowMin && nowMin < r.end);
            return e && { name: rowName(e), category: e.event.category, color: rowColor(e), start: e.start, end: wholeEnd(e.event) };
          })()}
          isToday={isToday}
          now={nowMin}
          name={focusRow ? rowName(focusRow) : ""}
          color={focusRow ? rowColor(focusRow) : ""}
          project={focusRow ? projectName(focusRow.workId) : undefined}
          task={focusRow ? progress.get(focusRow.workId) : undefined}
          today={realToday}
          onDone={() => focusRow && checkinRow(focusRow, "done")}
          onPartial={() => focusRow && partly(focusRow)}
          onSkip={() => focusRow && checkinRow(focusRow, "skipped")}
          onFinish={() => focusRow && finish(focusRow.workId)}
          onDetails={() => focusRow && setOpenTask({ workId: focusRow.workId, row: focusRow })}
        />
        {/* the picture of now, as Peek today has it: the day as a bar, then before, now and next, events too */}
        {isToday && o.rows.length > 0 && (
          <section className="flex flex-col gap-2" aria-label="Around now">
            <DayStrip inputs={inputs} rows={rows} sched={sched} now={nowMin} info={info} onOpen={(workId) => setOpenTask({ workId })} onMove={shiftBlock} onResize={resizeBlock} mark={markOf} />
            <FocusAround rows={rows} now={nowMin} focus={focusRow} name={rowName} color={rowColor} onOpen={(workId) => setOpenTask({ workId })} />
          </section>
        )}
        {popover}
        {askDialog}
        {!blockTime && ownTime.dialog}
      </div>
    );

  // room for the floating time-range sidebar, only when it floats (in the Selection view it needs none)
  const docked = !!slot && slot.date === date && !inSelection;
  return (
    <div className={cn("mx-auto flex w-full max-w-3xl flex-col gap-4 p-3 @xl:p-4", docked && "pb-[57vh] sm:mr-auto sm:ml-[29.5rem] sm:w-auto sm:max-w-4xl sm:pb-4 lg:w-auto")} data-testid="today-view">
      {header}

      {/* a slot: choose a range of the day and change what's in it (the blocks light up in place; what to do with it opens on the left) */}
      <div className="-mb-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {slotShown ? (
          <span className="text-sky-200">
            <span className="font-medium tabular-nums">
              {toClock(slot.start)}–{toClock(slot.end)}
            </span>{" "}
            selected · tick more blocks to grow it, an end block to shrink it
            <Button size="xs" variant="ghost" className="ml-1" onClick={() => setSlot(null)}>
              Clear selection
            </Button>
          </span>
        ) : (
          <>
            {o.rows.length > 0 && <span className="text-muted-foreground/70">Tick a block&apos;s box (on hover) to choose a time range, or</span>}
            <Button size="xs" variant="ghost" className="text-sky-200" onClick={newRange} title="Choose a time range by typing its start and end (command: New time range)">
              <Plus /> New time range
            </Button>
          </>
        )}
      </div>
      {find.bar}
      {slot && slot.date === date && (
        <InSelection owner="time-range">
        <aside
          data-area={inSelection ? undefined : "Time range"}
          className={inSelection ? "flex h-full flex-col p-3" : "fixed inset-x-2 bottom-2 z-20 flex max-h-[55vh] flex-col rounded-lg border border-sky-500/40 bg-popover p-3 shadow-xl sm:inset-x-auto sm:top-20 sm:bottom-4 sm:left-4 sm:max-h-none sm:w-[28rem]"}
          aria-label="Time range sidebar"
          data-slot-sheet
        >
        <SlotBar
          key={slot.id}
          docked
          inputs={inputs}
          sched={sched}
          log={log}
          update={update}
          range={slot}
          onRange={setSlot}
          onClose={() => {
            setSlot(null);
          }}
          also={slotAlso}
          onOpenTask={(workId) => setOpenTask({ workId })}
          onApplied={slotApplied}
          undo={undo}
          canUndo={canUndo}
        />
        </aside>
        </InSelection>
      )}

      {/* 1. the timeline: every block, then the day at a glance */}
      <ol
        ref={agenda}
        className="flex flex-col gap-1"
        aria-label="Agenda"
        data-keylist
        onMouseDownCapture={shiftClick}
        onClickCapture={shiftClick}
        onKeyDown={(e) => {
          // a time range by keys: from the row the cursor is on, grown or shrunk row by row; Esc drops it
          if (extendRange(e)) return;
          const a = actionOf(e.nativeEvent, "grid");
          if (a !== "grid-move-up" && a !== "grid-move-down") return;
          const key = (e.target as HTMLElement).closest<HTMLElement>("[data-block]")?.dataset.block;
          const r = key ? sessions.find((x) => `${x.workId}|${x.start}` === key) : undefined;
          if (!r || r.status) return;
          e.preventDefault();
          e.stopPropagation();
          shiftBlock(r, r.start + (a === "grid-move-up" ? -15 : 15));
          // focus follows the block to its new place once the day is drawn again
          const next = `${r.workId}|${Math.max(0, r.start + (a === "grid-move-up" ? -15 : 15))}`;
          setTimeout(() => document.querySelector<HTMLElement>(`[data-block="${CSS.escape(next)}"] button`)?.focus(), 400);
        }}
      >
        {hiddenBefore > 0 && (
          <li>
            <button type="button" onClick={() => setShowAll((v) => ({ ...v, before: true }))} className="w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground">
              Show {hiddenBefore} earlier
            </button>
          </li>
        )}
        {rows.map((r, i) =>
          !visible(i) ? null : inSlot(r) ? (
            <div key={`sel-${r.kind}-${r.start}-${i}`} data-slot-selected className="relative scroll-mt-24 rounded-md ring-2 ring-sky-400/80">
              {renderRow(r, i, i === nowIndex)}
              <span className="pointer-events-none absolute inset-0 rounded-md bg-sky-400/10" />
            </div>
          ) : (
            renderRow(r, i, i === nowIndex)
          ),
        )}
        {find.query && !rows.some(found) && <li className="text-sm text-muted-foreground">Nothing here matches “{find.query}”.</li>}
        {isToday && nowIndex === -1 && !find.query && rows.length > 0 && <NowLine now={nowMin} onFromNow={slotShown ? undefined : fromNow} />}
        {hiddenAfter > 0 && (
          <li>
            <button type="button" onClick={() => setShowAll((v) => ({ ...v, after: true }))} className="w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground">
              Show {hiddenAfter} later
            </button>
          </li>
        )}
        {showAll.before && !find.query && isToday && hiddenBefore === 0 && rows.slice(0, split).some((_, i) => !keep.has(i)) && (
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
                {current.kind === "session" && !current.status && (
                  <Button size="xs" variant="ghost" className="ml-1" title="Pomodoro for this: focus and rest until the block ends" onClick={() => runCommand("pomodoro-now")}>
                    <Timer /> Pomodoro
                  </Button>
                )}
              </span>
            )}
            {next && (
              <span>
                <span className="text-xs font-medium text-muted-foreground uppercase">Next</span> {rowName(next)} <span className="text-xs text-muted-foreground">at {toClock(next.start)}</span>
              </span>
            )}
          </div>
        )}
        <DayStrip inputs={inputs} rows={rows} sched={sched} now={isToday ? nowMin : null} info={info} onOpen={(workId) => setOpenTask({ workId })} onMove={shiftBlock} onResize={resizeBlock} mark={markOf} />
      </section>


      {/* 2. reminders and markers to see and tick */}
      <Checklist date={date} inputs={inputs} log={log} record={record} onOpen={(workId) => setOpenTask({ workId })} />

      {/* 3. tasks whose day or time is yours to pick */}
      {isToday && <PickDayCard inputs={inputs} update={update} today={realToday} done={(id) => view.done.has(id)} onOpen={(workId) => setOpenTask({ workId })} />}

      {/* undecided tasks wait in the inbox: a quiet reminder (the user, 22 Dec 2026) */}
      {isToday && inboxed > 0 && (
        <button type="button" data-testid="inbox-note" onClick={() => runCommand("review-inbox")} title="Plan them, put them in the backlog or drop them, in Review" className="flex items-center gap-2 self-start text-xs text-muted-foreground hover:text-foreground hover:underline">
          <Inbox className="size-3.5" /> {inboxed} {inboxed === 1 ? "task" : "tasks"} in the inbox to decide on
        </button>
      )}

      {/* blocks skipped: where they went */}
      {o.skipped.length > 0 && (
        <section className="flex flex-col gap-1 text-sm text-muted-foreground" aria-label="Skipped">
          <h3 className="text-xs font-medium tracking-wide uppercase">Skipped</h3>
          {o.skipped.map((x) => (
            <span key={`${x.workId}-${x.start}`} className="flex flex-wrap items-center gap-2">
              <CircleSlash className="size-3.5 shrink-0" />
              <TaskName info={info(x.workId, x.name)} onOpen={() => setOpenTask({ workId: x.workId })} className="flex-none" />
              <span className="text-xs tabular-nums">
                was {rangeLabel(x.start, x.end)} · {view.done.has(x.workId) ? "finished since" : x.next ? `next ${x.next.date === date ? (isToday ? "today" : "that day") : formatShort(x.next.date)} ${toClock(x.next.start)}` : "not planned again"}
              </span>
              <Button size="xs" variant="ghost" title="Take the skip back: it may be planned there again" onClick={() => undoCheckin(x.workId, x.start)}>
                <Undo2 /> Undo
              </Button>
            </span>
          ))}
        </section>
      )}

      {/* 4. what's done today; time on something the plan didn't have is logged here (command: Log time on something else) */}
      {(o.finishedToday.length > 0 || o.early.length > 0 || sessions.some((s) => s.status === "done" || s.status === "partial") || o.rows.some((r) => r.kind === "logged")) && (
        <section className="flex flex-col gap-1 text-sm" aria-label="Completed">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Completed</h3>
          {o.finishedToday.map((t) => (
            <span key={t.workId} className="flex items-center gap-2">
              <Flag className="size-3.5 shrink-0 text-emerald-300" />
              <TaskName info={info(t.workId, t.name)} onOpen={() => setOpenTask({ workId: t.workId })} className="flex-none" />
              <span className="text-xs text-muted-foreground">finished · {fmtH(t.logged)} in all</span>
            </span>
          ))}
          {o.early.map((e) => (
            <span key={`early-${e.workId}-${e.block}`} className="flex items-center gap-2 text-muted-foreground">
              <Check className="size-3.5 shrink-0 text-emerald-300" />
              <TaskName info={info(e.workId, e.name)} onOpen={() => setOpenTask({ workId: e.workId })} done className="flex-none" />
              <span className="text-xs tabular-nums">{fmtH(e.hours)}</span>
              <span className="text-xs" title="Ticked before its block was over: the time counts, and the block's time went to other work">
                {e.outcome === "partial" ? "partly, " : ""}ticked early (was {e.block})
              </span>
              <Button size="xs" variant="ghost" title="Take the check-in back" onClick={() => undoCheckin(e.workId, toMinutes(e.block))}>
                <Undo2 /> Undo
              </Button>
            </span>
          ))}
          {o.rows
            .filter((r) => (r.kind === "session" && (r.status === "done" || r.status === "partial")) || r.kind === "logged")
            .map((r, i) => (
              <span key={i} className="flex items-center gap-2 text-muted-foreground">
                <Check className="size-3.5 shrink-0 text-emerald-300" />
                {r.kind === "event" ? rowName(r) : <TaskName info={info(r.workId, rowName(r))} onOpen={() => setOpenTask({ workId: r.workId })} done className="flex-none" />}
                <span className="text-xs tabular-nums">{fmtH(r.kind === "logged" ? r.hours : r.kind === "session" ? (r.logged ?? 0) : 0)}</span>
              </span>
            ))}
        </section>
      )}

      {logging && <LogTime sched={sched} inputs={inputs} now={isToday ? nowMin : 12 * 60} onCancel={() => setLogging(false)} onLog={(workId, start, hours) => (checkin(workId, start, hours, "done"), setLogging(false))} />}

      {/* 5. how earlier days went: what wasn't done, as each day's result (today: every earlier day still to settle; a past day: its own) */}
      {(() => {
        const results = dayResults(inputs, sched, log, realToday).filter((r) => (date === realToday ? true : r.date === date));
        return date <= realToday && results.length > 0 ? <DayResults results={results} info={info} record={record} onReplan={replanNow} onOpen={(workId) => setOpenTask({ workId })} /> : null;
      })()}


      {/* 6. what needs a decision: the day drifting, missed and overdue work, used-up estimates; re-plan */}
      {o.behind && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100" role="status">
          <AlertTriangle className="size-4 shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1 basis-[calc(100%-2rem)] @xl:basis-auto">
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
      {isToday && (
        <CatchUp
          inputs={inputs}
          sched={sched}
          log={log}
          today={realToday}
          now={nowMin}
          rows={o.rows}
          info={info}
          update={update}
          onDone={finish}
          onOpen={(workId) => setOpenTask({ workId })}
          onRemove={removeTask}
          onPickMore={(start, end) => {
            setSlot({ id: uid(), date: realToday, start, end });
          }}
          onDo={(workId, start, hours) => {
            update((d) => fixBlock(d, sched, { workId, date: realToday, start: toClock(start), hours }, realToday));
            resolve();
          }}
        />
      )}
      {o.overrun.map((t) => (
        <Overrun key={t.workId} task={t} inputs={inputs} update={update} onDone={() => finish(t.workId)} />
      ))}
      {isToday && !o.behind && (
        <Button size="sm" variant="outline" className="self-start" onClick={replanNow} title="Keep what's checked in, plan the rest of today from now on, and leave accepted blocks where they are">
          <RefreshCw /> Re-plan from now
        </Button>
      )}

      {/* a better fit for today, when the plan asks before changing it (modifiers.today: ask) */}
      {isToday && sched && <Refit key={date} sched={sched} date={date} onAccept={(s) => record([acceptEntry(s, date)])} />}

      {/* 7. the accepted plan: Accept itself is in the status bar (and Review); here, what moved since */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        {/* no Selection view (a view alone): Accept stays here */}
        {!onOpenTask && sched && (changes.length > 0 || !view.accepted) && (
          <Button size="sm" onClick={() => record([acceptEntry(sched, date)])} title="Keep this plan: later re-plans move as little of it as they can">
            <Check /> {view.accepted ? "Accept changes" : "Accept this plan"}
          </Button>
        )}
        {view.accepted && changes.length === 0 && <span className="text-xs text-muted-foreground">Plan accepted; nothing has moved since.</span>}
        {isToday && <TodayChanges inputs={inputs} update={update} />}
      </div>
      {/* the day's time ranges and what moved since the plan was accepted: a list to open, out of the timeline */}
      {(ranges > 0 || changes.length > 0) && (
        <details className="group/more text-xs text-muted-foreground" data-testid="today-more">
          <summary className="cursor-pointer rounded select-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400">
            {[ranges > 0 && `${ranges} time ${ranges === 1 ? "range" : "ranges"}`, changes.length > 0 && `${changes.length} changed since you accepted`].filter(Boolean).join(" · ")}
          </summary>
          <div className="mt-1.5 flex flex-col gap-1.5">
            <SlotChips inputs={inputs} sched={sched} date={date} update={update} onEdit={(r) => setSlot(r)} also={slotAlso} onApplied={slotApplied} />
            {changes.length > 0 && (
              <ul className="flex flex-col gap-0.5" aria-label="Changes since accepted">
                <li className="font-medium">Changed since you accepted the plan:</li>
                {changes.slice(0, 8).map((c) => (
                  <li key={c.workId}>
                    {inputs.work.find((w) => w.id === c.workId)?.name ?? c.name}:{" "}
                    {[...c.less.map((x) => `−${fmtH(x.hours)} ${changeDates(x)}`), ...c.more.map((x) => `+${fmtH(x.hours)} ${changeDates(x)}`)].join(", ")}
                  </li>
                ))}
                {changes.length > 8 && <li>and {changes.length - 8} more</li>}
              </ul>
            )}
          </div>
        </details>
      )}

      {openedEvent && (
        <InSelection owner="event">
          <EventDetail
            row={openedEvent}
            date={date}
            color={rowColor(openedEvent)}
            events={inputs.events}
            onEvent={eventActions(openedEvent)}
            onEdit={onSource ? () => onSource({ kind: "event", eventId: openedEvent.event.eventId, date }) : undefined}
            onClose={() => {
              setEventKey(null);
              releaseSelection("event");
            }}
          />
        </InSelection>
      )}

      {popover}
      {askDialog}
    </div>
  );
}


/**
 * Focus's picture of now (as Peek today): the one before (faded), what's on now (a task or an event: class,
 * a commute), and the next few, each with its time; the task Focus is on is marked. Ticked blocks go.
 */
function FocusAround({ rows, now, focus, name, color, onOpen }: { rows: AgendaRow[]; now: number; focus: AgendaRow | undefined; name: (r: Exclude<AgendaRow, { kind: "logged" }>) => string; color: (r: Exclude<AgendaRow, { kind: "logged" }>) => string; onOpen: (workId: string) => void }) {
  const live = rows.filter((r): r is Exclude<AgendaRow, { kind: "logged" }> => r.kind !== "logged" && !(r.kind === "session" && r.status));
  const after = live.filter((r) => r.end > now);
  const before = [...live.filter((r) => r.end <= now)].pop();
  const shown = [...(before ? [before] : []), ...after.slice(0, 4)];
  if (!shown.length) return null;
  // where the list keys come in from the card above: what's on now, else the task Focus is on
  const start = shown.find((r) => r.start <= now && now < r.end) ?? focus;
  return (
    <ol className="flex flex-col" aria-label="Before, now and next" data-keylist>
      {shown.map((r) => {
        const on = r.start <= now && now < r.end;
        const past = r.end <= now;
        const tag = past ? "before" : on ? `now · ${fmtMin(endOf(r) - now)} left` : `in ${fmtMin(r.start - now)}`;
        const isFocus = r === focus;
        const body = (
          <>
            <span className="w-[6.5rem] flex-none text-xs text-muted-foreground tabular-nums">{rangeLabel(r.start, r.end)}</span>
            <span className="inline-block size-2 flex-none rounded-full" style={{ background: color(r) }} />
            <span className={cn("min-w-0 flex-1 truncate", r.kind === "event" && "text-muted-foreground")}>
              {name(r)}
              {r.kind === "event" && r.event.category && <span className="ml-1.5 text-[11px] text-muted-foreground/70">{r.event.category}</span>}
            </span>
            {isFocus && <span className="text-[10px] tracking-wide text-sky-300 uppercase">focus</span>}
            <span className={cn("text-[10px] tracking-wide uppercase tabular-nums", on ? "text-emerald-300" : "text-muted-foreground")}>{tag}</span>
          </>
        );
        const cls = cn("flex w-full items-center gap-2 rounded border-l-2 px-2 py-1 text-left text-sm", on ? "border-emerald-400 bg-emerald-400/5" : isFocus ? "border-sky-400/70" : "border-transparent", past && "opacity-60");
        return (
          <li key={`${r.kind}-${r.start}-${r.end}-${r.kind === "event" ? r.event.title : r.workId}`} data-keylist-start={r === start || undefined}>
            {r.kind === "session" ? (
              <button type="button" onClick={() => onOpen(r.workId)} className={cn(cls, "hover:bg-muted/40")} title="Open the task">
                {body}
              </button>
            ) : (
              // an event: no action, but a stop for the list keys, so every item of the day is reached
              <div className={cn(cls, "outline-none focus-visible:ring-1 focus-visible:ring-ring")} tabIndex={0} aria-label={`${name(r)}, ${rangeLabel(r.start, r.end)}`}>
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}


/** When a row ends; for an event that goes on past midnight, when all of it does. */
const endOf = (r: AgendaRow) => (r.kind === "event" ? wholeEnd(r.event) : r.end);

/** A row of today's timeline against now: "28m left" on what's on, "in 1h05" ahead, nothing once past or checked in. */
function Countdown({ row, now }: { row: AgendaRow; now: number }) {
  if (row.kind === "logged" || (row.kind === "session" && row.status)) return null;
  if (row.now) return <span className="text-[10px] font-medium tracking-wide text-emerald-300 uppercase tabular-nums">{fmtMin(endOf(row) - now)} left</span>;
  if (row.start > now) return <span className="text-[10px] tracking-wide text-muted-foreground uppercase tabular-nums">in {fmtMin(row.start - now)}</span>;
  return null;
}

/**
 * Focus: only the task to do now (the block on now, or the next one not
 * checked in), how long is left in it, and how much the task still needs
 * before its deadline.
 */
function FocusCard(p: {
  row: Extract<AgendaRow, { kind: "session" }> | undefined;
  /** an event on now (the task is next): shown first, with its time left */
  onNow?: { name: string; category?: string; color: string; start: number; end: number };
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
  if (!p.isToday) return <p className="py-10 text-center text-sm text-muted-foreground">Focus shows the task to do now; today is outside the plan&apos;s days.</p>;
  const ev = p.onNow;
  const nowLine = ev && (
    <div className="flex flex-col gap-1 border-b border-border/60 pb-4" aria-label="On now">
      <span className="text-xs font-medium tracking-wide text-emerald-300 uppercase tabular-nums">Now · {fmtMin(ev.end - p.now)} left</span>
      <span className="flex items-center gap-3">
        <span className="inline-block size-3 shrink-0 rounded-full" style={{ background: ev.color }} />
        <span className="text-xl leading-tight font-semibold break-words">
          {ev.name}
          {ev.category && <span className="ml-2 text-sm font-normal text-muted-foreground">{ev.category}</span>}
        </span>
      </span>
      <span className="text-sm text-muted-foreground tabular-nums">{rangeLabel(ev.start, ev.end)}</span>
    </div>
  );
  if (!p.row)
    return nowLine ? (
      <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-5 @xl:p-8" aria-label="Focus">
        {nowLine}
        <p className="text-sm text-muted-foreground">Nothing left to do today after it: everything planned is checked in.</p>
      </section>
    ) : (
      <p className="py-10 text-center text-sm text-muted-foreground">Nothing left to do today: everything planned is checked in.</p>
    );
  const r = p.row;
  const onNow = r.now;
  const late = r.past;
  const t = p.task;
  const beforeDeadline = t?.deadline ? !duePassed(t.deadline, t.deadlineTime, p.today, p.now) : true;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 p-5 @xl:p-8" aria-label="Focus">
      {nowLine}
      <span className={cn("text-xs font-medium tracking-wide uppercase", onNow ? "text-emerald-300" : late ? "text-amber-300" : ev ? "text-sky-300" : "text-muted-foreground")}>
        {onNow ? `Now · ${fmtMin(r.end - p.now)} left` : late ? `Still open: was planned ${rangeLabel(r.start, r.end)}` : `Next${ev ? " task" : ""}, at ${toClock(r.start)} · in ${fmtMin(r.start - p.now)}`}
      </span>
      <button type="button" onClick={p.onDetails} className="flex items-start gap-3 text-left" title="Details">
        <span className="mt-2 inline-block size-3.5 shrink-0 rounded-full" style={{ background: p.color }} />
        <span className="text-2xl leading-tight font-semibold break-words @xl:text-3xl">
          {p.project && <span className="mr-2 rounded bg-muted px-1.5 py-0.5 align-middle text-xs font-medium text-muted-foreground">{p.project}</span>}
          {p.name}
        </span>
      </button>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground tabular-nums">
        <span>
          {rangeLabel(r.start, r.end)} ·{" "}
          {onNow ? `${fmtMin(r.end - p.now)} left in this block` : late ? `${fmtH((r.end - r.start) / 60)} block; tick it, or skip it: its time goes to later` : `${fmtH((r.end - r.start) / 60)} block, starts in ${fmtMin(r.start - p.now)}`}
        </span>
        {t && t.estimate !== null && beforeDeadline && (
          <span>
            {t.left! > 0 ? `${fmtH(t.left!)} left to complete` : "estimate used up"}
            {t.deadline ? ` · due ${withTime(formatShort(t.deadline), t.deadlineTime)}` : ""}
          </span>
        )}
        {t && t.deadline && !beforeDeadline && <span className="text-amber-300">past its deadline ({withTime(formatShort(t.deadline), t.deadlineTime)})</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={p.onDone}>
          <Check /> Done
        </Button>
        <Button variant="outline" onClick={p.onPartial}>
          ½ Partly
        </Button>
        <Button variant="outline" onClick={p.onSkip} title={SKIP_TITLE}>
          <CircleSlash /> Skip
        </Button>
        <Button variant="outline" onClick={() => runCommand("pomodoro-now")} title="Focus and rest through this block">
          <Timer /> Pomodoro for this
        </Button>
        <Button variant="ghost" onClick={p.onFinish} title="The whole task is finished">
          <Flag /> Finish the task
        </Button>
      </div>
    </section>
  );
}


/**
 * The day as one bar: events, blocks (faded once checked in), and a line at
 * now. Hour lines under it; hovering finds the nearest block and says what
 * and when; clicking a task's block opens it. The agenda above is the same
 * day as a list, so nothing here is only readable by hovering.
 */
function DayStrip({ inputs, rows, sched, now, info, onOpen, onMove, onResize, mark }: { inputs: PlanInput; rows: AgendaRow[]; sched: Schedule | null; now: number | null; info: (id: string, fallbackName?: string) => TaskInfo; onOpen: (workId: string) => void; onMove?: (r: Extract<AgendaRow, { kind: "session" }>, start: number) => void; onResize?: (r: Extract<AgendaRow, { kind: "session" }>, end: number) => void; /** every block of something is shown (block-marks.ts) */ mark?: (r: AgendaRow) => "on" | "off" | "source" | undefined }) {
  const [hover, setHover] = useState<number | null>(null);
  // a block being dragged: which, where it was grabbed (minutes into it), where the pointer went down, and where it is now
  const [drag, setDrag] = useState<{ i: number; grab: number; x0: number; start: number; moved: boolean; end?: number } | null>(null);
  // the pointer is on a block's right edge: dragging there changes its length
  const [edge, setEdge] = useState(false);
  // after a drop, the blocks the re-plan moved light up for a moment
  const before = useRef<AgendaRow[] | null>(null);
  // the click that ends a drag opens nothing
  const dropped = useRef(false);
  const [lit, setLit] = useState<Set<string>>(new Set());
  const keyOf = (r: AgendaRow) => `${r.kind}|${r.kind === "event" ? r.event.title : r.workId}|${r.start}|${r.end}`;
  useEffect(() => {
    const was = before.current;
    if (!was || was === rows) return;
    before.current = null;
    const old = new Set(was.map(keyOf));
    const moved = new Set(rows.filter((r) => r.kind === "session" && !old.has(keyOf(r))).map(keyOf));
    if (!moved.size) return;
    setLit(moved);
    const t = setTimeout(() => setLit(new Set()), 1500);
    return () => clearTimeout(t);
  }, [rows]);
  if (rows.length === 0) return null;
  // where blocks can be dragged: room around the day (an hour before, two after) to drag them into
  const pad = onMove ? [60, 120] : [0, 0];
  const from = Math.max(0, Math.floor(Math.min(...rows.map((r) => r.start), now ?? 24 * 60) / 60) * 60 - pad[0]);
  const to = Math.min(24 * 60, Math.ceil(Math.max(...rows.map((r) => r.end), now ?? 0) / 60) * 60 + pad[1]);
  const span = Math.max(60, to - from);
  const pct = (m: number) => ((m - from) / span) * 100;
  // hour lines every hour; labels every 1, 2 or 3 hours so they never crowd
  const every = span <= 6 * 60 ? 1 : span <= 12 * 60 ? 2 : 3;
  const hours = Array.from({ length: span / 60 + 1 }, (_, i) => from + i * 60);
  const label = (r: AgendaRow) => {
    if (r.kind === "event") return { name: r.event.title, what: r.event.category || "event" };
    const t = info(r.workId, r.kind === "session" ? sched!.buckets[r.bucketIndex].name : r.name);
    const name = `${t.project ? `${t.project} · ` : ""}${t.base}${t.tag ? ` ↻ ${t.tag}` : ""}`;
    if (r.kind === "logged") return { name, what: "logged, not planned here" };
    return { name, what: r.status === "done" ? "done" : r.status === "partial" ? `partly done${r.logged ? ` (${fmtH(r.logged)})` : ""}` : r.status === "skipped" ? "skipped" : r.pinned ? "fixed" : "planned" };
  };
  const workOf = (r: AgendaRow) => (r.kind === "event" ? null : r.workId);
  // the pointer only has to be closest to a block, not on it (15m blocks are a few pixels wide)
  const nearest = (m: number) => {
    let best: number | null = null;
    let dist = 20; // minutes
    rows.forEach((r, i) => {
      const d = m < r.start ? r.start - m : m > r.end ? m - r.end : 0;
      // inside a block beats an event it sits on
      if (d < dist || (d === 0 && dist === 0 && r.kind !== "event")) {
        dist = d;
        best = i;
      }
    });
    return best;
  };
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return from + ((e.clientX - box.left) / box.width) * span;
  };
  /** on the right edge of a block that can change (a third of a short one at most) */
  const onEdge = (e: React.PointerEvent<HTMLDivElement>, r: AgendaRow | null) => {
    if (!onResize || !canMove(r)) return false;
    const px = ((r.end - at(e)) / span) * e.currentTarget.getBoundingClientRect().width;
    return px > -4 && px < Math.min(6, (((r.end - r.start) / span) * e.currentTarget.getBoundingClientRect().width) / 3);
  };
  const h = drag ? rows[drag.i] : hover !== null ? rows[hover] : null;
  const hl = h ? label(h) : null;
  const canMove = (r: AgendaRow | null): r is Extract<AgendaRow, { kind: "session" }> => !!onMove && r?.kind === "session" && !r.status;
  const ghost = drag && drag.moved ? drag.end !== undefined ? { start: drag.start, end: drag.end } : { start: drag.start, end: drag.start + (rows[drag.i].end - rows[drag.i].start) } : null;
  const kinds = new Set(rows.map((r) => (r.kind === "event" ? "event" : (r.kind === "session" && r.status) || r.kind === "logged" ? "checked" : "task")));
  // work during an event or a commute: the event in the top half, the work in the bottom half, both at once
  const hosts = duringHosts(rows);
  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        {/* tooltip: the time leads, the name follows */}
        {h && hl && (
          <div
            className={cn(
              "pointer-events-none absolute bottom-full z-10 mb-1.5 flex w-max max-w-72 flex-col gap-0.5 rounded-md border border-border bg-popover px-2 py-1 text-xs shadow-md",
              // near an end it lines up with that end, so it stays inside the card
              pct((h.start + h.end) / 2) > 25 && pct((h.start + h.end) / 2) < 75 && "-translate-x-1/2",
            )}
            style={pct((h.start + h.end) / 2) >= 75 ? { right: 0 } : { left: pct((h.start + h.end) / 2) <= 25 ? 0 : `${pct((h.start + h.end) / 2)}%` }}
          >
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: h.kind === "event" ? eventColor(inputs, h.event) : h.kind === "session" ? sched!.buckets[h.bucketIndex].color : h.color }} />
              <span className="font-semibold tabular-nums">
                {ghost ? `${toClock(ghost.start)}–${toClock(ghost.end)}` : `${toClock(h.start)}–${toClock(h.end)}`}
              </span>
              <span className="text-muted-foreground tabular-nums">{fmtH(((ghost ?? h).end - (ghost ?? h).start) / 60)}</span>
            </span>
            <span className="break-words text-muted-foreground">
              {hl.name} · {hl.what}
              {workOf(h) && " · click to open"}
            </span>
          </div>
        )}
        <div
          className={cn("relative h-5 touch-none overflow-hidden rounded bg-muted/30", drag?.end !== undefined || (edge && !drag) ? "cursor-ew-resize" : drag?.moved ? "cursor-grabbing" : h && canMove(h) ? "cursor-grab" : h && workOf(h) && "cursor-pointer")}
          aria-hidden
          onPointerDown={(e) => {
            const i = nearest(at(e));
            const r = i === null ? null : rows[i];
            if (i === null || !canMove(r)) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ i, grab: at(e) - r.start, x0: e.clientX, start: r.start, moved: false, ...(onEdge(e, r) && { end: r.end }) });
          }}
          onPointerMove={(e) => {
            if (!drag) {
              const i = nearest(at(e));
              setEdge(onEdge(e, i === null ? null : rows[i]));
              return setHover(i);
            }
            const r = rows[drag.i];
            const len = r.end - r.start;
            // a few pixels before it counts as a drag (a click still opens the task); snapped to 15 minutes, inside the bar
            const moved = drag.moved || Math.abs(e.clientX - drag.x0) > 4;
            if (drag.end !== undefined) {
              const end = Math.max(r.start + 15, Math.min(to, Math.round(at(e) / 15) * 15));
              if (moved !== drag.moved || end !== drag.end) setDrag({ ...drag, moved, end });
              return;
            }
            const start = Math.max(from, Math.min(to - len, Math.round((at(e) - drag.grab) / 15) * 15));
            if (moved !== drag.moved || start !== drag.start) setDrag({ ...drag, moved, start });
          }}
          onPointerUp={() => {
            if (!drag) return;
            const r = rows[drag.i];
            setDrag(null);
            if (!drag.moved) return;
            dropped.current = true;
            if (drag.end !== undefined) {
              if (drag.end !== r.end && canMove(r)) {
                before.current = rows;
                onResize!(r, drag.end);
              }
            } else if (drag.start !== r.start && canMove(r)) {
              before.current = rows;
              onMove!(r, drag.start);
            }
          }}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={(e) => e.key === "Escape" && setDrag(null)}
          onPointerLeave={() => !drag && setHover(null)}
          onClick={() => {
            if (dropped.current) return void (dropped.current = false);
            const id = h && workOf(h);
            if (id) onOpen(id);
          }}
        >
          {hours.slice(1, -1).map((m) => (
            <div key={m} className="absolute inset-y-0 w-px bg-border/40" style={{ left: `${pct(m)}%` }} />
          ))}
          {rows.map((r, i) => {
            const color = r.kind === "event" ? eventColor(inputs, r.event) : r.kind === "session" ? sched!.buckets[r.bucketIndex].color : r.color;
            const checked = r.kind === "logged" || (r.kind === "session" && !!r.status);
            return (
              <div
                key={i}
                className={cn(
                  "absolute rounded-sm transition-opacity",
                  // events: a thinner band, so a task's block reads apart from them by shape, not only by fading
                  hosts.includes(i) ? "top-0.5 bottom-1/2 opacity-60" : hosts[i] !== null ? "top-1/2 bottom-0.5" : r.kind === "event" ? "inset-y-1.5 opacity-50" : "inset-y-0.5",
                  checked && "opacity-40",
                  mark?.(r) === "on" && MARKED_INSIDE,
                  mark?.(r) === "off" && FADED,
                  hover === i && !drag && "opacity-100 ring-1 ring-foreground/70",
                  drag?.moved && drag.i === i && "opacity-30",
                  lit.has(keyOf(r)) && "opacity-100 ring-2 ring-sky-300",
                )}
                // a 2px gap in the surface color between touching blocks
                style={{ left: `calc(${pct(r.start)}% + 1px)`, width: `max(2px, calc(${((r.end - r.start) / span) * 100}% - 2px))`, background: color }}
              />
            );
          })}
          {/* the block being dragged, where it would go */}
          {ghost && (
            <div
              className="absolute inset-y-0 rounded-sm ring-2 ring-foreground/80"
              style={{ left: `calc(${pct(ghost.start)}% + 1px)`, width: `max(2px, calc(${((ghost.end - ghost.start) / span) * 100}% - 2px))`, background: sched!.buckets[(rows[drag!.i] as Extract<AgendaRow, { kind: "session" }>).bucketIndex].color }}
            />
          )}
          {/* a fixed block (dragged there, or Time…): a small mark on top */}
          {rows.map((r, i) => r.kind === "session" && r.pinned && !r.status ? <span key={`pin-${i}`} className="absolute top-0 size-1 -translate-x-1/2 rounded-full bg-foreground" style={{ left: `${pct((r.start + r.end) / 2)}%` }} /> : null)}
          {now !== null && now >= from && now <= to && <div className="absolute inset-y-0 w-0.5 bg-red-400" style={{ left: `${pct(now)}%` }} />}
        </div>
      </div>
      {/* hour labels, sized into the strip's own height (no clipping, no inner scroll) */}
      <div className="relative h-3 text-[10px] text-muted-foreground tabular-nums" aria-hidden>
        {hours
          .filter((m, i) => i % every === 0 || m === to)
          .filter((m, i, xs) => m !== to || i === 0 || (m - xs[i - 1]) / 60 >= every)
          .map((m) => (
            <span key={m} className={cn("absolute", m === from ? "left-0" : m === to ? "right-0" : "-translate-x-1/2")} style={m === from || m === to ? undefined : { left: `${pct(m)}%` }}>
              {toClock(m)}
            </span>
          ))}
      </div>
      {/* legend: what the shapes and shades mean (colors are the tasks' own, named in the agenda above) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground" aria-hidden>
        {kinds.has("task") && (
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-3 rounded-sm bg-muted-foreground" /> task
          </span>
        )}
        {kinds.has("checked") && (
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-3 rounded-sm bg-muted-foreground opacity-40" /> checked in
          </span>
        )}
        {kinds.has("event") && (
          <span className="flex items-center gap-1">
            <span className="h-1 w-3 rounded-sm bg-muted-foreground opacity-50" /> event
          </span>
        )}
        {now !== null && now >= from && now <= to && (
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-0.5 bg-red-400" /> now {toClock(now)}
          </span>
        )}
        <span className="ml-auto hidden @xl:inline">hover for details · click a task to open it{onMove ? " · drag it to move it, its right edge to change its length" : ""}</span>
      </div>
    </div>
  );
}

/** The line at now; "from now" beside it starts the time range here (as on the next event's row; command "Time range from now"). */
function NowLine({ now, onFromNow }: { now: number; onFromNow?: () => void }) {
  return (
    // aside: the list keys go past it, from block to block ("Time range from now" is a command too)
    <li data-keylist-aside className="group/now flex items-center gap-2 text-[10px] font-medium text-red-300" aria-label="Now">
      <span className="tabular-nums">{toClock(now)}</span>
      <span className="h-px flex-1 bg-red-400/60" />
      now
      {onFromNow && (
        <button
          type="button"
          onClick={onFromNow}
          title="Choose a time range from now until the next event (or two hours)"
          className="rounded-sm border border-sky-500/40 bg-background px-1 leading-4 whitespace-nowrap text-sky-200 hover:bg-sky-500/15"
        >
          from now
        </button>
      )}
    </li>
  );
}

/** check-in buttons: finger-sized on a phone (36px), compact on a desktop */
const TOUCH = "size-9 sm:size-6";

function taskLine(t: TaskProgress | undefined): string {
  if (!t) return "";
  if (t.doneOn) return `finished · ${fmtH(t.logged)} in all`;
  if (t.estimate === null) return t.logged > 0 ? `${fmtH(t.logged)} so far` : "";
  return `${fmtH(t.logged)} of ${fmtH(t.estimate)} · ${t.left! > 0 ? `${fmtH(t.left!)} left` : "estimate used up"}${t.deadline ? ` · due ${withTime(formatShort(t.deadline), t.deadlineTime)}` : ""}`;
}

/**
 * Under an event you work during: two lanes over its time, the event on top and the work below,
 * so it reads as both at once rather than one after the other.
 */
function Alongside({ row, color, blocks }: { row: { start: number; end: number }; color: string; blocks: { start: number; end: number; color: string; name: string }[] }) {
  // over the event and its blocks together (a block may start before it)
  const from = Math.min(row.start, ...blocks.map((b) => b.start));
  const to = Math.max(row.end, ...blocks.map((b) => b.end));
  const span = Math.max(1, to - from);
  const pct = (m: number) => `${((m - from) / span) * 100}%`;
  const width = (a: number, b: number) => `${Math.max(1.5, ((b - a) / span) * 100)}%`;
  return (
    <div className="flex basis-full items-center gap-2 pl-26 text-[10px] text-muted-foreground" aria-label={`At the same time: ${blocks.map((b) => `${b.name} ${toClock(b.start)}–${toClock(b.end)}`).join(", ")}`}>
      <div className="relative h-4 min-w-24 flex-1" aria-hidden>
        <div className="absolute top-0.5 h-1.5 rounded-sm opacity-60" style={{ left: pct(row.start), width: width(row.start, row.end), background: color }} />
        {blocks.map((b, i) => (
          <div key={i} className="absolute bottom-0.5 h-1.5 rounded-sm" style={{ left: pct(b.start), width: width(b.start, b.end), background: b.color }} title={b.name} />
        ))}
      </div>
      <span className="flex shrink-0 items-center gap-1 text-emerald-300">
        <Layers className="size-3" aria-hidden />
        {blocks.length === 1 ? "1 block" : `${blocks.length} blocks`} at the same time
      </span>
    </div>
  );
}

type EventAction = "cancel" | "move" | "day" | "replace" | "free" | "busy";

/**
 * The one row to mark (its index, -1 for none): the row picked in Today, or for a task selected in another view its
 * block on now or next. After a re-plan moved the picked block, the task's closest one.
 */
export function markedRow(rows: AgendaRow[], selected: string | null, picked: { start: number; workId?: string; eventId?: string } | null): number {
  if (!selected) return picked?.eventId === undefined ? -1 : rows.findIndex((r) => r.kind === "event" && (r.event.eventId ?? r.event.title) === picked.eventId && r.start === picked.start);
  const mine = rows.flatMap((r, i) => (r.kind !== "event" && r.workId === selected ? [i] : []));
  if (!mine.length) return -1;
  if (picked?.workId === selected) return mine.reduce((best, i) => (Math.abs(rows[i].start - picked.start) < Math.abs(rows[best].start - picked.start) ? i : best));
  return mine.find((i) => !rows[i].past && rows[i].kind === "session" && !(rows[i] as Extract<AgendaRow, { kind: "session" }>).status) ?? mine[0];
}

/** What can be done to an event's occurrence, this day only: the row's buttons, and Selection's. */
function EventActions({ row: r, onEvent }: { row: Extract<AgendaRow, { kind: "event" }>; onEvent: (action: EventAction, amount?: WorkAmount) => void }) {
  return (
    <>
      {!r.past && !r.event.commute && <WorkDuring eventId={r.event.eventId} title={r.event.title} freed={r.event.freeFrom !== undefined} onPick={(a) => onEvent("free", a)} />}
      {r.event.freeFrom !== undefined && (
        <Button size="xs" variant="ghost" title="It takes your time again" onClick={() => onEvent("busy")}>
          Busy again
        </Button>
      )}
      <Button size="xs" variant="ghost" title="Cancelled (e.g. the professor isn't coming): the time is free and gets planned" onClick={() => onEvent("cancel")}>
        Cancelled
      </Button>
      <Button size="xs" variant="ghost" title="Set its time this day (moved, or agreed with someone); a flexible event then stays there" onClick={() => onEvent("move")}>
        Fix time
      </Button>
      <Button size="xs" variant="ghost" title="It happens on another day this week instead, at its time (the big ride on Sunday)" onClick={() => onEvent("day")}>
        Other day
      </Button>
      <Button size="xs" variant="ghost" title="Something else in this slot (e.g. an exam)" onClick={() => onEvent("replace")}>
        Replaced
      </Button>
    </>
  );
}

/** An event's occurrence in Selection: when and what it is, what to do with it this day, and where it's defined. */
function EventDetail({
  row: r,
  date,
  color,
  events,
  onEvent,
  onEdit,
  onClose,
}: {
  row: Extract<AgendaRow, { kind: "event" }>;
  date: string;
  color: string;
  events: PlanInput["events"];
  onEvent?: (action: EventAction, amount?: WorkAmount) => void;
  onEdit?: () => void;
  onClose: () => void;
}) {
  const note = changeNote(events, r.event);
  return (
    <section className="flex flex-col gap-3 p-3 text-sm" aria-label="Event details">
      <div className="flex items-start gap-2">
        <span className="mt-1 inline-block size-3 shrink-0 rounded-sm" style={{ background: color }} />
        <h3 className="min-w-0 flex-1 text-base font-semibold break-words">{r.event.title}</h3>
        <Button size="icon-xs" variant="ghost" aria-label="Close the event" onClick={onClose}>
          <X />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {formatShort(date)} · {occurrenceLabel(r.event)} · {fmtH((r.end - r.start) / 60)}{r.event.span && " this day"}
        {r.event.category && ` · ${r.event.category}`}
      </p>
      {note && <p className="text-xs text-sky-300">{note.detail}</p>}
      {r.event.freeFrom !== undefined && <p className="text-xs text-emerald-300">{workingLabel(r.event)}</p>}
      {onEvent && (
        <div className="flex flex-wrap gap-1" role="toolbar" aria-label="This day only">
          <EventActions row={r} onEvent={onEvent} />
        </div>
      )}
      {onEdit && (
        <Button size="xs" variant="outline" className="self-start" onClick={onEdit} title="The event itself, on the Calendar">
          Edit the event →
        </Button>
      )}
    </section>
  );
}

function AgendaItem(p: {
  row: AgendaRow;
  /** its place among the day's rows (a range by keys) */
  index: number;
  /** the marked row: the one picked, one at a time */
  selected?: boolean;
  /** the day the row is on */
  date: string;
  /** every block of something is shown (block-marks.ts): this is one, isn't, or is the event that makes them */
  mark?: "on" | "off" | "source";
  /** the row was focused or clicked: it's the marked one, and its task (if it is one) the selected one */
  onPickRow?: (clicked: boolean) => void;
  /** an event's title opens its details */
  onOpenEvent?: () => void;
  /** the time range's select box (and "from now" on the next event), in the row's left margin */
  select?: React.ReactNode;
  /** this block happens during that event or commute (you work while it goes on); nested: listed under it */
  during?: { title: string; color: string; nested: boolean };
  /** its place on the rail an event shares with its blocks */
  link?: "first" | "middle" | "last";
  /** the blocks that happen during this event or commute */
  alongside?: { start: number; end: number; color: string; name: string }[];
  showNow: boolean;
  /** today's timeline: "28m left" / "in 1h05" on the row */
  countdown?: boolean;
  /** "from now" on the now line drawn before this row (none while a time range is chosen) */
  onFromNow?: () => void;
  /** where the list keys enter the agenda from elsewhere in the panel: what's on now, else what's next */
  start?: boolean;
  now: number;
  name: string;
  color: string;
  task?: TaskProgress;
  project?: string;
  taskDone: boolean;
  /** open the task's details */
  onOpen?: () => void;
  /** an event occurrence: cancelled, moved (its time or its day) or replaced, this day only */
  onEvent?: (action: "cancel" | "move" | "day" | "replace" | "free" | "busy", amount?: WorkAmount) => void;
  /** the plan's events, to say what a changed occurrence usually is */
  events: PlanInput["events"];
  onDone: () => void;
  onPartial: () => void;
  onSkip: () => void;
  onUndo: () => void;
  onMove: () => void;
  /** its bottom edge dragged to a new end */
  onResize?: (end: number) => void;
  onFinish: () => void;
  /** remove this task (a generated one: just this occurrence) */
  onDelete?: () => void;
  /** only ✓ on the row: the rest is in Selection when the task opens there, and by keys */
  onlyDone?: boolean;
  gen?: { base: string; chip: React.ReactNode } | null;
  /** how the task is shown (task-name.tsx) */
  info?: TaskInfo;
  /** a fixed block puts it here before something it waits for is done */
  pinnedEarly?: { before: string; onUnpin: () => void };
  /** lit up for a moment (Peek today asked to see it) */
  flash?: boolean;
}) {
  const r = p.row;
  const time = (
    <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">
      {rangeLabel(r.start, r.end)}
    </span>
  );
  const nowLine = p.showNow ? <NowLine now={p.now} onFromNow={p.onFromNow} /> : null;
  if (r.kind === "event")
    return (
      <>
        {nowLine}
        <li
          data-keylist-start={p.start || undefined}
          data-row={p.index}
          data-selected={p.selected || undefined}
          onFocus={() => p.onPickRow?.(false)}
          onClick={() => p.onPickRow?.(true)}
          className={cn(
            "group/row relative flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted/30 px-2 py-1.5 text-sm",
            r.past && "opacity-60",
            r.now && "ring-1 ring-emerald-400/60",
            p.selected && "ring-1 ring-sky-400/70",
            p.alongside && "border-l-2",
            (p.link === "first" || p.link === "middle") && "rounded-b-none",
            (p.link === "last" || p.link === "middle") && "-mt-1 rounded-t-none",
            p.mark === "off" && (p.selected ? FADED_SELECTED : FADED),
          )}
          style={p.alongside ? { borderLeftColor: p.color } : undefined}
        >
          {p.select}
          {time}
          <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
          {p.onOpenEvent ? (
            <button type="button" onClick={p.onOpenEvent} title="Open the event" className="min-w-24 flex-1 text-left break-words underline-offset-2 hover:underline">
              {p.name}
            </button>
          ) : (
            <span className="min-w-24 flex-1 break-words">{p.name}</span>
          )}
          {p.countdown && <Countdown row={r} now={p.now} />}
          {r.event.span ? (
            <span className="text-xs text-muted-foreground tabular-nums" title={`This day's part of it: ${occurrenceLabel(r.event)}`}>
              {isTail(r.event) ? `since ${formatShort(r.event.span.date)} ${toClock(r.event.span.start)}` : occurrenceLabel(r.event).replace(/^\S+–/, "until ")}
            </span>
          ) : null}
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
            <span className="text-xs text-emerald-300" title="It still happens, but you work during it: that much of its time gets planned">
              {workingLabel(r.event)}
            </span>
          ) : null}
          {r.event.category && <span className="text-xs text-muted-foreground">{r.event.category}</span>}
          {p.alongside && <Alongside row={r} color={p.color} blocks={p.alongside} />}
          {/* one tap for this occurrence only: what it generated follows (cancelled → none), and the day re-plans */}
          {p.onEvent && (
            <span className="flex gap-0.5">
              <EventActions row={r} onEvent={p.onEvent} />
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
        data-keylist-start={p.start || undefined}
        data-block={`${r.workId}|${r.start}`}
        data-row={p.index}
        data-task={r.workId}
        data-date={p.date}
        data-marked={p.mark === "on" || undefined}
        data-selected={p.selected || undefined}
        onFocus={() => p.onPickRow?.(false)}
        onClick={() => p.onPickRow?.(true)}
        data-during={p.during ? p.during.title : undefined}
        style={p.during ? { borderLeftColor: p.during.color } : undefined}
        className={cn(
          "group/row relative flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border px-2 py-1.5 text-sm transition-shadow duration-300",
          // on the rail of the event it happens during: one thing inside the other, not after it
          p.during && "border-l-2",
          p.during?.nested && "pl-6",
          (p.link === "first" || p.link === "middle") && "rounded-b-none",
          (p.link === "last" || p.link === "middle") && "-mt-1 rounded-t-none",
          r.now && !status ? "border-emerald-400/60 bg-emerald-400/5" : "border-border/60",
          r.past && !status && "border-amber-500/40",
          status === "skipped" && "opacity-60",
          r.kind === "logged" && "border-dashed",
          p.selected && "border-sky-400/70 ring-1 ring-sky-400/50",
          p.flash && "border-sky-400 bg-sky-400/10 ring-2 ring-sky-400/70",
          p.mark === "on" && MARKED,
          p.mark === "off" && (p.selected ? FADED_SELECTED : FADED),
        )}
      >
        {p.select}
        {p.onResize && <ResizeEdge start={r.start} end={r.end} onEnd={p.onResize} />}
        {time}
        {p.during && (
          <span className="flex items-center gap-1 text-[10px] text-emerald-300" title={`You work on it while ${p.during.title} goes on: both at the same time`}>
            <Layers className="size-3" aria-hidden />
            {p.during.nested ? "during" : `also during ${p.during.title}`}
          </span>
        )}
        <TaskName
          info={p.info ?? { id: "", base: p.gen ? p.gen.base : p.name, color: p.color, ...(p.project && { project: p.project }) }}
          onOpen={p.onOpen}
          done={p.taskDone}
          struck={status === "skipped"}
          chip={p.gen?.chip ?? null}
          className="min-w-24"
        />
        {r.kind === "session" && r.pinned && <Clock className="size-3 text-muted-foreground" aria-label="at a set time" />}
        {r.kind === "session" && r.overlaps && (
          <span className="text-[10px] text-amber-300" title="You set this time; it falls on that event. Change one of them if both can't happen.">
            overlaps {r.overlaps}
          </span>
        )}
        {r.kind === "session" && r.outside && (
          <span className="text-[10px] text-red-300" title="More is planned for today than your free time holds, so this went after everything else. Move something to another day, or give today more time.">
            no room left today
          </span>
        )}
        {p.countdown && <Countdown row={r} now={p.now} />}
        <span className="text-xs text-muted-foreground tabular-nums">
          {status === "partial" && r.kind === "session" && r.logged !== undefined ? `${fmtH(r.logged)} of ` : ""}
          {fmtH((r.end - r.start) / 60)}
        </span>
        {/* on a phone the buttons get their own line, so the name stays readable (only ✓: it stays inline) */}
        <span className={cn("flex justify-end gap-0.5", !p.onlyDone && "basis-full @xl:basis-auto")}>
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
              {!p.onlyDone && (<>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Partly: ${p.name}`} title="Partly: the minutes it took, fewer or more than planned" onClick={p.onPartial}>
                <span className="text-[11px] font-semibold">½</span>
              </Button>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Skip: ${p.name}`} title={SKIP_TITLE} onClick={p.onSkip}>
                <CircleSlash />
              </Button>
              <Button size="icon-xs" variant="ghost" className={TOUCH} aria-label={`Move: ${p.name}`} title="Time… (its day, start and length)" onClick={p.onMove}>
                <Clock />
              </Button>
              </>)}
            </>
          )}
          {(!p.onlyDone || p.taskDone) && <Button
            size="icon-xs"
            variant="ghost"
            aria-label={p.taskDone ? `Reopen ${p.name}` : `Finish the task: ${p.name}`}
            title={p.taskDone ? "Finished; click to reopen" : "The whole task is finished"}
            onClick={p.onFinish}
            className={cn(TOUCH, p.taskDone && "text-emerald-300")}
          >
            <Flag />
          </Button>}
          {p.onDelete && !p.onlyDone && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Delete ${p.name}`}
              title={p.gen ? "Remove this one: it won't happen (or it's already done); its time frees up. Bring it back from its series in the task browser" : "Delete this task (Undo brings it back)"}
              onClick={p.onDelete}
              className={cn(TOUCH, "hover:text-red-300")}
            >
              <Trash2 />
            </Button>
          )}
        </span>
        {p.task && taskLine(p.task) && <span className="basis-full pl-[6.5rem] text-[11px] text-muted-foreground tabular-nums @max-xl:pl-0">{taskLine(p.task)}</span>}
        {p.pinnedEarly && (
          <span className="flex basis-full flex-wrap items-center gap-x-2 pl-[6.5rem] text-[11px] text-amber-300 @max-xl:pl-0">
            Fixed on this day, before {p.pinnedEarly.before} is done (a fixed block wins over waiting).
            <button type="button" className="underline hover:text-amber-100" title="Remove this day's fixed block: it then waits, and its time moves after" onClick={p.pinnedEarly.onUnpin}>
              Unfix it
            </button>
          </span>
        )}
      </li>
    </>
  );
}

/**
 * The bottom edge of a block's row: dragged down it gets longer, up shorter, a quarter hour every 10 pixels (the rows
 * aren't to scale, so what it will be is said while dragging). By keys: Time…, or the commands.
 */
function ResizeEdge({ start, end, onEnd }: { start: number; end: number; onEnd: (end: number) => void }) {
  const [drag, setDrag] = useState<{ y: number; end: number } | null>(null);
  return (
    <span
      data-keylist-aside
      data-resize
      aria-hidden
      title="Drag to make it longer or shorter"
      className={cn("absolute inset-x-6 -bottom-1 z-[2] flex h-2 cursor-ns-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/row:opacity-100", drag && "opacity-100")}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDrag({ y: e.clientY, end });
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const to = Math.max(start + 15, Math.min(24 * 60, end + Math.round((e.clientY - drag.y) / 10) * 15));
        if (to !== drag.end) setDrag({ ...drag, end: to });
      }}
      onPointerUp={() => {
        if (!drag) return;
        setDrag(null);
        if (drag.end !== end) onEnd(drag.end);
      }}
      onPointerCancel={() => setDrag(null)}
    >
      <span className={cn("h-1 w-10 rounded-full", drag ? "bg-sky-400" : "bg-muted-foreground/60")} />
      {drag && (
        <span className="absolute top-full mt-0.5 rounded border border-sky-500/50 bg-popover px-1.5 py-0.5 text-[11px] whitespace-nowrap text-sky-200 tabular-nums shadow-md">
          until {drag.end >= 24 * 60 ? "24:00" : toClock(drag.end)} · {fmtH((drag.end - start) / 60)}
          {drag.end !== end && ` (${drag.end > end ? "+" : "−"}${fmtH(Math.abs(drag.end - end) / 60)})`}
        </span>
      )}
    </span>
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
        <TimeField step={900} value={start} onChange={(e) => setStart(e.target.value)} className="h-8 rounded-md border border-border bg-transparent px-1 text-sm text-foreground" aria-label="Start" />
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
        <span className="font-medium">{task.name}</span> has used its {fmtH(task.estimate ?? 0)}. Finished, or how much is left?
      </span>
      <Button size="xs" onClick={onDone}>
        <Flag /> Finish the task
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
 * How earlier days went (the user's ask, 14 Dec 2026): each day's result, what the plan had and what was
 * logged, and what wasn't done, by task. Planning from today (the usual) that time is already back in the
 * coming days, so this isn't an alarm: Did it logs the time on that day, Didn't do it clears the row (the
 * time stays planned), Clear does that for the whole day. Planning ahead, it waits for a re-plan.
 */
function DayResults({ results, info, record, onReplan, onOpen }: { results: DayResult[]; info: (id: string, fallbackName?: string) => TaskInfo; record: RecordLog; onReplan: () => void; onOpen: (workId: string) => void }) {
  const settle = (date: string, items: DayResult["notDone"], did: boolean) =>
    record(items.map((m) => entry({ kind: "checkin", workId: m.workId, date, hours: did ? m.hours : 0, block: "day", outcome: did ? "done" : "skipped" })));
  return (
    <section className="flex flex-col gap-2" aria-label="How earlier days went" data-catchup="results">
      {results.map((r) => {
        const left = r.notDone.reduce((s, m) => s + m.hours, 0);
        return (
          <div key={r.date} className="flex flex-col rounded-md border border-border/60">
            <div className="flex flex-wrap items-center gap-x-2 border-b border-border/40 px-2.5 py-1.5">
              <h4 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                Result · {WEEKDAY_SHORT[(new Date(r.date + "T00:00:00Z").getUTCDay() + 6) % 7]} {formatShort(r.date)}
              </h4>
              <span className="flex-1 text-[11px] text-muted-foreground tabular-nums">
                {fmtH(r.done)} done of {fmtH(r.planned)} planned · {fmtH(left)} not done{r.back ? ", back in the plan from today" : ", not planned again yet"}
              </span>
              {r.back ? (
                <Button size="xs" variant="ghost" onClick={() => settle(r.date, r.notDone, false)} title="Clear this day: what wasn't done stays planned from today">
                  Clear
                </Button>
              ) : (
                <Button size="xs" variant="outline" onClick={onReplan} title="Days before today keep what you logged; what wasn't done goes back into the coming days">
                  <RefreshCw /> Re-plan from now
                </Button>
              )}
            </div>
            <ul className="flex flex-col divide-y divide-border/40 px-1 py-0.5" data-keylist>
              {r.notDone.map((m) => (
                <li key={m.workId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1.5 py-1 text-sm hover:bg-muted/30">
                  <TaskName info={info(m.workId, m.name)} onOpen={() => onOpen(m.workId)} />
                  <span className="text-xs text-muted-foreground tabular-nums">{fmtH(m.hours)} not done</span>
                  <span className="ml-auto flex gap-0.5">
                    <Button size="xs" variant="ghost" onClick={() => settle(r.date, [m], true)} title="Log the planned time as done on that day">
                      Did it
                    </Button>
                    {r.back && (
                      <Button size="xs" variant="ghost" onClick={() => settle(r.date, [m], false)} title="It stays planned from today; this just clears it from here">
                        Didn&apos;t do it
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/**
 * Catch up, in one place: free time right now (if there's any) and what's
 * behind. Overdue tasks (past the deadline: they get no more time until you
 * decide), time missed on earlier days, and work to get ahead on in the free
 * time. "Do now" fixes a block of it in the free time; the plan takes that
 * time off later days.
 */
/**
 * Catch up in the Selection view (the status bar's behind, missed and overdue): the day's drift and
 * Today's Catch up, the same actions, with `focus` scrolled into sight.
 */
export function CatchUpPanel({
  inputs,
  sched,
  log,
  update,
  record,
  resolve,
  onOpen,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  resolve: () => void;
  onOpen: (workId: string) => void;
}) {
  const now = useNow();
  const today = useToday();
  const o = dayOverview(inputs, sched, log, today, now, today);
  const info = taskInfoLookup(inputs, sched);
  const view = viewLog(log);
  const lists = catchUpLists(inputs, sched, log, today, now);
  const replanNow = () => {
    if (inputs.replanFrom !== today) update((p) => void (p.replanFrom = today));
    resolve();
  };
  const finish = (workId: string) => record(view.done.has(workId) ? removeEntries(log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date: today })]);
  const removeTask = async (workId: string, name: string) => {
    if (workId.includes("@"))
      return update((d) => {
        d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
        d.locks = d.locks.filter((l) => l.workId !== workId);
      });
    if (!(await confirmDelete(name, hasChildren(inputs.work, workId)))) return;
    update((d) => {
      const { work, removed } = removeWork(d.work, workId);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId));
    });
  };
  const nothing = !o.behind && !lists.overdue.length;
  return (
    <div className="flex flex-col gap-3 p-3 text-sm" aria-label="Catch up details">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Behind and overdue</h3>
      {o.behind ? (
        <div data-catchup="behind" className="flex scroll-mt-2 flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-100" role="status">
          <AlertTriangle className="size-4 shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1 basis-[calc(100%-2rem)]">
            Today is {fmtH(o.behind.hours)} behind the plan:{" "}
            {[
              o.behind.unchecked > 0 && `${fmtH(o.behind.unchecked)} not checked in`,
              o.behind.skipped > 0 && `${fmtH(o.behind.skipped)} skipped`,
              o.behind.unplanned > 0 && `${fmtH(o.behind.unplanned)} done outside the plan`,
            ]
              .filter(Boolean)
              .join(", ")}
            . Tick what you did in Today, then re-plan.
          </span>
          <Button size="xs" variant="outline" onClick={replanNow}>
            <RefreshCw /> Re-plan from now
          </Button>
        </div>
      ) : null}
      {nothing && <p className="text-muted-foreground">Nothing behind or overdue. How earlier days went is at the top of Today.</p>}
      <CatchUp
        inputs={inputs}
        sched={sched}
        log={log}
        today={today}
        now={now}
        rows={o.rows}
        info={info}
        update={update}
        onDone={finish}
        onOpen={onOpen}
        onRemove={(id, name) => void removeTask(id, name)}
        onDo={(workId, start, hours) => {
          update((d) => fixBlock(d, sched, { workId, date: today, start: toClock(start), hours }, today));
          resolve();
        }}
      />
    </div>
  );
}

function CatchUp({
  inputs,
  sched,
  log,
  today,
  now,
  rows,
  info,
  update,
  onDone,
  onOpen,
  onRemove,
  onDo,
  onPickMore,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  today: string;
  /** minutes since midnight */
  now: number;
  /** today's agenda (for the free time right now) */
  rows: AgendaRow[];
  info: (id: string, fallback?: string) => TaskInfo;
  update: (m: Mutator, key?: string) => void;
  onDone: (workId: string) => void;
  /** open the task in the task panel */
  onOpen: (workId: string) => void;
  /** remove a generated one (this date only) or delete a task */
  onRemove: (workId: string, name: string) => void;
  /** fix a block of it now */
  onDo: (workId: string, start: number, hours: number) => void;
  /** pick from every task for the free time now (the time range sidebar) */
  onPickMore?: (start: number, end: number) => void;
}) {
  const [hidden, setHidden] = useState<number | null>(null);
  // planning from today (the usual): what the accepted plan had on past days that isn't logged
  // past its deadline a task gets no more time: it's listed as overdue, not as "back in the plan"
  // what wasn't done on earlier days is each day's result (DayResults), not here: it's back in the plan
  const { overdue, missed } = catchUpLists(inputs, sched, log, today, now);
  const free = getAhead(inputs, sched, log, rows, today, now);
  const gap = free && hidden !== free.start ? free : null;
  // what's in Overdue isn't listed again (it has Do now there)
  const ahead = (gap?.items ?? []).filter((it) => !missed.some((m) => m.workId === it.workId) && !overdue.some((w) => w.id === it.workId));
  // free time now with nothing suggested still offers the picker
  const offerAhead = !!gap && (ahead.length > 0 || !!onPickMore);
  if (overdue.length === 0 && !offerAhead) return null;

  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const left = (w: Work) => (w.demand.kind === "fixed" ? Math.max(0, w.demand.hours - (logged.get(w.id) ?? 0)) : 0);
  const gapH = gap ? (gap.end - gap.start) / 60 : 0;
  const doNow = (workId: string, need: number) => {
    if (!gap || need < 0.25 - 1e-9) return null;
    const hours = Math.max(0.25, Math.floor(Math.min(need, gapH) * 4) / 4);
    return (
      <Button size="xs" variant="outline" className="border-emerald-500/50 text-emerald-200" onClick={() => onDo(workId, gap.start, hours)} title={`Fix ${fmtH(hours)} of it now, from ${toClock(gap.start)}`}>
        Do now · {fmtH(hours)}
      </Button>
    );
  };
  const row = "flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1.5 py-1.5 hover:bg-muted/30";
  const meta = "text-xs text-muted-foreground tabular-nums";
  // each group is its own box: overdue stands apart (amber), the others are quieter
  const box = {
    "text-amber-300": "border-amber-500/40 bg-amber-500/[0.06] divide-amber-500/15",
    "text-sky-300": "border-border/60 divide-border/40",
    "text-emerald-300": "border-emerald-500/30 bg-emerald-500/[0.04] divide-emerald-500/15",
  } as Record<string, string>;
  const group = (label: string, tone: string, note: ReactNode, children: ReactNode, action?: ReactNode) => (
    <div data-catchup={label.split(" ")[0].toLowerCase()} className={cn("flex scroll-mt-2 flex-col rounded-md border", box[tone])}>
      <div className={cn("flex flex-wrap items-center gap-x-2 border-b px-2.5 py-1.5", box[tone])}>
        {tone === "text-amber-300" && <AlertTriangle className="size-3.5 shrink-0 text-amber-300" />}
        <h4 className={cn("text-[11px] font-semibold tracking-wide uppercase", tone)}>{label}</h4>
        <span className="flex-1 text-[11px] text-muted-foreground">{note}</span>
        {action}
      </div>
      <ul data-keylist className={cn("flex flex-col divide-y px-1 py-0.5", box[tone])}>{children}</ul>
    </div>
  );

  return (
    <section className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-card/40 p-3 text-sm" aria-label="Catch up">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Catch up</h3>
        {gap ? (
          <span className="flex items-center gap-1.5 rounded-sm border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-200">
            <Clock className="size-3" />
            <span>
              <span className="font-semibold tabular-nums">{fmtH(gapH)}</span> free now{gap.next ? ` · until ${gap.next} at ${toClock(gap.end)}` : ""}
            </span>
            <button type="button" aria-label="Hide the free time" title="Not now" className="text-emerald-300/70 hover:text-emerald-100" onClick={() => setHidden(gap.start)}>
              <X className="size-3" />
            </button>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">No free time right now: open a task to fix a block of it later.</span>
        )}
      </div>

      {/* past the deadline: no more time until you decide (what wasn't done on earlier days is each day's result, above the day) */}
      {overdue.length > 0 &&
        group(
          `Overdue · ${overdue.length}`,
          "text-amber-300",
          "past the deadline (no more time until you decide)",
          <>
            {overdue.map((w) => (
              <li key={w.id} className={row}>
                <TaskName info={info(w.id, w.name)} onOpen={() => onOpen(w.id)} />
                <span className={meta}>
                  {left(w) > 0 ? `${fmtH(left(w))} left · ` : ""}
                  <span className="text-amber-300/90">due {deadlineOf(inputs, w) ? withTime(formatShort(deadlineOf(inputs, w)!), deadlineTimeOf(inputs, w)) : "earlier"}</span>
                  {inherited(inputs.work, w.id).status === "inbox" && " · in the inbox"}
                </span>
                <span className="flex gap-0.5">
                  {(inherited(inputs.work, w.id).status ?? "next") === "next" && doNow(w.id, left(w))}
                  <Button size="xs" variant="ghost" onClick={() => onDone(w.id)} title="The whole task is finished">
                    Finish
                  </Button>
                  {w.id.includes("@") ? (
                    <Button size="xs" variant="ghost" onClick={() => onRemove(w.id, w.name)} title="It won't happen (or it doesn't matter any more): this date only">
                      Remove
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="xs"
                        variant="ghost"
                        title="New deadline a week from today"
                        onClick={() =>
                          update((d) => {
                            const x = d.work.find((y) => y.id === w.id)!;
                            setDay(x, "deadline", addDays(today, 7));
                          })
                        }
                      >
                        +1 week
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => update((d) => void (d.work.find((y) => y.id === w.id)!.status = "backlog"))}>
                        Backlog
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </>,
        )}

      {gap &&
        offerAhead &&
        group(
          "Get ahead",
          "text-emerald-300",
          ahead.length ? "nothing else is planned now: start something due later" : "nothing else is planned now",
          ahead.length === 0 ? (
            <li className="px-1.5 py-1.5 text-xs text-muted-foreground">Nothing due later fits on its own. Pick any task for this time.</li>
          ) : ahead.map((it) => (
            <li key={it.workId} className={row}>
              <TaskName info={info(it.workId, it.label)} onOpen={() => onOpen(it.workId)} />
              <span className={meta}>
                {it.finishes ? `finish it (${fmtH(it.left)})` : `${fmtH(it.left)} left`} · due {withTime(formatShort(it.deadline), it.deadlineTime)}
                {it.laterToday ? " · also later today" : ""}
              </span>
              {doNow(it.workId, it.left)}
            </li>
          )),
          onPickMore && (
            <Button size="xs" variant="ghost" className="text-emerald-200" onClick={() => onPickMore(gap.start, gap.end)} title={`Browse every task for ${toClock(gap.start)}–${toClock(gap.end)}: focus on one or split it between several`}>
              <ListPlus /> Pick more tasks
            </Button>
          ),
        )}
    </section>
  );
}

/**
 * "Re-plan today to fit this?": today's plan is kept as it was (the setting says to ask), and a layout that puts
 * less outside free time exists. Shows what would move; Re-plan accepts it, Keep my day hides it for the rest
 * of the day (kept on this device).
 */
const KEEP_DAY_KEY = "shed.keep-my-day";

function Refit({ sched, date, onAccept }: { sched: Schedule; date: string; onAccept: (s: Schedule) => void }) {
  const day = sched.days.find((d) => d.date === date);
  const refit = day?.refit;
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && localStorage.getItem(KEEP_DAY_KEY) === date);
  if (!day || !refit || hidden) return null;
  // what moves: each task's first start, before and after
  const firstStart = (ss: typeof day.sessions, i: number) => Math.min(...ss.filter((x) => x.bucketIndex === i && !x.done).map((x) => x.start * 60));
  const moves = [...new Set(refit.sessions.map((x) => x.bucketIndex))]
    .map((i) => ({ i, from: firstStart(day.sessions, i), to: firstStart(refit.sessions, i), wasOutside: day.sessions.some((x) => x.bucketIndex === i && x.outside) }))
    .filter((m) => Number.isFinite(m.to) && Math.abs(m.from - m.to) > 1e-6);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/5 p-2.5 text-sm" role="status">
      <p>
        Re-plan today to fit this? <span className="text-muted-foreground">{fmtH(refit.saved / 60)} less outside free time.</span>
      </p>
      {moves.length > 0 && (
        <ul className="text-xs text-muted-foreground">
          {moves.slice(0, 5).map((m) => (
            <li key={m.i}>
              {sched.buckets[m.i]?.name}: {m.wasOutside ? "outside free time" : toClock(m.from)} → {toClock(m.to)}
            </li>
          ))}
          {moves.length > 5 && <li>and {moves.length - 5} more</li>}
        </ul>
      )}
      <div className="flex gap-2">
        <Button size="xs" onClick={() => onAccept({ ...sched, days: sched.days.map((d) => (d.date === date ? { ...d, sessions: refit.sessions } : d)) })}>
          <RefreshCw /> Re-plan today
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            localStorage.setItem(KEEP_DAY_KEY, date);
            setHidden(true);
          }}
        >
          Keep my day
        </Button>
      </div>
    </div>
  );
}

const TODAY_CHANGES: { value: "never" | "ask" | "better" | "always"; label: string; title: string }[] = [
  { value: "better", label: "when it fits better", title: "Re-laid out on its own when that puts less outside free time; otherwise it stays as you last saw it" },
  { value: "ask", label: "ask me first", title: "Stays as you last saw it; when a re-plan would fit better, Today offers it" },
  { value: "never", label: "never on its own", title: "Only Re-plan from now and Accept changes change it" },
  { value: "always", label: "always", title: "Laid out again with every change, as if nothing was accepted" },
];

/** The setting "When can today's plan change" (modifiers.today), small, next to Accept. */
function TodayChanges({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const t = inputs.modifiers.today ?? { changes: "better" as const, beforeStart: true };
  const set = (patch: Partial<typeof t>) => update((d) => void (d.modifiers.today = { ...t, ...patch }), "mod-today");
  return (
    <span className="ml-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <label className="flex items-center gap-1" title="When today's plan may change on its own, after it was accepted">
        Today&apos;s plan changes
        <select value={t.changes} onChange={(e) => set({ changes: e.target.value as typeof t.changes })} className="h-6 rounded-md border border-border bg-transparent px-1 text-xs text-foreground" aria-label="When today's plan may change">
          {TODAY_CHANGES.map((o) => (
            <option key={o.value} value={o.value} title={o.title}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1" title="Before your first free time today starts, nothing of the day has begun: it's laid out freely">
        <input type="checkbox" checked={t.beforeStart} onChange={(e) => set({ beforeStart: e.target.checked })} />
        freely before the day starts
      </label>
    </span>
  );
}
