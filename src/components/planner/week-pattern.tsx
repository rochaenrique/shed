"use client";

import { TimeField } from "./pickers";
import { Eraser, EyeOff, Flag, Link2, Paintbrush, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MENU_EVENT } from "@/lib/desktop-events";
import { claimSelection, releaseSelection } from "@/logic/selection-owner";
import { InSelection, useInSelection } from "./selection-slot";
import { actionOf } from "@/logic/keymap";
import { useKeymap } from "./use-stores";
import { Button } from "@/components/ui/button";
import { CyclesPanel } from "./cycle-editor";
import { todayISO, WEEKDAY_SHORT } from "@/core/dates";
import { formatDuration } from "@/core/duration";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DateField, DurationField, FlexField, InfoTip } from "./fields";
import { uid } from "@/logic/ids";
import { ExpandableRange } from "./time-range-field";
import { ReminderRow } from "./reminder-row";
import { PlaceSelect } from "./places-section";
import { ProjectRules } from "./project-rules";
import type { Mutator } from "@/logic/session";
import { linkEvent, projectOfEvent, removeEvent } from "@/logic/setup-events";
import { placeInCycle } from "@/logic/cycles";
import { routineName } from "@/logic/labels";
import { belongsField, copyToRoutine, giveToRoutine, leaveOut, SHARED, staysHere, type Belongs } from "@/logic/routines";
import { changeHours, forgetTimes, setWorkCap } from "@/logic/typical-week";
import { addDayReminder, addWeeklyTime, categoryLike, changeEvent, clockText as toClock, eventWords, FIRST, LAST, markedTime, paintFree, projectNames, remindersOnWeekday, repeatingEvents, repeatsHow, routineDay, ROWS, setRepeats, shadedCells, STEP, toggleFlag, type GridRange, type Repeats } from "@/logic/weekly-routine";
import { ProjectSelect } from "./project-select";
import { ROUTINE_MARKER } from "@/logic/routine-filter";
import { matchesFind } from "@/logic/find";
import { useViewFind } from "./view-find";
import { Lit, LitSearch } from "./lit";

const ROW_PX = 16;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hoursText = (h: number) => `${+h.toFixed(2)}h`;
const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

type Tool = "add" | "free" | "busy";
type Sel = { type: "event"; id: string } | { type: "new"; day: number; start: string; end: string } | { type: "check"; id: string } | null;

/**
 * The Routine (Setup → Routine): what repeats every week, on one grid. Free
 * time is the green background (paint it, or keep plain hours per day);
 * repeating events and each project's recurring times sit on top (drag to
 * add, click to edit, with the project's rules alongside); the daily
 * checklist is the row underneath. Every edit is one undo step.
 */
export function WeekPattern({
  inputs,
  update,
  focus,
  belongs,
}: {
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  /** a routine's grid: events can move or be copied between routines */
  belongs?: Belongs;
  /** open this event's editor (the palette's "go to" an event); `n` changes on each request */
  focus?: { eventId: string; n: number } | null;
}) {
  const [tool, setTool] = useState<Tool>("add");
  // what the background shades: the time outside the work window (quiet, the default) or the window itself
  const [shade, setShade] = useState<"off" | "window">("off");
  const [sel, setSel] = useState<Sel>(focus ? { type: "event", id: focus.eventId } : null);
  // something picked: the Selection view shows it (selection-slot.tsx)
  const inSelection = useInSelection();
  // closed (its tab, its layout): what it showed in Selection goes with it
  useEffect(() => () => releaseSelection("routine"), []);
  useEffect(() => {
    if (sel) claimSelection("routine");
    else releaseSelection("routine");
  }, [sel]);
  const [seenFocus, setSeenFocus] = useState(focus?.n);
  if (focus && focus.n !== seenFocus) {
    setSeenFocus(focus.n);
    setSel({ type: "event", id: focus.eventId });
  }
  // the opened event's editor and its first block on screen
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => {
      document.querySelector('[aria-label="Week details"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      document.querySelector(`[data-event-block="${CSS.escape(focus.eventId)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 50);
    return () => clearTimeout(t);
  }, [focus]);
  // the palette's commands for this view: show all, and the selected event as a marker
  const selEventId = sel?.type === "event" ? sel.id : null;
  useEffect(() => {
    const onMenu = (ev: Event) => {
      const id = (ev as CustomEvent<string>).detail;
      if (id === ROUTINE_MARKER && selEventId)
        update((d) => toggleFlag(d, selEventId));
    };
    window.addEventListener(MENU_EVENT, onMenu);
    return () => window.removeEventListener(MENU_EVENT, onMenu);
  }, [selEventId, update]);
  const [drag, setDrag] = useState<GridRange | null>(null);
  const grid = inputs.capacity.weekGrid;
  const repeating = repeatingEvents(inputs);
  // on another routine's grid, an event every routine shares is marked (its editor can leave it out here)
  const SharedMark = () => (
    <span role="img" aria-label="shared" className="absolute top-0.5 right-0.5 text-muted-foreground">
      <Link2 aria-hidden className="size-2.5" />
    </span>
  );

  // Find in this view: what doesn't match fades
  const weekRef = useRef<HTMLDivElement>(null);
  const find = useViewFind("routine", weekRef);
  const found = (e: CalendarEvent) => !find.query || matchesFind(find.query, ...eventWords(inputs, e));
  // `at`: a day and its minutes, the order Find goes through them
  const mark = (is: boolean, at?: number) => (find.query && is ? { "data-found": true, "data-found-at": at } : {});

  // a new time takes the keys to its name (NewTime); added or dropped, they come back here
  const toGrid = () => weekRef.current?.querySelector<HTMLElement>('[aria-label="Week grid"]')?.focus({ preventScroll: true });
  // a range (days d0–d1, rows r0–r1): paint or erase free time across days, or mark a new time on one day;
  // the mouse's drag and the keyboard's range both end here
  const applyRange = (drag: GridRange) => {
      if (tool === "add") return setSel({ type: "new", ...markedTime(drag) });
      update((d) => paintFree(d, drag, tool === "free"));
  };
  // dragging
  useEffect(() => {
    if (!drag) return;
    const up = () => {
      setDrag(null);
      applyRange(drag);
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [drag, tool, update]); // eslint-disable-line react-hooks/exhaustive-deps

  // the keyboard: a cursor cell, and a range from where Shift+arrows started (keymap scope "grid")
  const [kb, setKb] = useState<{ d: number; r: number; ad: number; ar: number }>(() => ({ d: 0, r: (9 * 60 - FIRST) / STEP, ad: 0, ar: (9 * 60 - FIRST) / STEP }));
  const [gridFocus, setGridFocus] = useState(false);
  // the mouse made the last move: the keys' cursor and range are not drawn (they'd be a stray box at an old cell) until a key moves them again
  const [pointerLast, setPointerLast] = useState(false);
  const km = useKeymap();
  const kbRange = { d0: tool === "add" ? kb.ad : Math.min(kb.ad, kb.d), d1: tool === "add" ? kb.ad : Math.max(kb.ad, kb.d), r0: Math.min(kb.ar, kb.r), r1: Math.max(kb.ar, kb.r) };
  const onGridKey = (e: React.KeyboardEvent) => {
    // keys on an event inside the grid are that event's
    if (e.target !== e.currentTarget) return;
    const a = actionOf(e.nativeEvent, "grid");
    if (!a) return;
    setPointerLast(false);
    const clampD = (x: number) => Math.max(0, Math.min(6, x));
    const clampR = (x: number) => Math.max(0, Math.min(ROWS - 1, x));
    const move: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    const m = a.match(/^grid-(extend-)?(left|right|up|down)$/);
    if (m) {
      const [dd, dr] = move[m[2]];
      // adding a time is on one day: sideways it moves the day, it doesn't stretch across days
      const stretch = !!m[1] && !(tool === "add" && dd !== 0);
      setKb((k) => {
        const d = clampD(k.d + dd);
        const r = clampR(k.r + dr);
        return stretch ? { ...k, d, r } : { d, r, ad: d, ar: r };
      });
    } else if (a === "grid-start" || a === "grid-end") setKb((k) => ({ ...k, r: a === "grid-start" ? 0 : ROWS - 1, ...(!e.shiftKey && { ar: a === "grid-start" ? 0 : ROWS - 1, ad: k.d }) }));
    else if (a === "grid-apply") {
      applyRange(kbRange);
      setKb((k) => ({ ...k, ad: k.d, ar: k.r }));
    } else if (a === "grid-cancel") {
      if (kb.ad === kb.d && kb.ar === kb.r) return; // nothing to drop: Esc goes on (closes what's open)
      setKb((k) => ({ ...k, ad: k.d, ar: k.r }));
    }
    e.preventDefault();
    // the grid's keys are its own: not also the app's (a letter for the task, an arrow for a list)
    e.stopPropagation();
  };

  const rowAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(ROWS - 1, Math.floor((e.clientY - r.top) / ROW_PX)));
  };
  const inDrag = (day: number) => !!drag && day >= Math.min(drag.d0, tool === "add" ? drag.d0 : drag.d1) && day <= Math.max(drag.d0, tool === "add" ? drag.d0 : drag.d1);

  return (
    <LitSearch by={find.lits}>
    <div className={cn("grid gap-4", !inSelection && "@3xl:grid-cols-[minmax(0,1fr)_380px]")}>
      <div ref={weekRef} className="flex min-w-0 flex-col gap-2 select-none">
        {find.bar}
        <div className="flex flex-wrap items-center gap-1 text-xs" role="radiogroup" aria-label="Tool">
          {(
            [
              ["add", <Plus key="i" className="size-3.5" />, "Add a time", "Drag on a day to add an event or a project's recurring time"],
              ["free", <Paintbrush key="i" className="size-3.5" />, "Paint work time", "Drag across the days and hours shed may plan work in"],
              ["busy", <Eraser key="i" className="size-3.5" />, "Erase work time", "Drag over the hours it may not"],
            ] as const
          ).map(([k, icon, label, title]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={tool === k}
              title={title}
              onClick={() => setTool(k)}
              className={cn("flex items-center gap-1 rounded-sm border px-2.5 py-1", tool === k ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {icon}
              {label}
            </button>
          ))}
          <span className="ml-auto flex items-center gap-1 text-muted-foreground">
            Shade
            <select
              value={shade}
              onChange={(e) => setShade(e.target.value as "off" | "window")}
              className="h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground"
              aria-label="What the background shows"
              title="Shade the time you don't work (quieter), or your work time"
            >
              <option value="off">not work time</option>
              <option value="window">work time</option>
            </select>
          </span>
          <InfoTip label="About the week">
            Green is the time you are usually free to work; events and classes take their time out of it. Without painted times, each day just has a number of hours (set them on the right). Classes in a project make tasks by its rules.
          </InfoTip>
        </div>
        {/* always takes its room: shown on focus, it would push the grid down between a press and its release, and a click or a drag would land elsewhere */}
        <p id="week-grid-help" className={cn("text-[11px] text-muted-foreground", !gridFocus && "invisible")}>
          {km.text("grid-left")}/{km.text("grid-right")}/{km.text("grid-up")}/{km.text("grid-down")} move · {km.text("grid-extend-down")} and the other Shift+arrows stretch a range · {km.text("grid-apply")}{" "}
          {tool === "add" ? "adds a time there" : tool === "free" ? "paints it free" : "erases it"} · {km.text("grid-cancel")} drops the range
        </p>
        <p className="sr-only" aria-live="polite">
          {gridFocus ? `${WEEKDAY_SHORT[kb.d]} ${toClock(FIRST + kb.r * STEP)}${kbRange.r0 !== kbRange.r1 || kbRange.d0 !== kbRange.d1 ? `, range ${WEEKDAY_SHORT[kbRange.d0]}${kbRange.d1 !== kbRange.d0 ? `–${WEEKDAY_SHORT[kbRange.d1]}` : ""} ${toClock(FIRST + kbRange.r0 * STEP)}–${toClock(FIRST + (kbRange.r1 + 1) * STEP)}` : ""}` : ""}
        </p>
        <div
          className="flex rounded-sm text-[10px] outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60"
          aria-label="Week grid"
          role="grid"
          tabIndex={0}
          aria-describedby="week-grid-help"
          onKeyDown={onGridKey}
          // an event in the grid that has the focus (a click, Tab) isn't the cell cursor's
          onFocus={(e) => setGridFocus(e.target === e.currentTarget)}
          onBlur={() => setGridFocus(false)}
        >
          <div className="w-10 shrink-0 pt-8">
            {Array.from({ length: ROWS }, (_, i) => (
              <div key={i} style={{ height: ROW_PX }} className="pr-1 text-right text-muted-foreground tabular-nums">
                {i % 2 === 0 ? toClock(FIRST + i * STEP) : ""}
              </div>
            ))}
          </div>
          {WEEKDAY_SHORT.map((name, day) => {
            const { date, commutes, followers, blocks, lanes } = routineDay(inputs, repeating, day, belongs);
            return (
              <div key={day} className="min-w-0 flex-1">
                <div className="flex h-8 flex-col items-center justify-center text-xs text-muted-foreground">
                  <span>{name}</span>
                  <span className="text-[10px] tabular-nums" title="Hours of work time; then, if set, the most work that day">
                    {hoursText(inputs.capacity.weekday[day])} window
                    {inputs.capacity.workCap?.[day] != null && ` · ≤${hoursText(inputs.capacity.workCap[day]!)}`}
                  </span>
                </div>
                <div
                  className={cn("relative border-l border-border/60", tool === "add" ? "cursor-crosshair" : "cursor-cell")}
                  style={{ height: ROWS * ROW_PX }}
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest("[data-block]")) return;
                    const r = rowAt(e);
                    setPointerLast(true);
                    // keys go on from where the mouse is
                    setKb({ d: day, r, ad: day, ar: r });
                    setDrag({ d0: day, d1: day, r0: r, r1: r });
                  }}
                  onPointerMove={(e) => {
                    if (!drag) return;
                    const r = rowAt(e);
                    if (r !== drag.r1 || day !== drag.d1) setDrag({ ...drag, r1: r, d1: day });
                  }}
                >
                  {Array.from({ length: ROWS }, (_, i) => (
                    <div key={i} className={cn("pointer-events-none border-t", i % 2 === 0 ? "border-border/50" : "border-border/20")} style={{ height: ROW_PX }} />
                  ))}
                  {grid &&
                    shadedCells(grid[day], shade).map(([a, b]) => {
                      const top = ((Math.max(FIRST, a * 30) - FIRST) / STEP) * ROW_PX;
                      const h = ((Math.min(LAST, b * 30) - Math.max(FIRST, a * 30)) / STEP) * ROW_PX;
                      return h > 0 ? (
                        <div key={a} className={cn("pointer-events-none absolute inset-x-0", shade === "window" ? "bg-emerald-500/15" : "bg-muted/50")} style={{ top, height: h }} title={shade === "window" ? "Work time" : "Not work time"} />
                      ) : null;
                    })}
                  {commutes.map((c) => {
                    const top = ((Math.max(FIRST, c.start) - FIRST) / STEP) * ROW_PX;
                    const h = ((Math.min(LAST, c.end) - Math.max(FIRST, c.start)) / STEP) * ROW_PX;
                    return h > 0 ? (
                      <div
                        key={`${c.start}-${c.title}`}
                        className="pointer-events-none absolute inset-x-0 overflow-hidden px-1 text-[10px] leading-tight text-muted-foreground"
                        style={{ top, height: h, background: "repeating-linear-gradient(135deg, color-mix(in srgb, var(--muted-foreground) 18%, transparent) 0 4px, transparent 4px 8px)" }}
                        title={`${c.title} (${date})`}
                      >
                        {c.commute ? `→ ${c.commute.to}` : ""}
                      </div>
                    ) : null;
                  })}
                  {drag && inDrag(day) && (
                    <div
                      className={cn("pointer-events-none absolute inset-x-0.5 z-[3] rounded px-1 ring-1", tool === "add" ? "bg-sky-400/30 ring-sky-400" : tool === "free" ? "bg-emerald-400/30 ring-emerald-400" : "bg-zinc-400/30 ring-zinc-400")}
                      style={{ top: Math.min(drag.r0, drag.r1) * ROW_PX, height: (Math.abs(drag.r0 - drag.r1) + 1) * ROW_PX }}
                    >
                      {/* how long, while dragging */}
                      <RangeLabel from={FIRST + Math.min(drag.r0, drag.r1) * STEP} to={FIRST + (Math.max(drag.r0, drag.r1) + 1) * STEP} />
                    </div>
                  )}
                  {/* the keyboard's cursor and range (only while the grid has focus) */}
                  {gridFocus && !pointerLast && day >= kbRange.d0 && day <= kbRange.d1 && (kbRange.r0 !== kbRange.r1 || kbRange.d0 !== kbRange.d1) && (
                    <div
                      className={cn("pointer-events-none absolute inset-x-0.5 z-[3] rounded px-1 ring-1", tool === "add" ? "bg-sky-400/30 ring-sky-400" : tool === "free" ? "bg-emerald-400/30 ring-emerald-400" : "bg-zinc-400/30 ring-zinc-400")}
                      style={{ top: kbRange.r0 * ROW_PX, height: (kbRange.r1 - kbRange.r0 + 1) * ROW_PX }}
                    >
                      {day === kbRange.d0 && <RangeLabel from={FIRST + kbRange.r0 * STEP} to={FIRST + (kbRange.r1 + 1) * STEP} />}
                    </div>
                  )}
                  {gridFocus && !pointerLast && day === kb.d && (
                    <div data-grid-cursor className="pointer-events-none absolute inset-x-0 z-[4] rounded-sm ring-2 ring-sky-300" style={{ top: kb.r * ROW_PX, height: ROW_PX }} />
                  )}
                  {/* the range just marked stays shown while you say what it is */}
                  {!drag && sel?.type === "new" && sel.day === day && (
                    <div
                      className="pointer-events-none absolute inset-x-0.5 z-[3] rounded bg-sky-400/25 px-1 ring-2 ring-sky-400 backdrop-blur-[2px]"
                      style={{ top: ((toMin(sel.start) - FIRST) / STEP) * ROW_PX, height: ((toMin(sel.end) - toMin(sel.start)) / STEP) * ROW_PX }}
                    >
                      <RangeLabel from={toMin(sel.start)} to={toMin(sel.end)} />
                    </div>
                  )}
                  {followers.map((o, i) => {
                    const ev = o.event;
                    const top = ((Math.max(FIRST, o.start) - FIRST) / STEP) * ROW_PX;
                    const h = Math.max(ROW_PX / 2, ((Math.min(LAST, o.end) - Math.max(FIRST, o.start)) / STEP) * ROW_PX);
                    const c = o.color;
                    return (
                      <button
                        key={`f${i}`}
                        type="button"
                        data-block
                        data-event-block={ev.id}
                        {...mark(found(ev), day * 1440 + o.start)}
                        onClick={() => setSel({ type: "event", id: ev.id })}
                        className={cn("absolute overflow-hidden rounded px-1 text-left leading-tight", !found(ev) && "opacity-15", sel?.type === "event" && sel.id === ev.id && "ring-2 ring-foreground")}
                        style={{ top, height: h, ...(o.over ? { left: "35%", width: "65%", zIndex: 2 } : { left: 0, width: "100%", zIndex: 1 }), background: `color-mix(in srgb, ${c} 25%, var(--background))`, borderLeft: `3px dashed ${c}` }}
                        title={o.hover}
                      >
                        {o.shared && <SharedMark />}
                        <span className="block truncate font-medium text-foreground">
                          {o.after ? "↳ " : "~ "}
                          <Lit text={ev.title} />
                        </span>
                      </button>
                    );
                  })}
                  {blocks.map(({ event: e, start, end, color: c, over, shared, lane, hover }) => {
                    const top = ((Math.max(FIRST, start) - FIRST) / STEP) * ROW_PX;
                    // a short time still gets a block you can see and click (a quarter of an hour is 8px): at least one row; the hover keeps its real times
                    const h = Math.max(ROW_PX, ((Math.min(LAST, end) - Math.max(FIRST, start)) / STEP) * ROW_PX);
                    // a routine over a fixed event: on top, from a third of the width, so the class's name stays visible
                    const place = e.flex ? (over ? { left: "35%", width: "65%", zIndex: 2 } : { left: 0, width: "100%", zIndex: 1 }) : { left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` };
                    if (e.marker) {
                      // a flag at its start (the strip beside it is its real length); it takes no lane
                      const real = Math.max(2, ((Math.min(LAST, end) - Math.max(FIRST, start)) / STEP) * ROW_PX);
                      return (
                        <button
                          key={e.id}
                          type="button"
                          data-block
                          data-event-block={e.id}
                          data-marker
                          {...mark(found(e), day * 1440 + start)}
                          onClick={() => setSel({ type: "event", id: e.id })}
                          className={cn("absolute flex items-center gap-0.5 rounded-r px-1 text-left leading-tight", !found(e) && "opacity-15", sel?.type === "event" && sel.id === e.id && "ring-2 ring-foreground")}
                          style={{ top, height: ROW_PX, left: 0, maxWidth: "100%", zIndex: 3, background: `color-mix(in srgb, ${c} 35%, var(--background))` }}
                          title={hover}
                        >
                          <span aria-hidden className="pointer-events-none absolute top-0 left-0 w-[3px]" style={{ height: real, background: c }} />
                          <Flag className="ml-0.5 size-3 shrink-0" style={{ color: c }} aria-hidden />
                          <span className="truncate font-medium text-foreground"><Lit text={e.title} /></span>
                        </button>
                      );
                    }
                    return (
                      <button
                        key={e.id}
                        type="button"
                        data-block
                        data-event-block={e.id}
                        {...mark(found(e), day * 1440 + start)}
                        onClick={() => setSel({ type: "event", id: e.id })}
                        className={cn("absolute overflow-hidden rounded px-1 text-left leading-tight", sel?.type === "event" && sel.id === e.id && "ring-2 ring-foreground")}
                        style={{ top, height: h, ...place, background: e.flex ? `color-mix(in srgb, ${c} 25%, var(--background))` : `${c}33`, borderLeft: `3px ${e.flex || e.everyDays ? "dashed" : "solid"} ${c}`, ...(!found(e) ? { opacity: 0.15 } : e.everyDays && { opacity: 0.75 }) }}
                        title={hover}
                      >
                        {shared && <SharedMark />}
                        <span className="block truncate font-medium text-foreground">
                          {e.flex && "~ "}
                          <Lit text={e.title} />
                        </span>
                        {e.everyDays && <span className="block truncate text-muted-foreground">every {e.everyDays} days</span>}
                        {e.kind && <span className="block truncate text-muted-foreground">{e.kind}</span>}
                        {e.place && <span className="block truncate text-muted-foreground">{e.place}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {/* reminders on weekdays (the old daily checklist), under each day */}
        <div className="flex text-[11px]" aria-label="Reminders">
          <div className="flex w-10 shrink-0 items-start justify-end pt-1 pr-1 text-muted-foreground" title="Reminders on weekdays: ticked in Today, never planned; their minutes come off the day">
            Remind
          </div>
          {WEEKDAY_SHORT.map((name, day) => (
            <div key={day} className="flex min-w-0 flex-1 flex-col gap-0.5 border-l border-border/60 px-0.5 pt-1">
              {remindersOnWeekday(inputs.work, day).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    {...mark(matchesFind(find.query, c.name))}
                    onClick={() => setSel({ type: "check", id: c.id })}
                    className={cn(!matchesFind(find.query, c.name) && "opacity-15", "truncate rounded bg-violet-400/10 px-1 text-left hover:bg-violet-400/20", sel?.type === "check" && sel.id === c.id && "ring-1 ring-foreground")}
                    title={`${c.name}${c.minutes ? ` ${c.minutes}m` : ""}`}
                  >
                    <Lit text={c.name} /> {c.minutes ? <span className="text-muted-foreground">{c.minutes}m</span> : null}
                  </button>
                ))}
              <button
                type="button"
                aria-label={`Add a reminder on ${name}`}
                onClick={() => {
                  const id = uid();
                  update((d) => addDayReminder(d, id, day));
                  setSel({ type: "check", id });
                }}
                className="self-start rounded px-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                + add
              </button>
            </div>
          ))}
        </div>
        <CyclesPanel inputs={inputs} update={update} onOpen={(id) => setSel({ type: "event", id })} />
      </div>

      {/* nothing picked: the routine's summary (hours per day) stays here, under the week */}
      {inSelection && !sel ? (
        <section className="flex flex-col gap-3 rounded-lg border border-border/70 p-3 text-sm" aria-label="Week details">
          <WeekSummary inputs={inputs} update={update} />
        </section>
      ) : (
      <InSelection owner="routine">
      <aside data-area={inSelection ? undefined : "Week details"} className={cn("flex flex-col gap-3 text-sm", inSelection ? "p-3" : "self-start rounded-lg border border-border/70 p-3 @3xl:sticky @3xl:top-3")} aria-label="Week details">
        {sel?.type === "event" ? (
          <EventEditor key={sel.id} inputs={inputs} id={sel.id} update={update} onDone={() => setSel(null)} belongs={belongs} />
        ) : sel?.type === "new" ? (
          <NewTime key={`${sel.day}|${sel.start}|${sel.end}`} inputs={inputs} slot={sel} update={update} onAdded={(id) => (setSel({ type: "event", id }), toGrid())} onCancel={() => (setSel(null), toGrid())} />
        ) : sel?.type === "check" ? (
          <ChecklistEditor key={sel.id} inputs={inputs} id={sel.id} update={update} onDone={() => setSel(null)} />
        ) : (
          <WeekSummary inputs={inputs} update={update} />
        )}
      </aside>
      </InSelection>
      )}
    </div>
    </LitSearch>
  );
}

export function DayChips({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-0.5" role="group" aria-label="Days">
      {WEEKDAY_SHORT.map((n, i) => (
        <button
          key={n}
          type="button"
          aria-pressed={value.includes(i)}
          onClick={() => {
            const next = value.includes(i) ? value.filter((x) => x !== i) : [...value, i].sort();
            if (next.length) onChange(next);
          }}
          className={cn("rounded border px-1.5 py-0.5 text-[11px]", value.includes(i) ? "border-foreground/50 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

function WeekSummary({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const grid = inputs.capacity.weekGrid;
  return (
    <div className="flex flex-col gap-2 text-xs">
      <p className="text-sm">Your routine</p>
      <p className="text-muted-foreground">Drag on a day to add a class or an event. Click one to change it and, for a project, its rules. Paint work time with the brush, or set hours per day below.</p>
      <p className="text-muted-foreground tabular-nums">{hoursText(inputs.capacity.weekday.reduce((a, b) => a + b, 0))} of work time in a typical week; classes, meals and commutes come out of it.</p>
      {grid ? (
        <Button
          size="xs"
          variant="ghost"
          className="self-start"
          title="Keep the hours per day but forget the exact times"
          onClick={() => update(forgetTimes)}
        >
          Use hours per day instead
        </Button>
      ) : (
        <>
          <span className="text-muted-foreground">Hours per day</span>
          <div className="grid grid-cols-7 gap-1">
            {WEEKDAY_SHORT.map((n, i) => (
              <label key={n} className="flex flex-col items-center gap-0.5 text-[11px] text-muted-foreground">
                {n}
                <DurationField value={inputs.capacity.weekday[i]} onChange={(v) => update((d) => changeHours(d, [i], () => v), `weekday-${i}`)} min={0} max={24} presets={[0, 2, 4, 6, 8]} className="w-full" aria-label={`Hours on ${n}`} />
              </label>
            ))}
          </div>
        </>
      )}
      <span className="mt-1 flex items-center gap-1 text-muted-foreground">
        Work at most
        <InfoTip>
          How much work you want each day, at most. The plan fills up to this inside your work time, around classes, meals and commutes; never more than they leave. Empty means no limit. A known change on a date still decides that day.
        </InfoTip>
      </span>
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAY_SHORT.map((n, i) => {
          const cap = inputs.capacity.workCap?.[i] ?? null;
          const setCap = (v: number | null) => update((d) => setWorkCap(d, i, v), `cap-${i}`);
          return (
            <label key={n} className="flex flex-col items-center gap-0.5 text-[11px] text-muted-foreground">
              {n}
              {cap === null ? (
                <button type="button" onClick={() => setCap(Math.min(6, inputs.capacity.weekday[i]))} className="h-7 w-full rounded-md border border-dashed border-border text-[11px] hover:text-foreground" aria-label={`Set work hours on ${n}`} title="No limit; click to set one">
                  no limit
                </button>
              ) : (
                <span className="flex w-full flex-col items-center gap-0.5">
                  <DurationField value={cap} onChange={(v) => setCap(v)} min={0} max={24} presets={[2, 4, 5, 6, 8]} className="w-full" aria-label={`Work at most on ${n}`} />
                  <button type="button" onClick={() => setCap(null)} className="text-[10px] hover:text-foreground" aria-label={`No limit on ${n}`}>
                    no limit
                  </button>
                </span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function NewTime({
  inputs,
  slot,
  update,
  onAdded,
  onCancel,
}: {
  inputs: PlanInput;
  slot: { day: number; start: string; end: string };
  update: (m: Mutator, key?: string) => void;
  onAdded: (id: string) => void;
  onCancel: () => void;
}) {
  const projects = projectNames(inputs.work);
  const [what, setWhat] = useState<"project" | "event">(projects.length ? "project" : "event");
  const [project, setProject] = useState(projects[0] ?? "");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(slot.start);
  const [end, setEnd] = useState(slot.end);
  const [kind, setKind] = useState("");
  const [place, setPlace] = useState("");
  const name = what === "project" ? project.trim() : title.trim();
  const like = categoryLike(inputs.events, name);
  const [category, setCategory] = useState(what === "project" ? like : "");
  const ready = !!name && end > start;
  const add = () => {
    const id = uid();
    update((d) => addWeeklyTime(d, id, { name, inProject: what === "project", day: slot.day, start, end, category, kind, place }));
    onAdded(id);
  };
  // the range is marked: what it is comes next, so the keys are in its name (Enter adds, Esc goes back to the grid)
  const naming = {
    autoFocus: true,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && ready) add();
      else if (e.key === "Escape") onCancel();
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  return (
    <div className="flex flex-col gap-2 text-xs" aria-label="New time">
      <p className="text-sm">
        New on {WEEKDAY_SHORT[slot.day]}, every week
      </p>
      <div className="flex flex-col gap-1" role="radiogroup" aria-label="What is it">
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={what === "project"} onChange={() => (setWhat("project"), setCategory(like))} /> A recurring time in a project (a class, a meeting…) that makes tasks
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={what === "event"} onChange={() => (setWhat("event"), setCategory(""))} /> An event that only takes the time (gym, commute…)
        </label>
      </div>
      {what === "project" ? (
        <label className="flex flex-col gap-0.5 text-muted-foreground">
          Project (pick or type a new one)
          <input {...naming} list="wp-projects" value={project} onChange={(e) => setProject(e.target.value)} className={cn(input, "w-full")} aria-label="Project" placeholder="SO" />
          <datalist id="wp-projects">
            {projects.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
      ) : (
        <input {...naming} value={title} onChange={(e) => setTitle(e.target.value)} className={cn(input, "w-full")} aria-label="Title" placeholder="Gym" />
      )}
      <ExpandableRange start={start} end={end} onChange={(a, b) => (setStart(a), setEnd(b))}>
        <TimeField step={900} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={input} aria-label="Starts" />–
        <TimeField step={900} value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} className={input} aria-label="Ends" />
      </ExpandableRange>
      <div className="flex flex-wrap items-center gap-1">
        <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="category" className={cn(input, "w-24")} aria-label="Category" />
        {what === "project" && <input value={kind} onChange={(e) => setKind(e.target.value)} placeholder="kind (theory, lab)" className={cn(input, "w-28")} aria-label="Kind" />}
        <PlaceSelect inputs={inputs} value={place || undefined} onChange={(v) => setPlace(v ?? "")} project={what === "project" ? project.trim() : undefined} />
      </div>
      <div className="flex gap-1">
        <Button
          size="sm"
          disabled={!ready}
          onClick={add}
        >
          Add
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * Which routine an event belongs to: every routine (shared, unless one pauses it) or one routine only.
 * Picking another routine moves it there; "Copy to…" makes a copy that belongs to another routine.
 * The palette's "Event: belongs to…" and "Event: copy to routine…" focus these (commands.ts).
 */
function RoutineField({ belongs, id, update, onGone }: { belongs: Belongs; id: string; update: (m: Mutator, key?: string) => void; onGone: () => void }) {
  const field = belongsField(belongs, id);
  const belongsRef = useRef<HTMLSelectElement>(null);
  const copyRef = useRef<HTMLSelectElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (cmd === "event-skip-routine") return skipRef.current?.click();
      const el = cmd === "event-routine" ? belongsRef.current : cmd === "event-copy-routine" ? copyRef.current : null;
      if (el) requestAnimationFrame(() => el.focus());
    };
    window.addEventListener(MENU_EVENT, on);
    return () => window.removeEventListener(MENU_EVENT, on);
  }, []);
  if (!field) return null;
  const { inputs: full, current } = belongs;
  const { canSkip } = field;
  const move = (v: string) => {
    update((d) => giveToRoutine(d, id, v));
    if (!staysHere(belongs, id, v)) onGone();
  };
  const skip = () => {
    if (!canSkip) return;
    update((d) => leaveOut(d, current, id));
    onGone();
  };
  const copy = (to: string) => {
    if (!to) return;
    update((d) => copyToRoutine(d, full, id, to, uid()));
    setCopied(routineName(full, to));
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
        <label className="flex items-center gap-1">
          Belongs to
          <select ref={belongsRef} value={field.value} onChange={(e) => move(e.target.value)} className={input} aria-label="Belongs to">
            <option value={SHARED}>Every routine (shared)</option>
            {field.routines.map((r) => (
              <option key={r.id} value={r.id}>
                Only {r.name}
                {r.here ? " (this one)" : ""}
              </option>
            ))}
          </select>
        </label>
        <InfoTip>Shared: on every routine&apos;s days, unless a routine pauses it. Only one routine: on that routine&apos;s days alone; picking another moves it there.</InfoTip>
        <select ref={copyRef} value="" onChange={(e) => copy(e.target.value)} className={input} aria-label="Copy to routine">
          <option value="">Copy to…</option>
          {field.copyTo.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        {canSkip && (
          <Button ref={skipRef} size="xs" variant="outline" onClick={skip} title={`Not on ${routineName(full, current)}'s days; still on the others`}>
            <EyeOff /> Leave out here
          </Button>
        )}
      </div>
      {copied && <p className="text-[11px] text-muted-foreground" role="status">Copied to {copied}: edit it on its grid.</p>}
    </div>
  );
}

function EventEditor({ inputs, id, update, onDone, belongs }: { inputs: PlanInput; id: string; update: (m: Mutator, key?: string) => void; onDone: () => void; belongs?: Belongs }) {
  const e = inputs.events.find((x) => x.id === id);
  if (!e) return <p className="text-xs text-muted-foreground">That time is gone.</p>;
  const set = (patch: Partial<CalendarEvent>, key?: string) => update((d) => changeEvent(d, id, patch), key);
  const opt = (k: "kind" | "place", v: string) => set({ [k]: v.trim() || undefined }, `ev-${k}-${id}`);
  return (
    <div className="flex flex-col gap-3 text-xs" aria-label="Edit time">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1">
          <input
            value={e.title}
            onChange={(ev) => set({ title: ev.target.value }, `ev-title-${id}`)}
            className={cn(input, "min-w-0 flex-1 text-sm")}
            aria-label="Title"
          />
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Delete ${e.title}`}
            title="Delete (all weeks)"
            className="hover:text-red-300"
            onClick={() => {
              update((d) => removeEvent(d, id));
              onDone();
            }}
          >
            <Trash2 />
          </Button>
        </div>
        {/* on weekdays, or every N days (counted from its routine's first day, or `from`) */}
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <select
            value={repeatsHow(e)}
            onChange={(ev) => {
              const how = ev.target.value as Repeats;
              update((d) => setRepeats(d, inputs, id, how));
            }}
            className={input}
            aria-label="Repeats"
          >
            <option value="weekdays">On weekdays</option>
            <option value="every">Every N days</option>
            {!e.follows && <option value="cycle">In a cycle</option>}
          </select>
          {e.everyDays && e.cycle ? (
            <CycleNote inputs={inputs} id={id} />
          ) : e.everyDays ? (
            <label className="flex items-center gap-1 text-muted-foreground">
              every
              <input type="number" min={1} max={365} value={e.everyDays} onChange={(ev) => Number(ev.target.value) >= 1 && set({ everyDays: Math.min(365, Math.round(Number(ev.target.value))) }, `ev-every-${id}`)} className={cn(input, "w-14")} aria-label="Every how many days" />
              days
            </label>
          ) : (
            <DayChips value={e.weekdays ?? []} onChange={(v) => set({ weekdays: v })} />
          )}
        </div>
        <ExpandableRange start={e.start} end={e.end} onChange={(a, b) => set({ start: a, end: b }, `ev-r-${id}`)}>
          <TimeField step={900} value={e.start} onChange={(ev) => ev.target.value && ev.target.value < e.end && set({ start: ev.target.value }, `ev-s-${id}`)} className={input} aria-label="Starts" />–
          <TimeField step={900} value={e.end} onChange={(ev) => ev.target.value && ev.target.value > e.start && set({ end: ev.target.value }, `ev-e-${id}`)} className={input} aria-label="Ends" />
        </ExpandableRange>
        <div className="flex flex-wrap items-center gap-1">
          <input value={e.category} onChange={(ev) => set({ category: ev.target.value }, `ev-cat-${id}`)} placeholder="category" className={cn(input, "w-24")} aria-label="Category" />
          {e.project && <input defaultValue={e.kind ?? ""} onBlur={(ev) => opt("kind", ev.target.value)} placeholder="kind" className={cn(input, "w-24")} aria-label="Kind" />}
          <PlaceSelect inputs={inputs} value={e.place} onChange={(v) => opt("place", v ?? "")} project={e.project} update={update} />
          {!e.project && <ProjectSelect work={inputs.work} value={projectOfEvent(inputs, e)?.id} onChange={(pid) => update((d) => linkEvent(d, id, pid))} />}
        </div>
        <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
          From
          <DateField className="w-36" value={e.from ?? inputs.horizon.start} onChange={(v) => set({ from: v })} aria-label="From" />
          to
          <DateField className="w-36" value={e.to ?? inputs.horizon.end} onChange={(v) => set({ to: v })} aria-label="To" />
        </div>
        <label className="flex items-center gap-1.5 text-muted-foreground" title="Draw it as a small flag at its start, so a short or tight event is readable. It still takes its time.">
          <input type="checkbox" checked={!!e.marker} onChange={(ev) => set({ marker: ev.target.checked || undefined }, `ev-marker-${id}`)} aria-label="Show as a marker" />
          Show as a marker (a small flag)
        </label>
        {belongs && (belongs.inputs.routines?.length ?? 0) > 0 && <RoutineField belongs={belongs} id={id} update={update} onGone={onDone} />}
        <FlexField
          id={e.title}
          flex={e.flex}
          onChange={(f) => set({ flex: f || undefined }, `ev-flex-${id}`)}
        />
        <p className="text-[11px] text-muted-foreground">Changes apply to every week. For one date (cancel, a test, a fixed time), use the Calendar.</p>
      </div>
      {e.project ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2">
          <span className="text-sm">
            {e.project} <span className="text-xs text-muted-foreground">project rules</span>
          </span>
          <ProjectRules inputs={inputs} project={e.project} update={update} />
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">An event takes its time; it makes no tasks. Put it in a project for rules like prep and review.</p>
      )}
    </div>
  );
}

function CycleNote({ inputs, id }: { inputs: PlanInput; id: string }) {
  const c = placeInCycle(inputs.events, id, todayISO());
  if (!c) return null;
  return (
    <span className="text-muted-foreground">
      day {c.day} of {c.of} in “{c.name}”, next {c.next}. Days and start are under the week.
    </span>
  );
}

function ChecklistEditor({ inputs, id, update, onDone }: { inputs: PlanInput; id: string; update: (m: Mutator, key?: string) => void; onDone: () => void }) {
  const w = inputs.work.find((x) => x.id === id && x.reminder);
  if (!w) return <p className="text-xs text-muted-foreground">That reminder is gone.</p>;
  return (
    <div className="flex flex-col gap-2 text-xs" aria-label="Reminder">
      <span className="flex items-center gap-1 text-muted-foreground">
        Reminder
        <InfoTip>Ticked off in Today, never planned; its minutes come off the day. It&apos;s a task: search for it to set a start, an end or what it waits for.</InfoTip>
      </span>
      <ReminderRow w={w} update={update} onDelete={onDone} />
    </div>
  );
}

/** "09:00–10:30 · 1h30" inside a marked range. */
function RangeLabel({ from, to }: { from: number; to: number }) {
  return (
    <span className="block truncate text-[10px] leading-tight font-medium text-sky-100 tabular-nums">
      {toClock(from)}–{toClock(to)} · {formatDuration(to - from)}
    </span>
  );
}
