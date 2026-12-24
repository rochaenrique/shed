"use client";

import { usualTime } from "@/core/events";
import { DateField, TimeField } from "./pickers";
import { CalendarX, Flag, Sparkles, Undo2 } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { eventShown } from "@/logic/routine-filter";
import { useDatesShape, useHiddenCategories } from "./use-stores";
import { RoutineFilter } from "./routine-filter-bar";
import { claimSelection, releaseSelection } from "@/logic/selection-owner";
import { InSelection, useInSelection } from "./selection-slot";
import { Button } from "@/components/ui/button";
import { categoryColor } from "@/core/categories";
import { dayRule, dayTint, ruleColor } from "@/core/color-rules";
import { ColorRulesPanel } from "./color-rules-panel";
import { addDays, addMonths, daysBetweenInclusive, formatMonth, formatShort, weekdayIndex, weekStart, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { generatedWork } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { MARKER_KINDS } from "@/core/markers";
import { findProject } from "@/core/projects";
import { parseScheduleCommand } from "@/core/schedule-command";
import { applyEdit, describeEdit, moveDayProblem, previewEdits, scheduleBase, scheduleDays, type DayOccurrence, type ScheduleDay, type ScheduleEdit } from "@/core/schedule-edits";
import type { CalendarEvent, Marker, PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { itemAt, revealAt, useKeepKeys, useRows } from "@/lib/windowed";
import { farMonthHours } from "@/core/far-view";
import { fmtH, type Schedule } from "@/core/schedule";
import { DateNav } from "./date-nav";
import { DurationField, InfoTip } from "./fields";
import { uid } from "@/logic/ids";
import { actionOf } from "@/logic/keymap";
import { ExpandableRange } from "./time-range-field";
import type { Mutator } from "@/logic/session";
import { useUndoNote } from "./use-undo-note";
import { DatesWeek } from "./dates-week";
import { setDatesShape } from "@/logic/calendar-shape";
import { OverlapPrompt, RoutinePrompts, routineColor } from "./routines-section";
import { DEFAULT_ROUTINE, rangeOverlaps, routineList, routineName } from "@/core/routines";
import { PlaceSelect } from "./places-section";
import { matchesFind, useFindBox, useFindMoves } from "./view-find";
import type { Marks } from "@/core/block-marks";
import { FADED, MARKED_INSIDE, showBlock, useMarkGo, useMarks } from "./block-marks";
import { dayMark } from "./mark-label";
import { useToday } from "./use-now";

type Selection = { type: "day"; date: ISODate } | { type: "occ"; eventId: string; date: ISODate } | { type: "range"; from: ISODate; to: ISODate } | null;

const longDay = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hoursText = (h: number) => `${+h.toFixed(2)}h`;
/** the weekday names stuck over the days, and a week's height until it has been drawn */
const HEAD_H = 25;
const WEEK_H = 150;
const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

/** Find in this view: an occurrence, or what's the day's own (a marker, a holiday, a change). */
const finds = (q: string, ...texts: (string | null | undefined)[]) => matchesFind(q, ...texts.map((t) => t ?? undefined));
const occFinds = (o: DayOccurrence, q: string) => finds(q, o.title, o.category, o.kind, o.topic, o.place, o.project);
const dayFinds = (d: ScheduleDay, q: string) =>
  d.markers.some((m) => finds(q, m.title, m.kind)) || d.holidays.some((h) => finds(q, h.label, ...h.categories)) || d.exceptions.some((x) => finds(q, x.label));
/** What the calendar shows: whole weeks, one more on each side of the plan. */
const calendarSpan = (inputs: PlanInput): [ISODate, ISODate] => [weekStart(addDays(inputs.horizon.start, -7)), addDays(weekStart(inputs.horizon.end), 13)];
/** Drawn, by the category filter (routine-filter.ts)? */
const occShown = (o: DayOccurrence, events: Map<string, CalendarEvent>, hidden: ReturnType<typeof useHiddenCategories>, work: Work[]) => {
  const ev = events.get(o.eventId);
  return !ev || eventShown(hidden, ev, work);
};

/**
 * The Calendar (one calendar for dates): every day of the plan with its
 * free time, classes and events, holidays and markers. Click a class to
 * cancel it, change its hours or replace it with a test; click a day for its
 * hours, markers and reminders; drag across days for holidays, trips and
 * short days; or type the change. Every change shows what it does to the
 * generated tasks and the time before it is applied.
 */
export function ScheduleView({
  inputs,
  update,
  onUndo,
  focus,
  onRoutine,
  sched = null,
  log,
}: {
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  onUndo?: () => void;
  /** open this class (from the ↻ on a generated task) or, with no event, this day; `n` changes on each request */
  focus?: { eventId?: string; date: string; n: number } | null;
  /** open an event's definition (every week) in the Weekly routine */
  onRoutine?: (eventId: string) => void;
  /** the plan, for what a month planned by week holds */
  sched?: Schedule | null;
  /** what was ticked: a reminder counted from when it's done takes its minutes off the days that follow from it */
  log?: LogEntry[];
}) {
  const today = useToday();
  const focused = (f: NonNullable<typeof focus>): Selection => (f.eventId ? { type: "occ", eventId: f.eventId, date: f.date } : { type: "day", date: f.date });
  const [sel, setSel] = useState<Selection>(focus ? focused(focus) : null);
  // a month of days, or one week at clock times
  const layout = useDatesShape();
  const [shownWeek, setShownWeek] = useState(() => weekStart(focus?.date ?? (today >= inputs.horizon.start ? today : inputs.horizon.start)));
  const [seenFocus, setSeenFocus] = useState(focus?.n);
  if (focus && focus.n !== seenFocus) {
    setSeenFocus(focus.n);
    setSel(focused(focus));
    setShownWeek(weekStart(focus.date));
  }
  const [drag, setDrag] = useState<{ a: ISODate; b: ISODate } | null>(null);
  const [pending, setPending] = useState<ScheduleEdit[] | null>(null);
  const [done, setDone] = useUndoNote(inputs);

  const [from, to] = calendarSpan(inputs);
  const eventById = new Map(inputs.events.map((e) => [e.id, e]));
  // every week of the plan, by its Monday; only those in and near sight are worked out and drawn (lib/windowed.ts)
  const mondays = Array.from({ length: daysBetweenInclusive(from, to) / 7 }, (_, i) => addDays(from, i * 7));
  const grid = useRef<HTMLDivElement>(null);
  const { offsets, first, end } = useRows(grid, mondays, WEEK_H, HEAD_H);
  const ticks = useMemo(() => log && viewLog(log).ticks, [log]);
  const base = scheduleBase({ ...inputs, ticks, now: { date: today, minute: 0 } }, from, to);
  const weeks = mondays.slice(first, end).map((m) => scheduleDays(inputs, m, addDays(m, 6), base));
  const inGrid = (d: ISODate) => d >= from && d <= to;
  const weekOf = (d: ISODate) => Math.max(0, Math.min(mondays.length - 1, Math.floor((daysBetweenInclusive(from, d) - 1) / 7)));
  const reveal = (d: ISODate, where: "start" | "nearest") => {
    const el = grid.current;
    if (!el) return;
    const i = weekOf(d);
    // a week that's drawn is where it is; one that isn't, where it will be
    const row = el.querySelector(`[data-row="${mondays[i]}"]`)?.getBoundingClientRect();
    if (row) revealAt(el, "y", row.top - el.getBoundingClientRect().top, row.height, where, HEAD_H);
    else revealAt(el, "y", offsets[i], offsets[i + 1] - offsets[i], where, HEAD_H);
  };
  // opened at the day asked for, else today; another day asked for from elsewhere is gone to, drawn or not
  const shownFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    // One week has no days to scroll: they start there when they're back
    if (layout !== "month") return void (shownFocus.current = null);
    const n = focus?.n ?? 0;
    if (shownFocus.current === n || !grid.current?.getClientRects().length) return;
    // the week before it stays in sight
    reveal(addDays(shownFocus.current === null && !focus ? today : (focus?.date ?? today), -7), "start");
    shownFocus.current = n;
  });
  // the month in sight, for the bar over the days: the first whole week's
  const [topWeek, setTopWeek] = useState(0);
  useEffect(() => {
    const box = grid.current?.parentElement;
    if (!box) return;
    const on = () => setTopWeek(itemAt(offsets, box.scrollTop + WEEK_H / 2));
    on();
    box.addEventListener("scroll", on, { passive: true });
    return () => box.removeEventListener("scroll", on);
  });
  const keepKeys = useKeepKeys(grid);
  const atDate = layout === "month" ? addDays(mondays[Math.min(topWeek, mondays.length - 1)], 6) : addDays(shownWeek, 6);
  const farHours = farMonthHours(sched, atDate);

  const apply = (edits: ScheduleEdit[]) => {
    update((d) => {
      for (const e of edits) applyEdit(d, e, uid);
    });
    setDone(edits.length === 1 ? describeEdit(inputs, edits[0]) : `${edits.length} changes`);
    setPending(null);
  };
  const ask = (edits: ScheduleEdit[]) => {
    setDone(null);
    setPending(edits);
  };
  const select = (s: Selection) => {
    setSel(s);
    setPending(null);
  };
  // something picked or asked: the Selection view shows it (selection-slot.tsx)
  const inSelection = useInSelection();
  // closed (its tab, its layout): what it showed in Selection goes with it
  useEffect(() => () => releaseSelection("dates"), []);
  useEffect(() => {
    if (sel || pending) claimSelection("dates");
    else releaseSelection("dates");
  }, [sel, pending]);

  // dragging across days selects a range; a click without moving selects the day
  useEffect(() => {
    if (!drag) return;
    const up = () => {
      const [a, b] = drag.a <= drag.b ? [drag.a, drag.b] : [drag.b, drag.a];
      setDrag(null);
      select(a === b ? { type: "day", date: a } : { type: "range", from: a, to: b });
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [drag]);
  const inDrag = (d: ISODate) => !!drag && d >= (drag.a < drag.b ? drag.a : drag.b) && d <= (drag.a < drag.b ? drag.b : drag.a);
  const isSel = (d: ISODate) => (sel?.type === "day" && sel.date === d) || (sel?.type === "range" && d >= sel.from && d <= sel.to);

  // the keyboard (keymap scope "grid", as every grid): one Tab stop; arrows a day, up and down a week;
  // Shift+arrows a range from where it started; Space or Enter picks the day or the range, as a drag does
  const [kb, setKb] = useState<{ cur: ISODate; anchor: ISODate } | null>(null);
  const startDay = sel && sel.type !== "range" ? sel.date : sel?.type === "range" ? sel.from : inGrid(today) ? today : from;
  const kbCurShown = kb && inGrid(kb.cur) ? kb.cur : startDay;
  const kbAnchorShown = kb && inGrid(kb.anchor) ? kb.anchor : kbCurShown;
  // the Tab stop: the cursor's day, or one in sight when that one isn't drawn
  const curWeek = weekOf(kbCurShown);
  const stopDay = curWeek >= first && curWeek < end ? kbCurShown : mondays[Math.min(topWeek + 1, end - 1)];
  const inKb = (d: ISODate) => {
    const [x, y] = kbAnchorShown < kbCurShown ? [kbAnchorShown, kbCurShown] : [kbCurShown, kbAnchorShown];
    return x !== y && d >= x && d <= y;
  };
  // keys faster than a render (a quick Shift+→ →, or a held key) go on from the last key, not the last render
  const kbPending = useRef<{ cur: ISODate; anchor: ISODate } | null>(null);
  const focusWanted = useRef<ISODate | null>(null);
  useEffect(() => {
    kbPending.current = null;
  });
  const onCalendarKey = (e: React.KeyboardEvent) => {
    // keys on a class inside a day are that class's
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).matches("[data-day-cell]")) return;
    const kbCur = kbPending.current?.cur ?? kbCurShown;
    const kbAnchor = kbPending.current?.anchor ?? kbAnchorShown;
    const a = actionOf(e.nativeEvent, "grid");
    if (!a) return;
    const step: Record<string, number> = { left: -1, right: 1, up: -7, down: 7 };
    const m = a.match(/^grid-(extend-)?(left|right|up|down)$/);
    const go = (d: ISODate, stretch: boolean) => {
      if (!inGrid(d)) return;
      kbPending.current = { cur: d, anchor: stretch ? kbAnchor : d };
      setKb(kbPending.current);
      // only the last key's focus: an earlier one landing late would pull the cursor back (focus sets it)
      focusWanted.current = d;
      reveal(d, "nearest");
      requestAnimationFrame(() => {
        if (focusWanted.current !== d) return;
        focusWanted.current = null;
        grid.current?.querySelector<HTMLElement>(`[data-day-cell="${d}"]`)?.focus();
      });
    };
    if (m) go(addDays(kbCur, step[m[2]]), !!m[1]);
    else if (a === "grid-page-up" || a === "grid-page-down") go(addMonths(kbCur, a === "grid-page-up" ? -1 : 1), false);
    else if (a === "grid-start" || a === "grid-end") go(addDays(kbCur, a === "grid-start" ? -weekdayIndex(kbCur) : 6 - weekdayIndex(kbCur)), e.shiftKey);
    else if (a === "grid-apply") {
      const [x, y] = kbAnchor < kbCur ? [kbAnchor, kbCur] : [kbCur, kbAnchor];
      select(x === y ? { type: "day", date: x } : { type: "range", from: x, to: y });
      kbPending.current = { cur: kbCur, anchor: kbCur };
      setKb(kbPending.current);
    } else if (a === "grid-cancel" && kbAnchor !== kbCur) setKb((kbPending.current = { cur: kbCur, anchor: kbCur }));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // the selection may have left the calendar (undo, a new plan range)
  const selDay = sel && sel.type !== "range" && inGrid(sel.date) ? scheduleDays(inputs, sel.date, sel.date, base)[0] : undefined;
  const shown: Selection = sel && sel.type !== "range" && !selDay ? null : sel;

  // a colour rule wins over the project's and the category's colour
  const colorOf = (o: DayOccurrence) => ruleColor(inputs.colorRules, o) ?? (o.project ? findProject(inputs.work, o.project)?.color : undefined) ?? categoryColor(o.category);

  // every block of what's marked (block-marks.ts): no task blocks are drawn here, so the days that have some say so;
  // next / previous go to the day
  const marks = useMarks(inputs, sched);
  useMarkGo((go) => {
    setShownWeek(weekStart(go.date));
    if (layout !== "month" || !inGrid(go.date)) return;
    reveal(go.date, "nearest");
    setKb({ cur: go.date, anchor: go.date });
    showBlock(grid.current, () => grid.current?.querySelector<HTMLElement>(`[data-day-cell="${go.date}"]`));
  });

  // Find in this view: what doesn't match fades, and the search goes through every week, not only those drawn: a day
  // when it's the day's own (a holiday, a marker), and each event in it. It starts at the first from today on
  const calendarRef = useRef<HTMLDivElement>(null);
  const hiddenNow = useHiddenCategories();
  const box = useFindBox("calendar");
  const inDays = layout === "month" && !!box.query;
  const every = useMemo(() => (inDays ? scheduleDays(inputs, ...calendarSpan(inputs)) : []), [inDays, inputs]);
  const hits = every.flatMap((d) => [
    ...(dayFinds(d, box.query) ? [d.date] : []),
    ...d.occurrences.filter((o) => occFinds(o, box.query) && occShown(o, eventById, hiddenNow, inputs.work)).map((o) => `${d.date}|${o.eventId}`),
  ]);
  const find = useFindMoves(
    box,
    calendarRef,
    layout === "month"
      ? {
          keys: hits,
          start: hits.find((k) => k.slice(0, 10) >= today) ?? hits[0],
          reveal: (k) => reveal(k.slice(0, 10), "nearest"),
          el: (k) => {
            const cell = grid.current?.querySelector<HTMLElement>(`[data-day-cell="${k.slice(0, 10)}"]`);
            return k.length === 10 ? cell : cell?.querySelector<HTMLElement>(`[data-occ="${CSS.escape(k.slice(11))}"]`);
          },
        }
      : {},
  );

  return (
    <div className="mx-auto flex h-full w-full max-w-[1500px] flex-col gap-3 p-4">
      <span className="text-xs text-muted-foreground">Your days as they really fall: the weekly routine with its holidays, trips, cancelled classes, tests and markers.</span>
      <CommandBox inputs={inputs} today={today} onApply={apply} />
      <RoutinePrompts inputs={inputs} onAsk={ask} />
      <ColorRulesPanel inputs={inputs} update={update} />
      {done && (
        <p className="flex items-center gap-2 text-xs text-emerald-300" role="status">
          Done: {done}.
          {onUndo && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                onUndo();
                setDone(null);
              }}
            >
              <Undo2 /> Undo
            </Button>
          )}
          <span className="text-muted-foreground">(Ctrl+Z)</span>
        </p>
      )}
      <div className={cn("grid flex-1 gap-4", !inSelection && "@3xl:grid-cols-[minmax(0,1fr)_380px]")}>
        <div ref={calendarRef} className="flex min-w-0 flex-col select-none" aria-label="Schedule calendar">
          {find.bar}
          <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <div className="flex rounded-md bg-muted p-0.5 text-xs" role="tablist" aria-label="Calendar layout">
              {(["month", "week"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  role="tab"
                  aria-selected={layout === l}
                  onClick={() => setDatesShape(l)}
                  className={cn("rounded px-2 py-0.5", layout === l ? "bg-background text-foreground shadow-sm" : "hover:text-foreground")}
                >
                  {l === "month" ? "Days" : "One week"}
                </button>
              ))}
            </div>
            <DateNav
              view="calendar"
              at={atDate}
              from={from}
              to={to}
              onGo={(d) => {
                if (layout !== "month") return setShownWeek(weekStart(d));
                reveal(d, "start");
                // the keys go on from there
                setKb({ cur: d, anchor: d });
              }}
            />
            {farHours !== null && (
              <span className="tabular-nums" data-testid="calendar-far" title="This month is planned by week: its work gets its own days nearer the date">
                ~{fmtH(farHours)} planned in {formatMonth(atDate)}
              </span>
            )}
            <span>{layout === "month" ? "Click a class or a day · drag across days for holidays, trips and short days" : "The week as it really falls: changes, holidays, routines moved to fit, commutes"}</span>
            <RoutineFilter events={inputs.events} work={inputs.work} />
            <InfoTip label="About the calendar">
              Each day shows the time you have for work (after classes and events), its classes and events, holidays and markers. Shaded days are outside the plan. Amber hours mean that day has a change of its own.
            </InfoTip>
          </div>
          {layout === "week" ? (
            <DatesWeek
              inputs={inputs}
              query={box.query}
              marks={marks}
              week={shownWeek}
              onWeek={setShownWeek}
              today={today}
              colorOf={(o) => colorOf({ ...o, kind: inputs.events.find((e) => e.id === o.eventId)?.kind, project: o.project ?? null } as unknown as DayOccurrence)}
              selected={sel?.type === "occ" ? { eventId: sel.eventId, date: sel.date } : null}
              onOcc={(eventId, date) => eventId && select({ type: "occ", eventId, date })}
              onDay={(date) => select({ type: "day", date })}
            />
          ) : (
          <>
          {/* the days scroll in a box of their own, from the plan's start to its end, under the names of the weekdays */}
          <div className="relative min-h-[26rem] flex-1">
          <div className="absolute inset-0 overflow-y-auto rounded-md border border-border [overflow-anchor:none]" style={{ scrollPaddingTop: HEAD_H }} data-testid="calendar-days">
          <div className="sticky top-0 z-10 grid grid-cols-7 gap-px border-b border-border bg-background text-center text-[11px] text-muted-foreground" style={{ height: HEAD_H }}>
            {WEEKDAY_SHORT.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div ref={grid} className="outline-none" style={{ paddingTop: offsets[first], paddingBottom: offsets[mondays.length] - offsets[end] }} role="grid" aria-label="Days" aria-rowcount={mondays.length} onKeyDown={onCalendarKey} {...keepKeys}>
            {weeks.map((week) => (
            <div key={week[0].date} data-row={week[0].date} role="row" className="grid grid-cols-7 gap-px border-b border-border bg-border">
            {week.map((day) => (
              <DayCell
                key={day.date}
                query={box.query}
                marks={marks}
                day={day}
                events={eventById}
                work={inputs.work}
                today={today}
                tabbable={day.date === stopDay}
                onFocusCell={() => kb?.cur !== day.date && setKb({ cur: day.date, anchor: inKb(day.date) ? kbAnchorShown : day.date })}
                selected={isSel(day.date)}
                dragging={inDrag(day.date) || inKb(day.date)}
                occSelected={sel?.type === "occ" && sel.date === day.date ? sel.eventId : null}
                colorOf={colorOf}
                rules={inputs.colorRules}
                band={day.routine && day.routine.id !== DEFAULT_ROUTINE ? { name: day.routine.name, color: day.routine.id ? routineColor(inputs, day.routine.id) : "#64748b", start: !day.routine.range || day.routine.range.from === day.date || weekdayIndex(day.date) === 0 } : day.routine?.unresolved ? { name: "Overlap: pick one", color: "#f87171", start: true } : null}
                onPointerDown={() => setDrag({ a: day.date, b: day.date })}
                onPointerEnter={() => drag && setDrag({ ...drag, b: day.date })}
                onOcc={(o) => select({ type: "occ", eventId: o.eventId, date: day.date })}
              />
            ))}
            </div>
            ))}
          </div>
          </div>
          </div>
          </>
          )}
        </div>

        <InSelection owner="dates">
        <aside data-area={inSelection ? undefined : "Details"} className={cn("flex flex-col gap-3 text-sm", inSelection ? "p-3" : "self-start rounded-lg border border-border/70 p-3 @3xl:sticky @3xl:top-3")} aria-label="Details">
          {pending ? (
            <Confirm inputs={inputs} edits={pending} onApply={() => apply(pending)} onBack={() => setPending(null)} />
          ) : shown?.type === "occ" ? (
            <OccurrencePanel
              key={`${shown.eventId}|${shown.date}`}
              inputs={inputs}
              day={selDay}
              eventId={shown.eventId}
              onAsk={ask}
              onDay={() => select({ type: "day", date: shown.date })}
              onRoutine={onRoutine && (() => onRoutine(shown.eventId))}
            />
          ) : shown?.type === "day" && selDay ? (
            <DayPanel
              key={shown.date}
              inputs={inputs}
              day={selDay}
              onAsk={ask}
              onOcc={(o) => select({ type: "occ", eventId: o.eventId, date: shown.date })}
              onRange={() => select({ type: "range", from: shown.date, to: shown.date })}
            />
          ) : shown?.type === "range" ? (
            <RangePanel key={`${shown.from}|${shown.to}`} inputs={inputs} from={shown.from} to={shown.to} onAsk={ask} />
          ) : (
            <div className="flex flex-col gap-2 text-xs text-muted-foreground">
              <p className="text-sm text-foreground">Nothing selected</p>
              <p>Click a class to cancel it, move it or turn it into a test. Click a day for its hours, markers and reminders. Drag across several days for a holiday, a trip or short days.</p>
              <p>Or type it above, like “no class Dec 8” or “SO Dec 18 is a 1h test”.</p>
            </div>
          )}
        </aside>
        </InSelection>
      </div>
    </div>
  );
}

function DayCell({
  query,
  marks,
  day,
  today,
  selected,
  dragging,
  occSelected,
  colorOf,
  onPointerDown,
  onPointerEnter,
  onOcc,
  tabbable,
  onFocusCell,
  band,
  rules,
  events,
  work,
}: {
  rules?: PlanInput["colorRules"];
  events: Map<string, CalendarEvent>;
  work: Work[];
  /** the routine this day follows, as a band (its name where the band starts or a week begins) */
  band?: { name: string; color: string; start: boolean } | null;
  day: ScheduleDay;
  today: ISODate;
  /** the grid's one Tab stop (the keyboard's cursor) */
  tabbable: boolean;
  onFocusCell: () => void;
  selected: boolean;
  dragging: boolean;
  occSelected: string | null;
  colorOf: (o: DayOccurrence) => string;
  onPointerDown: () => void;
  onPointerEnter: () => void;
  onOcc: (o: DayOccurrence) => void;
  /** Find in this view: what doesn't match it fades */
  query: string;
  /** every block of something is shown (block-marks.ts): a day with some says its hours, the rest fades */
  marks: Marks | null;
}) {
  // what Find finds stays readable while something is marked
  const miss = (...texts: (string | null | undefined)[]) => (query ? !matchesFind(query, ...texts.map((t) => t ?? undefined)) : !!marks);
  const mark = dayMark(marks, day.date);
  const foundAs = day.date >= today ? "ahead" : "past";
  // a holiday, a change or a marker found is the day's: Enter goes to the day
  const dayFound = !!query && dayFinds(day, query);
  // the filter (routine-filter.ts) leaves categories out of what is drawn; the plan itself is untouched
  const hiddenKinds = useHiddenCategories();
  const changed = day.exceptions.length > 0;
  const tint = dayRule(rules, [...day.occurrences.filter((o) => o.status !== "cancelled" && o.status !== "holiday" && !o.movedTo), ...day.markers]);
  const dayNum = Number(day.date.slice(8));
  return (
    <div
      role="gridcell"
      data-day-cell={day.date}
      data-found={dayFound ? foundAs : undefined}
      tabIndex={tabbable ? 0 : -1}
      onFocus={(e) => e.target === e.currentTarget && onFocusCell()}
      aria-label={`${longDay(day.date)}${day.hours !== null ? `, ${hoursText(day.hours)} free` : ""}${mark ? `, ${mark.title}` : ""}`}
      data-marked={(mark && !mark.far) || undefined}
      aria-selected={selected}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("[data-occ]")) return;
        onPointerDown();
      }}
      onPointerEnter={onPointerEnter}
      data-tint={tint?.match}
      style={tint && { backgroundImage: dayTint(tint.color) }}
      // Space and Enter (the grid's keys) are handled by the grid, with the range
      className={cn(
        "flex min-h-24 cursor-pointer flex-col gap-0.5 bg-background p-1 text-left text-[11px] outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset",
        !day.inPlan && "bg-muted/30 text-muted-foreground/70",
        day.holidays.length > 0 && "bg-rose-500/[0.07]",
        (selected || dragging) && "bg-sky-500/15 ring-1 ring-sky-400/70 ring-inset",
        mark && !mark.far && MARKED_INSIDE,
      )}
    >
      {band && (
        <span data-routine-band={band.name} className="-mx-1 -mt-1 mb-0.5 block h-3.5 truncate px-1 text-[10px] leading-3.5 text-muted-foreground" style={{ background: `linear-gradient(to bottom, ${band.color}2b, transparent)` }} title={`Follows ${band.name}`}>
          {band.start ? band.name : ""}
        </span>
      )}
      <div className="flex items-center justify-between gap-1">
        <span className={cn("tabular-nums", day.date === today && "rounded bg-sky-500 px-1 font-medium text-white")}>
          {dayNum === 1 ? formatShort(day.date) : dayNum}
        </span>
        {day.hours !== null && (
          <span
            className={cn("rounded px-1 tabular-nums", changed ? "bg-amber-500/20 text-amber-200" : "text-muted-foreground")}
            title={changed ? day.exceptions.map((x) => x.label || "Known change").join(", ") : "Free time for work"}
          >
            {hoursText(day.hours)}
          </span>
        )}
      </div>
      {mark && (
        <span data-testid="day-mark" className={cn("self-start rounded border border-fuchsia-400 px-1 text-fuchsia-200 tabular-nums", mark.far ? "border-dashed" : "bg-fuchsia-500/20 font-medium")} title={mark.title}>
          {mark.text}
        </span>
      )}
      {day.holidays.map((h) => (
        <span key={h.id} className={cn("truncate rounded bg-rose-500/20 px-1 text-rose-200", miss(h.label, ...h.categories) && "opacity-15")} title={`No ${h.categories.join(", ")}`}>
          {h.label || `No ${h.categories.join(", ")}`}
        </span>
      ))}
      {changed && day.exceptions.some((x) => x.label) && (
        <span className={cn("truncate text-amber-200/90", miss(...day.exceptions.map((x) => x.label)) && "opacity-15")}>{day.exceptions.map((x) => x.label).filter(Boolean).join(", ")}</span>
      )}
      {day.occurrences.filter((o) => occShown(o, events, hiddenKinds, work)).map((o) => (
        <button
          key={o.eventId}
          type="button"
          data-occ={o.eventId}
          data-found={query && occFinds(o, query) ? foundAs : undefined}
          onClick={() => onOcc(o)}
          title={`${o.title} ${o.time}${o.kind ? ` · ${o.kind}` : ""}${o.topic ? ` · ${o.topic}` : ""}${o.place ? ` · ${o.place}` : ""}${o.movedTo ? ` · moved to ${longDay(o.movedTo)}` : o.movedFrom ? ` · moved here from ${longDay(o.movedFrom)}` : ""}`}
          className={cn(
            "flex items-center gap-1 truncate rounded-sm px-1 text-left text-foreground hover:brightness-125",
            (o.status === "cancelled" || o.status === "holiday") && "text-muted-foreground line-through opacity-60",
            o.status === "replaced" && "bg-amber-500/25 text-amber-100",
            occSelected === o.eventId && "ring-1 ring-foreground",
            (query ? !occFinds(o, query) : marks && !(marks.target.kind === "event" && marks.target.id === o.eventId)) && FADED,
          )}
          style={{ borderLeft: `3px solid ${colorOf(o)}`, ...(o.status === "normal" || o.status === "moved" ? { background: `${colorOf(o)}26` } : {}) }}
        >
          <span className="tabular-nums text-muted-foreground">{o.at}</span>
          <span className="truncate">{o.title}</span>
          {o.kind && o.status !== "replaced" && <span className="truncate text-muted-foreground">{o.kind}</span>}
          {o.status === "moved" && <span className="text-sky-300">moved</span>}
          {o.movedTo && <span className="text-sky-300 no-underline">→ {WEEKDAY_SHORT[weekdayIndex(o.movedTo)]}</span>}
        </button>
      ))}
      {day.commutes.map((c) => (
        <span key={c.start} className={cn("truncate text-[10px] text-muted-foreground", miss(c.from, c.to) && "opacity-15")} title={`Commute ${c.from} → ${c.to} ${c.start}–${c.end}`}>
          ⇢ {c.start} {c.to}
        </span>
      ))}
      {day.markers.map((m) => (
        <span key={m.id} className={cn("flex items-center gap-1 truncate text-violet-200", miss(m.title, m.kind) && "opacity-15")} style={{ color: ruleColor(rules, m) }} title={`${m.kind} marker`}>
          <Flag className="size-3 shrink-0" />
          {m.title}
        </span>
      ))}
    </div>
  );
}

/** What the edits do, before applying them. */
function Confirm({ inputs, edits, onApply, onBack }: { inputs: PlanInput; edits: ScheduleEdit[]; onApply: () => void; onBack: () => void }) {
  const { preview } = previewEdits(inputs, edits, uid);
  return (
    <div className="flex flex-col gap-2" aria-label="Confirm the change">
      <p className="font-medium">Apply this?</p>
      <ul className="list-disc pl-4 text-xs">
        {edits.slice(0, 8).map((e, i) => (
          <li key={i}>{describeEdit(inputs, e)}</li>
        ))}
        {edits.length > 8 && <li>and {edits.length - 8} more</li>}
      </ul>
      <Effects preview={preview} />
      <div className="flex gap-2">
        <Button size="sm" onClick={onApply} autoFocus>
          Apply
        </Button>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  );
}

function Effects({ preview }: { preview: ReturnType<typeof previewEdits>["preview"] }) {
  const list = (xs: { id: string; name: string }[]) => (
    <>
      {xs.slice(0, 6).map((x) => x.name).join(", ")}
      {xs.length > 6 ? ` and ${xs.length - 6} more` : ""}
    </>
  );
  return (
    <div className="flex flex-col gap-1 rounded-md bg-muted/30 p-2 text-xs">
      <span className={preview.hours > 0 ? "text-emerald-300" : preview.hours < 0 ? "text-amber-200" : "text-muted-foreground"}>
        {preview.hours > 0 ? `Frees ${hoursText(preview.hours)}` : preview.hours < 0 ? `Takes ${hoursText(-preview.hours)} of free time` : "Free time stays the same"}
      </span>
      {preview.removed.length > 0 && (
        <span>
          <span className="text-amber-200">Removes {preview.removed.length} task{preview.removed.length === 1 ? "" : "s"}:</span> {list(preview.removed)}
        </span>
      )}
      {preview.added.length > 0 && (
        <span>
          <span className="text-emerald-300">Adds {preview.added.length} task{preview.added.length === 1 ? "" : "s"}:</span> {list(preview.added)}
        </span>
      )}
      {preview.removed.length === 0 && preview.added.length === 0 && <span className="text-muted-foreground">No tasks change.</span>}
    </div>
  );
}

function CommandBox({ inputs, today, onApply }: { inputs: PlanInput; today: ISODate; onApply: (e: ScheduleEdit[]) => void }) {
  const [text, setText] = useState("");
  const r = text.trim() ? parseScheduleCommand(text, inputs, today) : null;
  const preview = r?.ok ? previewEdits(inputs, r.edits, uid).preview : null;
  const name = inputs.events.find((e) => e.project)?.project ?? inputs.events[0]?.title ?? "SO";
  const examples = ["no class Dec 8", "away Dec 24 - 26", `${name} Fri is a 1h test`, "only 3h Dec 9-11", `${name} at home from Jan 12`, "exam Jan 20 Final"];
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 p-2">
      <label className="flex items-center gap-2">
        <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && r?.ok) {
              onApply(r.edits);
              setText("");
            }
          }}
          placeholder="Type a change: no class Dec 8 · away Dec 24 - 26 · SO Dec 18 is a 1h test"
          aria-label="Type a schedule change"
          className="h-8 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <InfoTip label="What can I type?">
          <span className="flex flex-col gap-1">
            <span>Holidays: “no class Dec 8”, “no class, commute Dec 22 - Jan 7: Christmas”.</span>
            <span>Time: “away Dec 24 - 26”, “only 3h Dec 9-11”.</span>
            <span>One class: “cancel IRM Dec 15”, “SO Dec 18 is a 1h test”, “IRM Dec 15 10:00-12:00”.</span>
            <span>From a date on: “IRM from Jan 12 11:00-13:00”, “IRM at home from Jan 12”.</span>
            <span>Other: “exam Jan 20 SO final”, “Dec 12 19:00-23:00 Dinner”, “plan ends Jan 31”. Several at once with “;”.</span>
          </span>
        </InfoTip>
      </label>
      {!text && (
        <div className="flex flex-wrap gap-1">
          {examples.map((x) => (
            <button key={x} type="button" onClick={() => setText(x)} className="rounded-sm border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
              {x}
            </button>
          ))}
        </div>
      )}
      {r && !r.ok && <p className="text-xs text-red-300">{r.error}</p>}
      {r?.ok && preview && (
        <div className="flex flex-col gap-1 text-xs">
          <ul className="list-disc pl-5">
            {r.edits.slice(0, 6).map((e, i) => (
              <li key={i}>{describeEdit(inputs, e)}</li>
            ))}
            {r.edits.length > 6 && <li>and {r.edits.length - 6} more</li>}
          </ul>
          <Effects preview={preview} />
          <span className="text-[11px] text-muted-foreground">Enter to apply</span>
        </div>
      )}
    </div>
  );
}

function Scope({ value, onChange, date }: { value: "one" | "following"; onChange: (v: "one" | "following") => void; date: ISODate }) {
  return (
    <div className="flex flex-col gap-0.5 text-xs" role="radiogroup" aria-label="Which classes">
      {(["one", "following"] as const).map((v) => (
        <label key={v} className="flex items-center gap-1.5">
          <input type="radio" checked={value === v} onChange={() => onChange(v)} />
          {v === "one" ? "Only this one" : `This and every following ${WEEKDAY_SHORT[weekdayIndex(date)]}`}
        </label>
      ))}
    </div>
  );
}

function OccurrencePanel({
  inputs,
  day,
  eventId,
  onAsk,
  onDay,
  onRoutine,
}: {
  inputs: PlanInput;
  day: ScheduleDay | undefined;
  eventId: string;
  onAsk: (e: ScheduleEdit[]) => void;
  onDay: () => void;
  /** open its definition (every week) in Routine */
  onRoutine?: () => void;
}) {
  const o = day?.occurrences.find((x) => x.eventId === eventId);
  const ev = inputs.events.find((e) => e.id === eventId);
  const [scope, setScope] = useState<"one" | "following">("one");
  const [start, setStart] = useState(o?.start ?? "09:00");
  const [end, setEnd] = useState(o?.end ?? "10:00");
  const [title, setTitle] = useState(`${o?.usual.title ?? ""} test`);
  const [length, setLength] = useState(o && minutes(o.usual.end) > minutes(o.usual.start) ? (minutes(o.usual.end) - minutes(o.usual.start)) / 60 : 1);
  const [category, setCategory] = useState("exam");
  const [place, setPlace] = useState(ev?.place ?? "");
  if (!o || !ev || !day) return <p className="text-xs text-muted-foreground">That event isn&apos;t on this day any more.</p>;
  const date = day.date;
  // its usual day: where its change and its tasks are kept when it was moved here
  const usualDay = o.across?.on ?? o.movedFrom ?? date;
  const tasks = generatedWork(inputs).filter((w) => w.id.startsWith(`${eventId}@${usualDay}#`));
  const holiday = day.holidays.find((h) => h.categories.some((c) => c.toLowerCase() === o.category.toLowerCase()));
  // moved to another day: changed from there; moved here: this one only
  const sc = o.repeating && !o.movedFrom ? scope : "one";
  const usualStart = o.usual.start;
  return (
    <div className="flex flex-col gap-3" aria-label="Event on this day">
      <div>
        <button type="button" onClick={onDay} className="text-xs text-muted-foreground hover:text-foreground">
          ← {longDay(date)}
        </button>
        <p className="font-medium">
          {o.title} <span className="text-muted-foreground tabular-nums">{o.time}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {[o.project && `Project ${o.project}`, o.kind, o.topic, o.place, o.repeating ? `every ${WEEKDAY_SHORT[weekdayIndex(usualDay)]}` : "once"].filter(Boolean).join(" · ")}
          {o.repeating && onRoutine && (
            <button type="button" onClick={onRoutine} className="ml-2 underline-offset-2 hover:text-foreground hover:underline" title="Change it for every week, in the Weekly routine">
              Edit every week →
            </button>
          )}
        </p>
        {o.status !== "normal" && (
          <p className="mt-1 text-xs text-amber-200">
            {o.status === "holiday" ? `Cancelled by the holiday “${holiday?.label || holiday?.categories.join(", ")}”.` : o.movedTo ? `Moved to ${longDay(o.movedTo)}.` : o.status === "cancelled" ? "Cancelled this day." : o.status === "replaced" ? `Replaced: usually ${o.usual.title} ${usualTime(ev)}.` : o.movedFrom ? `Moved here from ${longDay(o.movedFrom)}${o.start === o.usual.start && o.end === o.usual.end ? "" : `: usually ${usualTime(ev)}`}.` : `Moved: usually ${usualTime(ev)}.`}
          </p>
        )}
      </div>
      <div className="text-xs">
        <span className="text-muted-foreground">Makes {tasks.length ? `${tasks.length} task${tasks.length === 1 ? "" : "s"}` : "no tasks"}</span>
        {tasks.length > 0 && <span>: {tasks.map((t) => t.name).join(", ")}</span>}
        {(() => {
          const removed = (inputs.dismissed ?? []).filter((id) => id.startsWith(`${eventId}@${usualDay}#`));
          return removed.length ? (
            <span className="ml-1 text-muted-foreground">
              · {removed.length} removed{" "}
              <button type="button" className="underline hover:text-foreground" onClick={() => onAsk([{ kind: "restore-tasks", ids: removed }])}>
                bring back
              </button>
            </span>
          ) : null;
        })()}
      </div>
      {(o.status === "cancelled" || o.status === "replaced" || o.status === "moved" || o.movedFrom) && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => onAsk([{ kind: "restore", eventId, date }])}>
          <Undo2 /> Back to normal
        </Button>
      )}
      {o.status === "holiday" && holiday && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => onAsk([{ kind: "remove-holiday", id: holiday.id }])}>
          Remove the holiday
        </Button>
      )}
      {/* moved away: it's changed on the day it went to; from here it can only go to yet another day */}
      {o.movedTo && <MoveDay inputs={inputs} eventId={eventId} date={date} now={o.movedTo} onAsk={onAsk} />}
      {o.status !== "holiday" && !o.movedTo && (
        <>
          {o.repeating && !o.movedFrom && <Scope value={scope} onChange={setScope} date={date} />}
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
            <Button size="sm" variant="outline" className="self-start" onClick={() => onAsk([{ kind: "cancel", eventId, date, scope: sc }])}>
              {/* any event, not only classes: "Cancel this Dinner" */}
              <CalendarX /> Cancel {sc === "one" ? `this ${o.usual.title || "one"}` : "from here on"}
            </Button>
          </div>
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
            <span className="text-xs text-muted-foreground">Other hours</span>
            <ExpandableRange start={start} end={end} onChange={(a, b) => (setStart(a), setEnd(b))}>
              <TimeField step={900} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={input} aria-label="Starts" />–
              <TimeField step={900} value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} className={input} aria-label="Ends" />
              <Button size="xs" variant="outline" disabled={end <= start && !ev.endDay} title={ev.endDay ? "It ends the next day when the end is before the start" : undefined} onClick={() => onAsk([{ kind: "time", eventId, date, start, end, scope: sc }])}>
                Change
              </Button>
            </ExpandableRange>
          </div>
          <MoveDay inputs={inputs} eventId={eventId} date={date} now={o.across?.date ?? date} onAsk={onAsk} />
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              Replace this one with a test
              <InfoTip>The slot becomes the test: it makes none of its tasks, and the rest of the usual time is free. A holiday doesn&apos;t cancel it.</InfoTip>
            </span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={cn(input, "w-full")} aria-label="Test name" />
            <div className="flex items-center gap-1 text-xs">
              <DurationField value={length} onChange={setLength} min={0.25} max={12} className="w-20" aria-label="Test length" />
              <span className="text-muted-foreground">from {usualStart}, as</span>
              <input value={category} onChange={(e) => setCategory(e.target.value)} className={cn(input, "w-20")} aria-label="Category" />
              <Button
                size="xs"
                variant="outline"
                disabled={!title.trim()}
                onClick={() => {
                  const m = Math.min(24 * 60, minutes(usualStart) + Math.round(length * 60));
                  const endT = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
                  onAsk([{ kind: "replace", eventId, date, title: title.trim(), category: category.trim(), start: usualStart, end: endT }]);
                }}
              >
                Replace
              </Button>
            </div>
          </div>
          {o.repeating && !o.movedFrom && (
            <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
              <span className="text-xs text-muted-foreground">Place from this day on</span>
              <div className="flex items-center gap-1">
                <PlaceSelect inputs={inputs} value={place || undefined} onChange={(v) => setPlace(v ?? "")} project={ev.project} />
                <Button size="xs" variant="outline" disabled={!place.trim() || place.trim() === (ev.place ?? "")} onClick={() => onAsk([{ kind: "place", eventId, date, place: place.trim() }])}>
                  Change
                </Button>
              </div>
            </div>
          )}
          {!o.repeating && (
            <Button size="sm" variant="ghost" className="self-start hover:text-red-300" onClick={() => onAsk([{ kind: "remove-event", eventId }])}>
              Delete this event
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** This one occurrence on another day, at its time ("the big ride on Sunday this week"). `now`: the day it's on. */
function MoveDay({ inputs, eventId, date, now, onAsk }: { inputs: PlanInput; eventId: string; date: ISODate; now: ISODate; onAsk: (e: ScheduleEdit[]) => void }) {
  const [to, setTo] = useState(now === date ? addDays(date, 1) : now);
  const problem = !to ? "Pick a day." : to === now ? null : moveDayProblem(inputs, eventId, date, to);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        Another day, this one only
        <InfoTip>It happens that day instead, at its time, and what it makes follows it. Change its hours there afterwards if they differ.</InfoTip>
      </span>
      <div className="flex items-center gap-1">
        <DateField value={to} min={inputs.horizon.start} max={inputs.horizon.end} onChange={(e) => setTo(e.target.value)} className={input} aria-label="Move to day" />
        <Button size="xs" variant="outline" disabled={!!problem || to === now} onClick={() => onAsk([{ kind: "day", eventId, date, to }])}>
          Move
        </Button>
      </div>
      {problem && <span className="text-[11px] text-amber-200">{problem}</span>}
    </div>
  );
}

const REMIND: { label: string; offsets: number[] }[] = [
  { label: "No reminder", offsets: [] },
  { label: "That day", offsets: [0] },
  { label: "The day before", offsets: [1] },
  { label: "3 days before", offsets: [3] },
  { label: "A week and a day before", offsets: [7, 1] },
];
const remindKey = (o: number[]) => String(REMIND.findIndex((r) => r.offsets.join() === o.join()));

function DayPanel({
  inputs,
  day,
  onAsk,
  onOcc,
  onRange,
}: {
  inputs: PlanInput;
  day: ScheduleDay;
  onAsk: (e: ScheduleEdit[]) => void;
  onOcc: (o: DayOccurrence) => void;
  onRange: () => void;
}) {
  const [custom, setCustom] = useState(day.hours ?? 4);
  const [mTitle, setMTitle] = useState("");
  const [mKind, setMKind] = useState<Marker["kind"]>("other");
  const [mRemind, setMRemind] = useState("0");
  const [evTitle, setEvTitle] = useState("");
  const [evStart, setEvStart] = useState("18:00");
  const [evEnd, setEvEnd] = useState("19:00");
  const date = day.date;
  return (
    <div className="flex flex-col gap-3" aria-label="Day">
      <div>
        <p className="font-medium">{longDay(date)}</p>
        {!day.inPlan && (
          <p className="text-xs text-muted-foreground">
            Outside the plan ({formatShort(inputs.horizon.start)} – {formatShort(inputs.horizon.end)}).{" "}
            <button type="button" className="underline hover:text-foreground" onClick={() => onAsk([date < inputs.horizon.start ? { kind: "horizon", start: date } : { kind: "horizon", end: date }])}>
              Extend the plan to here
            </button>
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {categories(inputs).length > 0 && (
          <Button size="sm" variant="outline" onClick={onRange}>
            <CalendarX /> Holiday on this day…
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onRange}>
          Follows routine…
        </Button>
      </div>
      {day.routine && (
        <section className="flex flex-col gap-1 text-xs" aria-label="Routine">
          <span className="text-muted-foreground">
            Follows <span className="text-foreground">{day.routine.name}</span>
            {day.routine.range && ` (${formatShort(day.routine.range.from)} – ${formatShort(day.routine.range.to)}${day.routine.range.label ? `, ${day.routine.range.label}` : ""})`}
            {day.routine.tz && `, times in ${day.routine.tz}`}
            {day.routine.place && `, in ${day.routine.place}`}
            {day.routine.range && (
              <Button size="xs" variant="ghost" onClick={() => onAsk([{ kind: "remove-range", id: day.routine!.range!.id }])}>
                Remove these dates
              </Button>
            )}
          </span>
          {rangeOverlaps(inputs)
            .filter((o) => date >= o.from && date <= o.to)
            .map((o) => (
              <OverlapPrompt key={`${o.first.id}|${o.second.id}`} inputs={inputs} overlap={o} onAsk={onAsk} />
            ))}
        </section>
      )}

      {day.inPlan && (
        <section className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            Time for work{day.routine ? " (this day only)" : ""}: <span className="text-foreground">{day.hours !== null ? hoursText(day.hours) : "—"}</span>
            {day.typical !== null && day.hours !== day.typical && <span>(usually {hoursText(day.typical)})</span>}
            <InfoTip>What&apos;s left for planned work after classes and events. Set this day&apos;s own hours, or take it off.</InfoTip>
          </span>
          {day.exceptions.map((x) => (
            <div key={x.id} className="flex items-center gap-2 text-xs">
              <span className="flex-1 text-amber-200">
                {x.label || "Change"}: {x.op === "set" ? hoursText(x.value) : x.op === "windows" ? (x.windows ?? []).join(", ") : x.op === "add" ? `+${hoursText(x.value)}` : `×${x.value}`}
                {x.from !== x.to && <span className="text-muted-foreground"> ({formatShort(x.from)} – {formatShort(x.to)})</span>}
              </span>
              <Button size="xs" variant="ghost" onClick={() => onAsk([{ kind: "remove-exception", id: x.id }])}>
                Remove
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-1">
            {day.exceptions.length > 0 && (
              <Button size="xs" variant="outline" onClick={() => onAsk([{ kind: "normal-hours", date }])}>
                Normal day
              </Button>
            )}
            <Button size="xs" variant="outline" onClick={() => onAsk([{ kind: "hours", from: date, to: date, hours: 0, label: "Off" }])}>
              Day off
            </Button>
            <span className="text-xs text-muted-foreground">or</span>
            <DurationField value={custom} onChange={setCustom} min={0} max={24} className="w-20" aria-label="Hours this day" />
            <Button size="xs" variant="outline" onClick={() => onAsk([{ kind: "hours", from: date, to: date, hours: custom, label: "" }])}>
              Set
            </Button>
            {/* or the routine from now on: its week changes, every such weekday */}
            <Button
              size="xs"
              variant="ghost"
              title={`Change the ${routineName(inputs, day.routine?.id ?? DEFAULT_ROUTINE)} routine's ${WEEKDAY_SHORT[weekdayIndex(date)]}: every ${WEEKDAY_SHORT[weekdayIndex(date)]} that follows it gets ${hoursText(custom)}`}
              disabled={day.routine?.id === ""}
              onClick={() => onAsk([{ kind: "routine-hours", routine: day.routine?.id ?? DEFAULT_ROUTINE, weekday: weekdayIndex(date), hours: custom }])}
            >
              Every {WEEKDAY_SHORT[weekdayIndex(date)]} of {routineName(inputs, day.routine?.id ?? DEFAULT_ROUTINE)}
            </Button>
          </div>
        </section>
      )}

      {day.holidays.length > 0 && (
        <section className="flex flex-col gap-1">
          {day.holidays.map((h) => (
            <div key={h.id} className="flex items-center gap-2 text-xs">
              <span className="flex-1 text-rose-200">
                {h.label || "Holiday"}: no {h.categories.join(", ")} ({formatShort(h.from)} – {formatShort(h.to)})
              </span>
              <Button size="xs" variant="ghost" onClick={() => onAsk([{ kind: "remove-holiday", id: h.id }])}>
                Remove
              </Button>
            </div>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Classes and events</span>
        {day.occurrences.length === 0 && <span className="text-xs text-muted-foreground">None.</span>}
        {day.occurrences.map((o) => (
          <button key={o.eventId} type="button" onClick={() => onOcc(o)} className="flex items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-muted">
            <span className="tabular-nums text-muted-foreground">
              {o.time}
            </span>
            <span className={cn("flex-1", (o.status === "cancelled" || o.status === "holiday") && "line-through opacity-60")}>{o.title}</span>
            <span className="text-muted-foreground">{o.status === "normal" ? (o.kind ?? "") : o.status}</span>
          </button>
        ))}
        <ExpandableRange className="flex flex-wrap items-center gap-1" start={evStart} end={evEnd} onChange={(a, b) => (setEvStart(a), setEvEnd(b))}>
          <input value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="Add an event once" className={cn(input, "min-w-0 flex-1")} aria-label="Event title" />
          <TimeField step={900} value={evStart} onChange={(e) => e.target.value && setEvStart(e.target.value)} className={input} aria-label="Event starts" />
          <TimeField step={900} value={evEnd} onChange={(e) => e.target.value && setEvEnd(e.target.value)} className={input} aria-label="Event ends" />
          {evEnd <= evStart && <span className="text-[11px] text-muted-foreground">next day</span>}
          <Button size="xs" variant="outline" disabled={!evTitle.trim()} title={evEnd <= evStart ? `It ends the next day at ${evEnd}` : undefined} onClick={() => onAsk([{ kind: "event", date, start: evStart, end: evEnd, ...(evEnd <= evStart && { endDay: 1 }), title: evTitle.trim(), category: "" }])}>
            Add
          </Button>
        </ExpandableRange>
      </section>

      <section className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          Markers
          <InfoTip>Dates to keep in mind (an exam, a deadline). They take no time; a reminder shows in Today the days you choose.</InfoTip>
        </span>
        {day.markers.map((m) => {
          const r = inputs.reminders.find((x) => x.on === m.id);
          return (
            <div key={m.id} className="flex items-center gap-1 text-xs">
              <Flag className="size-3 text-violet-300" />
              <span className="flex-1">
                {m.title} <span className="text-muted-foreground">{m.kind}</span>
              </span>
              <select
                aria-label={`Reminder for ${m.title}`}
                value={remindKey(r?.offsets ?? [])}
                onChange={(e) => onAsk([{ kind: "remind", markerId: m.id, offsets: REMIND[Number(e.target.value)]?.offsets ?? [] }])}
                className={input}
              >
                {remindKey(r?.offsets ?? []) === "-1" && <option value="-1">{r!.offsets.map((n) => `${n}d`).join(", ")} before</option>}
                {REMIND.map((x, i) => (
                  <option key={i} value={i}>
                    {x.label}
                  </option>
                ))}
              </select>
              <Button size="xs" variant="ghost" className="hover:text-red-300" onClick={() => onAsk([{ kind: "remove-marker", id: m.id }])}>
                Remove
              </Button>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-1">
          <input value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="Add a marker" className={cn(input, "min-w-0 flex-1")} aria-label="Marker title" />
          <select value={mKind} onChange={(e) => setMKind(e.target.value as Marker["kind"])} className={input} aria-label="Marker kind">
            {MARKER_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <select value={mRemind} onChange={(e) => setMRemind(e.target.value)} className={input} aria-label="Reminder">
            {REMIND.map((x, i) => (
              <option key={i} value={i}>
                {x.label}
              </option>
            ))}
          </select>
          <Button size="xs" variant="outline" disabled={!mTitle.trim()} onClick={() => onAsk([{ kind: "marker", date, title: mTitle.trim(), markerKind: mKind, remind: REMIND[Number(mRemind)].offsets }])}>
            Add
          </Button>
        </div>
      </section>

      {day.inPlan && (
        <section className="flex flex-wrap items-center gap-1 text-xs">
          <span className="text-muted-foreground">Plan:</span>
          <Button size="xs" variant="ghost" disabled={date === inputs.horizon.start} onClick={() => onAsk([{ kind: "horizon", start: date }])}>
            Start here
          </Button>
          <Button size="xs" variant="ghost" disabled={date === inputs.horizon.end} onClick={() => onAsk([{ kind: "horizon", end: date }])}>
            End here
          </Button>
        </section>
      )}
    </div>
  );
}

const categories = (inputs: PlanInput) => [...new Set(inputs.events.map((e) => e.category).filter(Boolean))];

function RangePanel({ inputs, from, to, onAsk }: { inputs: PlanInput; from: ISODate; to: ISODate; onAsk: (e: ScheduleEdit[]) => void }) {
  const cats0 = categories(inputs);
  const [cats, setCats] = useState<string[]>([]);
  const [time, setTime] = useState<"same" | "away" | "short">("same");
  const [hours, setHours] = useState(2);
  const [label, setLabel] = useState("");
  const [marker, setMarker] = useState(false);
  // "Follows routine…": these days follow another week (a trip, holidays, next semester)
  const [routine, setRoutine] = useState<string>("");
  const [newRoutine, setNewRoutine] = useState("");
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const edits: ScheduleEdit[] = [
    ...(routine === "new" && newRoutine.trim()
      ? [{ kind: "follow-routine" as const, from, to, routine: "new", newName: newRoutine.trim(), ...(label.trim() && { label: label.trim() }) }]
      : routine && routine !== "new"
        ? [{ kind: "follow-routine" as const, from, to, routine, ...(label.trim() && routine !== DEFAULT_ROUTINE && { label: label.trim() }) }]
        : []),
    ...(cats.length ? [{ kind: "holiday" as const, from, to, categories: cats, label: label.trim() }] : []),
    ...(time !== "same" ? [{ kind: "hours" as const, from, to, hours: time === "away" ? 0 : hours, label: label.trim() }] : []),
    ...(marker && label.trim() ? [{ kind: "marker" as const, date: from, title: label.trim(), markerKind: "holiday" as const }] : []),
  ];
  return (
    <div className="flex flex-col gap-3" aria-label="These days">
      <div>
        <p className="font-medium">{from === to ? longDay(from) : `${longDay(from)} – ${longDay(to)}`}</p>
        <p className="text-xs text-muted-foreground">{n === 1 ? "This day" : `${n} days`}. What&apos;s different?</p>
      </div>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Name (optional)
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Christmas, Trip to Lisbon…" className={cn(input, "w-full")} />
      </label>
      {cats0.length > 0 && (
        <fieldset className="flex flex-col gap-1 text-xs">
          <legend className="mb-1 text-muted-foreground">No events of these kinds</legend>
          {cats0.map((c) => (
            <label key={c} className="flex items-center gap-1.5">
              <input type="checkbox" checked={cats.includes(c)} onChange={(e) => setCats(e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))} />
              No {c}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Follows routine…
        <span className="flex flex-wrap items-center gap-1">
          <select value={routine} onChange={(e) => setRoutine(e.target.value)} className={cn(input, "min-w-0 flex-1")} aria-label="Follows routine">
            <option value="">As now</option>
            {routineList(inputs).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
            <option value="new">New routine…</option>
          </select>
          {routine === "new" && <input value={newRoutine} onChange={(e) => setNewRoutine(e.target.value)} placeholder="Its name" aria-label="New routine's name" className={cn(input, "min-w-0 flex-1")} autoFocus />}
        </span>
      </label>
      <fieldset className="flex flex-col gap-1 text-xs">
        <legend className="mb-1 text-muted-foreground">Time for work</legend>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={time === "same"} onChange={() => setTime("same")} /> As usual
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={time === "away"} onChange={() => setTime("away")} /> None (away, no work)
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={time === "short"} onChange={() => setTime("short")} /> Only
          <DurationField value={hours} onChange={(v) => (setHours(v), setTime("short"))} min={0} max={24} className="w-20" aria-label="Hours a day" /> a day
        </label>
      </fieldset>
      <label className="flex items-center gap-1.5 text-xs">
        <input type="checkbox" checked={marker} onChange={(e) => setMarker(e.target.checked)} disabled={!label.trim()} />
        Also show it as a marker on {formatShort(from)}
      </label>
      <Button size="sm" className="self-start" disabled={edits.length === 0} onClick={() => onAsk(edits)}>
        Review the change
      </Button>
      {edits.length === 0 && <p className="text-[11px] text-muted-foreground">Pick a routine, no events of a kind, or a different time for work.</p>}
    </div>
  );
}
