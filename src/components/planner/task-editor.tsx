"use client";

import { generatedWork } from "@/core/generate";
import { TimeField } from "./pickers";
import { confirmDelete } from "./confirm";
import { ArrowDown, ArrowUp, Bell, CalendarDays, Check, Flag, MapPin, Plus, Timer, Trash2, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { rovingKey, useRoving } from "./roving";
import { useDraftText } from "./use-draft-text";
import { PlaceDialog } from "./place-dialog";
import { selectTask } from "@/logic/selection";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { dueBeforeExam, examOfTask, examText } from "@/core/project-link";
import { addDays, formatMonth, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { afterEndNote } from "@/core/compile";
import { onItsDates } from "@/core/repeat";
import { seriesOf, setStop, stopAt } from "@/core/repeat-stop";
import { StopField } from "./repeat-stop-field";
import { toClock, toMinutes } from "@/core/events";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { projectOf } from "@/core/projects";
import { countsFromDone, doneToday, nextDue, setFromDone, toggleDoneToday } from "@/core/reminders";
import { fixBlock, fixedBlocksOf, unfixBlock } from "@/core/fixed";
import { removeSlot } from "@/core/slots";
import { fmtH, type Schedule } from "@/core/schedule";
import { overdueIds } from "@/core/task-state";
import { deadlineOf, deadlineTimeOf } from "@/core/markers";
import { withTime } from "@/core/due-time";
import { useNow, useToday } from "./use-now";
import type { PlanInput, Work } from "@/core/schema";
import { DEFAULT_REMIND, isTimed, roundTrip, taskPlaces, travelReserve } from "@/core/set-time";
import { onRoute, whereText } from "@/core/places";
import { monthLabel, placeItems } from "@/core/far-view";
import { waitingGroups } from "@/core/waiting";
import { WaitingNote } from "./waiting-note";
import { plannedBlocks, type PlannedBlock } from "@/core/task-rows";
import { ancestors, hasChildren, inherited, moveTarget, moveWork, placeOf, placeWork, removeWork, subtreeIds } from "@/core/work";
import { cn } from "@/lib/utils";
import { DateField, DurationField, taskDayRefs } from "./fields";
import { runCommandOn } from "@/logic/commands";
import { dueWords, refOf, refText, setDay } from "@/core/date-ref";
import { routineList } from "@/core/routines";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import { DayChips } from "./week-pattern";
import type { Mutator, RecordLog } from "@/logic/session";
import type { BlockAction } from "./block-actions";
import { Keycap } from "./key-hints";
import { useKeymap } from "./use-stores";
import { TaskName, taskInfoLookup } from "./task-name";

type SetWork = (fn: (b: Work) => void, key?: string) => void;

const dayLabel = (d: ISODate, today: ISODate) => (d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);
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
  const mode = !w.setTime ? "plan" : isTimed(w) ? "set" : "later";
  const fixedLength = w.demand.kind === "fixed";
  const st = w.setTime ?? {};
  // a change to today's times re-plans the rest of today around it
  const touch = (date: ISODate | undefined) => date === today && replanToday?.();
  const choose = (m: "plan" | "set" | "later") =>
    set((b) => {
      if (m === "plan") delete b.setTime;
      else if (m === "set") b.setTime = { date: b.setTime?.date ?? b.deadline ?? today, start: b.setTime?.start ?? "17:00" };
      else b.setTime = { ...(b.setTime?.date && { date: b.setTime.date }), ...(b.setTime?.remind !== undefined && { remind: b.setTime.remind }) };
    });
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
          <DateField className="w-36" value={st.date ?? today} onChange={(v) => (set((b) => void (b.setTime = { ...b.setTime, date: v })), touch(v))} aria-label="Day" />
          <Button size="xs" variant={st.date === today ? "secondary" : "ghost"} onClick={() => (set((b) => void (b.setTime = { ...b.setTime, date: today })), touch(today))}>
            Today
          </Button>
          <Button size="xs" variant={st.date === addDays(today, 1) ? "secondary" : "ghost"} onClick={() => set((b) => void (b.setTime = { ...b.setTime, date: addDays(today, 1) }))}>
            Tomorrow
          </Button>
          <span className="text-muted-foreground">at</span>
          <TimeField
            step={300}
            value={st.start ?? ""}
            onChange={(e) => e.target.value && (set((b) => void (b.setTime = { ...b.setTime, start: e.target.value }), `time-${w.id}`), touch(st.date))}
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
            set((b) => {
              b.setTime = { ...b.setTime, start: toClock(r.start) };
              if (b.demand.kind === "fixed") b.demand = { ...b.demand, hours: Math.round(((r.end - r.start) / 60) * 100) / 100 };
            }, `time-${w.id}`);
            touch(st.date);
          }}
        />
      )}
      {mode === "later" && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={!!st.date} onChange={(e) => set((b) => void (b.setTime = e.target.checked ? { ...b.setTime, date: b.deadline ?? today } : (({ date: _d, ...rest }) => (void _d, rest))(b.setTime ?? {})))} />I know the day
            </label>
            {st.date && <DateField className="w-36" value={st.date} onChange={(v) => set((b) => void (b.setTime = { ...b.setTime, date: v }))} aria-label="Day" />}
            {!st.date && <span className="text-muted-foreground">any day before its deadline</span>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">Remind me</span>
            <DurationField
              unit="d"
              allow={["d", "w"]}
              value={st.remind ?? DEFAULT_REMIND}
              min={0}
              max={60}
              step={1}
              presets={[0, 1, 2, 3, 7]}
              onChange={(v) => set((b) => void (b.setTime = { ...b.setTime, remind: Math.round(v) }), `remind-${w.id}`)}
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
            onClick={() => set((b) => (k ? (b.pickDay = b.pickDay ?? { ahead: DEFAULT_REMIND }) : delete b.pickDay))}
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
            onChange={(v) => set((b) => void (b.pickDay = { ahead: Math.round(v) }), `remind-${w.id}`)}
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
  const names = routineList(inputs).map((r) => r.name);
  const own = w.where;
  const from = inherited(inputs.work, w.id, true).where;
  const cur = (own ?? from ?? []).map((x) => x.toLowerCase());
  const toggle = (n: string) =>
    set((b) => {
      const base = b.where ?? from ?? [];
      const next = base.some((x) => x.toLowerCase() === n.toLowerCase()) ? base.filter((x) => x.toLowerCase() !== n.toLowerCase()) : [...base, n];
      if (next.length) b.where = next;
      else delete b.where;
    });
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Only while" data-roving>
      {names.map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={cur.includes(n.toLowerCase())}
          onClick={() => toggle(n)}
          className={cn("rounded-md border px-2 py-0.5", cur.includes(n.toLowerCase()) ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
        >
          {n}
        </button>
      ))}
      <span className="text-muted-foreground">{cur.length ? `Only on ${(own ?? from)!.join(" or ")} days${!own && from ? " (from its project)" : ""}.` : "Any day."}</span>
    </div>
  );
}

/** Where it happens: places the plan knows; several = not decided yet. */
export function PlacesField({ w, inputs, set }: { w: Work; inputs: PlanInput; set: SetWork }) {
  const all = (inputs.places ?? []).map((p) => p.name);
  if (!all.length) return <span className="text-xs text-muted-foreground">Add places (Setup → Places) to plan commutes around it.</span>;
  const mine = taskPlaces(inputs, w);
  const reserve = travelReserve(inputs, w);
  const toggle = (p: string) =>
    set((b) => {
      const cur = taskPlaces(inputs, b);
      const next = cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p];
      if (next.length) b.places = next;
      else delete b.places;
    });
  return (
    <div className="flex flex-col gap-1 text-xs" aria-label="Where">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Places" data-roving>
        {all.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={mine.includes(p)}
            onClick={() => toggle(p)}
            className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", mine.includes(p) ? "border-emerald-400 bg-emerald-500/15 text-emerald-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            <MapPin className="size-3" />
            {p}
            {roundTrip(inputs, p) > 0 && <span className="text-[10px] text-muted-foreground">{fmtH(roundTrip(inputs, p) / 60)} there and back</span>}
          </button>
        ))}
      </div>
      {(inputs.commuteWork ?? []).length > 0 && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="On a commute" data-roving>
          {(inputs.commuteWork ?? []).map((c) => {
            const on = onRoute(w.commutes, c.from, c.to);
            return (
              <button
                key={`${c.from}|${c.to}`}
                type="button"
                aria-pressed={on}
                title={`It can be done on the commute ${c.from} → ${c.to} (${fmtH(c.minutes / 60)} of it is time to work, only for tasks allowed there)`}
                onClick={() =>
                  set((b) => {
                    const cur = b.commutes ?? [];
                    const next = on ? cur.filter((r) => !onRoute([r], c.from, c.to)) : [...cur, { from: c.from, to: c.to }];
                    if (next.length) b.commutes = next;
                    else delete b.commutes;
                  })
                }
                className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", on ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
              >
                {c.from} → {c.to}
                <span className="text-[10px] text-muted-foreground">{fmtH(c.minutes / 60)} work</span>
              </button>
            );
          })}
        </div>
      )}
      {/* a commute adds to where it can be done, it never limits it: say so */}
      {whereText(w.places, w.commutes) && <span className="text-muted-foreground">{whereText(w.places, w.commutes)}</span>}
      {mine.length > 1 && w.setTime && <span className="text-muted-foreground">Not decided yet: you pick the place with the time.{reserve > 0 && ` Until then ${fmtH(reserve)} of travel is kept free for it.`}</span>}
      {mine.length > 1 && !w.setTime && <span className="text-muted-foreground">Any of these. Its fixed blocks get commutes to the farthest one.</span>}
      {mine.length === 1 && !w.places?.length && <span className="text-muted-foreground">Its project&apos;s usual place (where its events are).</span>}
      {mine.length === 1 && !w.setTime && <span className="text-muted-foreground">Commutes are added for its set time or fixed blocks.</span>}
    </div>
  );
}

/** Where a task ended up: its next blocks, each a way to that day. */
export function WhereItEndedUp({ blocks, today, onShowDay, max = 4 }: { blocks: PlannedBlock[]; today: ISODate; onShowDay?: (date: ISODate) => void; max?: number }) {
  const [all, setAll] = useState(false);
  if (!blocks.length) return <span className="text-xs text-muted-foreground">Not planned anywhere ahead.</span>;
  // far blocks (planned by week) by month: "~3h in Mar 2027"
  const items = placeItems(blocks);
  const shown = all ? items : items.slice(0, max);
  return (
    <ul className="flex flex-wrap gap-1 text-xs" aria-label="Where it ended up" data-keylist>
      {shown.map((it, i) => {
        const b = "block" in it ? it.block : null;
        return (
        <li key={i}>
          <button
            type="button"
            disabled={!onShowDay}
            onClick={() => onShowDay?.("block" in it ? it.block.date : it.date)}
            title={"month" in it ? `Planned by week this far out, so its days aren't set yet${onShowDay ? ". Show the first" : ""}` : onShowDay ? "Show this day" : undefined}
            className={cn("flex items-center gap-1 rounded border border-border px-1.5 py-0.5 tabular-nums hover:bg-muted disabled:hover:bg-transparent", b?.outside && "border-red-400/60")}
          >
            <CalendarDays className="size-3 text-muted-foreground" />
            {"block" in it ? `${dayLabel(it.block.date, today)} ${toClock(it.block.start)}–${toClock(it.block.end)}` : monthLabel(it)}
            {b?.pinned && <span className="text-[10px] text-muted-foreground">set</span>}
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
let moreRemembered = false;
const moreListeners = new Set<() => void>();
/** Unfold (or fold) More settings in the task panel, open now or next: "Open the task's details" (task-details). */
export function setMoreSettings(open: boolean) {
  if (moreRemembered === open) return;
  moreRemembered = open;
  moreListeners.forEach((f) => f());
}
const subscribeMore = (f: () => void) => {
  moreListeners.add(f);
  return () => void moreListeners.delete(f);
};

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
  const moreOpen = useSyncExternalStore(subscribeMore, () => moreRemembered, () => false);
  const setMoreOpen = setMoreSettings;
  const today = useToday();
  const nowMinute = useNow();
  const { inputs, sched, workId } = p;
  const w = inputs.work.find((x) => x.id === workId);
  const b = sched?.buckets.find((x) => x.id === workId);
  const generated = !w;
  // a summed far task (lazy.ts): several occurrences planned as one this far out; nothing of its own to edit
  const summed = b?.summed;
  const v = viewLog(p.log);
  const done = v.done.has(workId);
  // a far occurrence summed with others of its series (lazy.ts): no bucket of its own; the summed one it's in
  const inSum = !w && !b ? sched?.buckets.find((x) => x.summed?.ids.includes(workId)) : undefined;
  const genName = inSum ? generatedWork(inputs).find((x) => x.id === workId)?.name : undefined;
  const name = w?.name ?? b?.name ?? genName ?? workId;
  const color = w?.color ?? b?.color ?? "#888888";
  const project = projectOf(inputs.work, workId.split("@")[0]);
  const isParent = !!w && hasChildren(inputs.work, w.id);
  const repeating = !!w && (!!w.repeat || ancestors(inputs.work, w.id).some((a) => a.repeat));
  const logged = v.actuals.filter((a) => a.workId === workId).reduce((s, a) => s + a.hours, 0);
  const blocks = plannedBlocks(sched, inputs.work, workId, today);
  // fixing one block of it at a day and time (fixed.ts)
  const fixedBlocks = fixedBlocksOf(p.inputs.locks, workId);
  const [pinDate, setPinDate] = useState(p.block?.date ?? blocks[0]?.date ?? today);
  const [pinStart, setPinStart] = useState(p.block ? toClock(p.block.start) : blocks[0] ? toClock(blocks[0].start) : "17:00");
  const [pinExpand, setPinExpand] = useState(false);
  const [pinHours, setPinHours] = useState(p.block ? (p.block.end - p.block.start) / 60 : b && b.mode === "fixed" && b.demand - logged > 0 ? Math.min(1, Math.max(0.25, Math.ceil((b.demand - logged) * 4) / 4)) : 1);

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
  const where = w ? placeOf(inputs.work, w.id) : { parent: undefined, index: -1, count: 0 };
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
  const notesText = useDraftText(w?.notes ?? "", (v) => set((x) => void (v ? (x.notes = v) : delete x.notes), `notes-${workId}`));
  const replanToday = () => p.update((d) => void (d.replanFrom = today));
  const finish = () => p.record(done ? removeEntries(p.log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date: today })]);
  // an occurrence of a repeating task: the repeat can stop here (core/repeat-stop.ts)
  const series = summed ? null : seriesOf(inputs.work, workId);
  const stopHere = (before: boolean) => {
    if (!series) return;
    const { template, date } = series;
    const stop = stopAt(template, inputs.horizon.start, before ? addDays(date, -1) : date);
    // the first one: nothing is left of it, so the task goes
    if (!stop) return void deleteSeries(template);
    p.update((d) => setStop(d, template.id, stop));
    if (before) p.onClose();
  };
  const deleteSeries = async (t: Work) => {
    if (!(await confirmDelete(t.name, hasChildren(inputs.work, t.id)))) return;
    p.update((d) => {
      const { work, removed } = removeWork(d.work, t.id);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId.split("@")[0]));
    });
    p.onClose();
  };
  const remove = async () => {
    if (generated || workId.includes("@")) {
      p.update((d) => {
        d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
        d.locks = d.locks.filter((l) => l.workId !== workId);
      });
      p.onClose();
      return;
    }
    if (!(await confirmDelete(name, isParent))) return;
    p.update((d) => {
      const { work, removed } = removeWork(d.work, workId);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId));
    });
    p.onClose();
  };

  const rows: [string, React.ReactNode][] = [];
  // done: the time it took (a project: its tasks' time too), not what's left of an estimate that's gone
  if (done) {
    const ids = w ? subtreeIds(inputs.work, w.id) : new Set([workId]);
    const spent = v.actuals.filter((a) => ids.has(a.workId) || ids.has(a.workId.split("@")[0])).reduce((s, a) => s + a.hours, 0);
    rows.push(["Completed", spent > 0 ? `${fmtH(spent)} spent${isParent ? " (with its tasks)" : ""}` : "no time logged"]);
  } else if (b && b.mode === "fixed") rows.push(["Progress", `${fmtH(logged)} of ${fmtH(b.demand)}${b.shortfall >= 0.25 ? ` · ${fmtH(b.shortfall)} short` : ""}`]);
  // the exam of its project (an event or a marker linked to it): its date and how far it is (project-link.ts)
  const exam = examOfTask(inputs, workId.split("@")[0], today);
  if (exam)
    rows.push([
      "Exam",
      p.onShowDay ? (
        <button key="exam" type="button" className="text-left underline-offset-2 hover:underline" title="Show this day" onClick={() => p.onShowDay!(exam.date)}>
          {examText(exam, today)}
        </button>
      ) : (
        examText(exam, today)
      ),
    ]);
  if (b?.deadline && !w?.setTime) rows.push(["Window", `${formatShort(b.from)} – ${withTime(formatShort(b.deadline), b.deadlineTime)}${b.to < b.deadline ? ` (planned to finish ${formatShort(b.to)})` : ""}`]);
  // due (or starting) after the plan ends: kept, but not planned until the plan reaches it
  const after = sched?.afterEnd?.find((a) => a.workId === workId);
  if (after && !done)
    rows.push([
      "Not planned",
      <span key="ae" className="text-sky-300">
        {afterEndNote(after, inputs.horizon.end).replace(/^Not planned: /, "")}
      </span>,
    ]);
  // past its deadline it gets no more time: say so, and what still works
  const due = overdueIds(inputs, p.log, today, nowMinute).has(workId) ? (b?.deadline ?? (w && deadlineOf({ ...inputs, now: { date: today } }, w))) : undefined;
  if (due)
    rows.push([
      "Overdue",
      <span key="o" className="text-amber-300">
        it was due {withTime(formatShort(due), b?.deadlineTime ?? w?.deadlineTime)} and isn&apos;t done. {b ? "Fix a block below to still do it" : "Plan it (Status: planned)"}{generated ? ", or remove this one" : ", or give it a new deadline"}.
      </span>,
    ]);
  // its repeating group is held up by an occurrence that was missed (the group's panel, or one of its occurrences')
  const waits = done ? undefined : waitingGroups(inputs, sched, today).find((g) => g.id === workId || (workId.includes("@") && subtreeIds(inputs.work, g.id).has(workId.split("@")[0])));
  if (waits) rows.push(["Waiting", <WaitingNote key="waits" g={waits} update={p.update} />]);
  if (inSum)
    rows.push([
      "Planned with",
      <span key="insum" data-testid="in-summed-note">
        {inSum.name} (~{fmtH(inSum.allocated)}): planned by week this far out. It gets its own days once it&apos;s within the next weeks, or when you log, fix, finish or remove it.
      </span>,
    ]);
  if (summed && b) {
    const n = summed.ids.length;
    rows.push([
      "Summed",
      <span key="sum" data-testid="summed-note">
        {n} {n === 1 ? "occurrence" : "occurrences"}, ~{fmtH(b.allocated)} {b.from === b.deadline ? `on ${formatShort(b.from)}` : `in ${formatShort(b.from)} – ${formatShort(b.deadline)}`}: planned by week this far out, so its days are rough. Each gets its own days once it&apos;s within the next weeks.
      </span>,
    ]);
  }
  if (done) rows.push(["Status", "done"]);
  else if (w?.status && w.status !== "next") rows.push(["Status", w.status]);
  const fixedHours = w && w.demand.kind === "fixed" && !isParent ? w.demand.hours : null;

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
        <div className="flex items-start gap-2">
          <span className="mt-2 inline-block size-3 shrink-0 rounded-full" style={{ background: color }} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {w && !generated ? (
              // where it is in the tree: its parents, its place among their parts, and moving it
              <span className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground" role="toolbar" aria-label="Where it is">
                <span className="truncate" title="Where it is in Tasks">
                  {ancestors(inputs.work, w.id).reverse().map((a) => a.name).join(" › ") || "Top level"}
                  {where.count > 1 && ` · ${where.index + 1} of ${where.count}`}
                </span>
                <button type="button" aria-label="Move up" title="Move up (past its first sibling, into the project or group above)" disabled={!moveTarget(inputs.work, [w.id], -1)} className="rounded px-0.5 hover:text-foreground disabled:opacity-30" onClick={() => p.update((d) => void (d.work = moveWork(d.work, w.id, -1)))}>
                  <ArrowUp className="size-3" />
                </button>
                <button type="button" aria-label="Move down" title="Move down (past its last sibling, into the project or group below)" disabled={!moveTarget(inputs.work, [w.id], 1)} className="rounded px-0.5 hover:text-foreground disabled:opacity-30" onClick={() => p.update((d) => void (d.work = moveWork(d.work, w.id, 1)))}>
                  <ArrowDown className="size-3" />
                </button>
                <button type="button" className="rounded px-1 underline-offset-2 hover:text-foreground hover:underline" onClick={() => setPlacing(true)}>
                  Move to…
                </button>
              </span>
            ) : (
              project && project.id !== workId.split("@")[0] && <span className="text-[11px] text-muted-foreground">{project.name}</span>
            )}
            {w && !generated ? (
              <input
                data-task-name={w.id}
                value={nameText.value}
                onChange={nameText.onChange}
                onBlur={nameText.onBlur}
                className="w-full rounded border border-transparent bg-transparent px-1 text-base font-semibold hover:border-border focus:border-border focus:outline-none"
                aria-label="Name"
              />
            ) : (
              <h3 className="text-base leading-snug font-semibold break-words">
                <TaskName info={taskInfoLookup(inputs, sched)(workId, name)} />
              </h3>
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
          {rows.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {rows.map(([k, val], i) => (
                <Fragment key={i}>
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="tabular-nums">{val}</dd>
                </Fragment>
              ))}
            </dl>
          )}
          <ActionButtons actions={p.blockActions?.filter((a) => a.of === "task")} />
          {!w?.reminder && !hasChildren(inputs.work, workId) && !v.done.has(workId) && (
            <Button size="xs" variant="outline" className="self-start" title="Focus and rest, with its time filled in: what's left of its block, or its next block's length" onClick={() => runCommandOn("pomodoro-start", workId)}>
              <Timer /> Pomodoro for this
            </Button>
          )}
        </div>

        {/* a reminder: done for today (a repeating one comes back on its next day), as Today's checklist ticks it */}
        {w?.reminder && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Today">
            {(() => {
              const on = doneToday(w, today, v);
              const k = km.keys("cmd:task-done")[0] ?? km.keys("cmd:task-done-today")[0];
              return (
                <Button size="xs" variant={on ? "outline" : "default"} onClick={() => p.record(toggleDoneToday(p.log, w, today))} title={countsFromDone(w) ? `Ticked for today; the next one is ${w.repeat!.every === 1 ? "tomorrow" : `${w.repeat!.every} days from today`}` : w.repeat ? "Ticked for today; it comes back on its next day" : "Marks the reminder done"}>
                  {on ? "Undo: done for today" : <><Check /> Done for today</>}
                  {k && <Keycap combo={k} className="ml-1" />}
                </Button>
              );
            })()}
          </div>
        )}

        {!w?.reminder && (
          <Section label="Where it ended up">
            <WhereItEndedUp blocks={blocks} today={today} onShowDay={p.onShowDay} />
          </Section>
        )}

        {w && !generated && !done && !isParent && <KindField w={w} set={set} today={today} />}
        {w && !generated && !done && w.reminder && (
          <>
            <ReminderFields w={w} set={set} today={today} inputs={inputs} update={p.update} ticks={v.ticks} />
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
            {fixedHours !== null && (
              <Section label="How long">
                <DurationField value={fixedHours} min={0.25} max={24} onChange={(h) => set((x) => void (x.demand = { ...(x.demand.kind === "fixed" ? x.demand : {}), kind: "fixed", hours: h }), `len-${workId}`)} className="w-24" aria-label="How long" />
              </Section>
            )}
            {!isParent && (
              <Section label="When">
                <WhenField w={w} set={set} today={today} replanToday={replanToday} repeats={repeating} />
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
            {!isTimed(w) && !w.setTime?.date && (
              <Section label="Deadline">
                <div className="flex items-center gap-1">
                  <DateField className="w-36" value={w.deadline ?? ""} onChange={(v) => set((x) => void (v ? (x.deadline = v) : delete x.deadline))} aria-label="Deadline" refs={taskDayRefs(inputs, w, "deadline", set)} />
                  {w.deadline && (
                    <Button size="xs" variant="ghost" onClick={() => set((x) => setDay(x, "deadline", undefined))} title="Remove the deadline">
                      Clear
                    </Button>
                  )}
                </div>
                {(() => {
                  const due = w.reminder ? null : dueBeforeExam(inputs, w.id, today);
                  return due && refOf(w, "deadline")?.id !== due.exam.id ? (
                    <Button size="xs" variant="outline" className="self-start" onClick={() => set((x) => setDay(x, "deadline", due.date, due.ref))} title="Due the day before it, and moving with it">
                      Due before {due.exam.title} · {formatShort(due.exam.date)}
                    </Button>
                  ) : null;
                })()}
                {refOf(w, "deadline") && <span className="text-[11px] text-sky-200/80">follows {refText(refOf(w, "deadline")!, inputs)}</span>}
                {(() => {
                  const time = refOf(w, "deadline") && w.deadline ? deadlineTimeOf({ ...inputs, now: { date: today } }, w) : undefined;
                  return time ? <span className="text-[11px] text-sky-200/80">due {dueWords(inputs, w.id, w.deadline!, time)}</span> : null;
                })()}
              </Section>
            )}
            <label className="flex items-center gap-2 text-xs">
              <Switch checked={w.essential ?? !!w.setTime} onCheckedChange={(c) => set((x) => void (x.essential = c))} aria-label="Essential" />
              Essential <span className="text-muted-foreground">({w.essential === undefined && w.setTime ? "on because it has a set time" : "never what gets cut first"})</span>
            </label>
            {!isParent && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={!!w.doneWhenOver} onChange={(e) => set((x) => void (e.target.checked ? (x.doneWhenOver = true) : delete x.doneWhenOver))} />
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
                onChange={(e) => set((x) => void (e.target.value ? (x.link = e.target.value) : delete x.link), `link-${workId}`)}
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

        {!done && !summed && !w?.setTime && !w?.reminder && !(w && hasChildren(inputs.work, workId)) && (
          <Section label="Fixed blocks">
            {fixedBlocks.length > 0 ? (
              <ul className="flex flex-wrap gap-1 text-xs" aria-label="Fixed blocks">
                {fixedBlocks.map((l, i) => (
                  <li key={i} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 tabular-nums">
                    {dayLabel(l.date, today)} {l.start ? `${l.start} · ${fmtH(l.hours)}` : `· ${fmtH(l.hours)} held`}
                    {l.slot && <span className="text-[10px] text-muted-foreground">time range</span>}
                    <button
                      type="button"
                      aria-label={`Unfix ${l.date} ${l.start ?? ""}`}
                      title={l.slot ? "Remove the time range this came from" : "Unfix: shed decides that day again"}
                      className="text-muted-foreground hover:text-red-300"
                      onClick={() => p.update((d) => (l.slot ? removeSlot(d, l.slot) : unfixBlock(d, workId, l.date, l.start, today)))}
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
              <Button size="xs" variant="outline" onClick={() => p.update((d) => fixBlock(d, sched, { workId, date: pinDate, start: pinStart, hours: pinHours }, today))}>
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
          {summed && p.onJump && (summed.parent || inputs.work.some((x) => x.id === summed.series)) && (
            <Button size="sm" variant="outline" onClick={() => p.onJump!(inputs.work.some((x) => x.id === summed.series) ? summed.series : summed.parent!)} title="Its repeating task or project in Projects">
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
        <PlaceDialog open={placing} onOpenChange={setPlacing} work={inputs.work} id={w.id} name={w.name} onPlace={(parent, before) => p.update((d) => void (d.work = placeWork(d.work, w.id, parent, before)))} />
      )}
    </>
  );
}

/**
 * Planned task or reminder (core/reminders.ts): a reminder is the same task,
 * seen and ticked in Today, never planned.
 */
function KindField({ w, set, today }: { w: Work; set: SetWork; today: ISODate }) {
  const on = !!w.reminder;
  const choose = (reminder: boolean) =>
    set((b) => {
      if (reminder) {
        b.reminder = b.reminder ?? {};
        // it takes no planned time (only its own minutes, set below)
        b.demand = { kind: "fixed", hours: 0 };
        // a due date becomes the reminder's day (not a repeat's "until")
        if (b.deadline) {
          const [day, ref] = [b.start ? undefined : b.deadline, b.start ? undefined : refOf(b, "deadline")];
          if (day) setDay(b, "start", day, ref);
          setDay(b, "deadline", undefined);
        }
        // what only planning uses goes; the rest (repeat, dates, waits for) stays
        delete b.setTime;
        delete b.pickDay;
        delete b.today;
        // a reminder is never planned, so it never waits in the inbox
        if (b.status === "inbox" || b.status === "backlog") delete b.status;
        if (b.repeat && !b.start) b.start = today;
      } else {
        delete b.reminder;
        // a planned task repeats on its dates
        if (b.repeat) b.repeat = onItsDates(b.repeat);
        if (b.demand.kind === "fixed" && b.demand.hours === 0) b.demand = { ...b.demand, hours: 1 };
      }
    });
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
          onClick={() => on !== k && choose(k)}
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
  const how = !r ? "once" : r.weekdays?.length ? "weekdays" : "days";
  const choose = (k: typeof how) =>
    set((b) => {
      if (k === "once") delete b.repeat;
      else if (k === "days") b.repeat = { every: b.repeat && !b.repeat.weekdays ? b.repeat.every : 7 };
      else b.repeat = { every: 7, window: 0, weekdays: b.repeat?.weekdays ?? [weekdayIndex(b.start ?? today)] };
      if (k !== "once" && !b.start) b.start = today;
    });
  const next = nextDue(w, today, inputs.horizon.start, ticks);
  const fromDone = countsFromDone(w);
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
            onClick={() => how !== k && choose(k)}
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
              if (n >= 1 && n <= 365) set((b) => void (b.repeat = { ...b.repeat!, every: n }), `rem-every-${w.id}`);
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
              onClick={() => fromDone !== k && set((b) => setFromDone(b, k))}
              className={cn("rounded-md border px-2 py-1", fromDone === k ? "border-violet-400 bg-violet-500/15 text-violet-100" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {how === "weekdays" && r && <DayChips value={r.weekdays ?? []} onChange={(v) => v.length && set((b) => void (b.repeat = { ...b.repeat!, weekdays: v }))} />}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">{how === "once" ? "On" : "Starting"}</span>
        <DateField className="w-36" value={w.start ?? ""} onChange={(v) => set((b) => void (v ? (b.start = v) : delete b.start))} aria-label={how === "once" ? "Day" : "Starting"} refs={taskDayRefs(inputs, w, "start", set)} />
        {how === "once" && !w.start && <span className="text-muted-foreground">no day: shows until ticked</span>}
        {how !== "once" && next && <span className="text-muted-foreground">{next < today ? `due since ${formatShort(next)}` : `next ${next === today ? "today" : formatShort(next)}`}</span>}
      </div>
      {how !== "once" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Until</span>
          <DateField className="w-36" value={w.deadline ?? ""} onChange={(v) => set((b) => void (v ? (b.deadline = v) : delete b.deadline))} aria-label="Until" refs={taskDayRefs(inputs, w, "deadline", set)} />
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
            if (m >= 0 && m <= 240) set((b) => void (b.reminder = m ? { minutes: m } : {}), `rem-min-${w.id}`);
          }}
          className={cn(small, "w-16")}
          aria-label="Minutes it takes"
        />
        min <span className="text-muted-foreground">(come off that day; never planned)</span>
      </label>
      <p className="text-muted-foreground">
        {how === "once" ? "Shows in Today from its day until you tick it." : fromDone ? `Shows in Today from its day until you tick it, however late; the next one comes ${r!.every === 1 ? "the day" : `${r!.every} days`} after that.` : "Shows in Today on each of its days, and stays until you tick it or the next one is due."} Waits for, project and notes: More settings below.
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

/** "Tue 14:00" for the next block, or null. */
export function nextBlockLabel(blocks: PlannedBlock[], today: ISODate): string | null {
  const b = blocks[0];
  return b ? (b.rough ? `in ${formatMonth(b.date)}` : `${dayLabel(b.date, today)} ${toClock(b.start)}`) : null;
}



/** Compact, for a row: "today 14:00", "Tue 14:00" within the week, else "Dec 31"; "~Mar 2027" when planned by week. */
export function shortBlockLabel(b: Pick<PlannedBlock, "date" | "start" | "rough">, today: ISODate): string {
  if (b.rough) return `~${formatMonth(b.date)}`;
  const near = b.date >= today && b.date <= addDays(today, 6);
  return near ? `${shortDay(b.date, today)} ${toClock(b.start)}` : shortDay(b.date, today);
}

/** "today", "Tue" within the week, else "Dec 31". */
export function shortDay(d: ISODate, today: ISODate): string {
  if (d === today) return "today";
  return d > today && d <= addDays(today, 6) ? WEEKDAY_SHORT[weekdayIndex(d)] : formatShort(d);
}
