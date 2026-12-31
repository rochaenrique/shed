"use client";

import { ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { dayTint } from "@/logic/colors";
import { datesWeek } from "@/logic/dates-week";
import { useHiddenCategories } from "./use-stores";
import { matchesFind } from "@/logic/find";
import type { Marks } from "@/core/block-marks";
import { MARKED_INSIDE } from "./block-marks";
import { Lit } from "./lit";
import { dayMark } from "@/logic/mark-label";

const MORNING = 6 * 60;
const LAST = 24 * 60;
const STEP = 30;
const ROW_PX = 16;

/**
 * One real week of the Calendar at clock times: the routine as it
 * actually falls on those dates, with one-off changes, holidays, routines
 * moved to fit and commutes. Click a class or event to change it; click a
 * day's header for the day.
 */
export function DatesWeek({
  inputs,
  week,
  onWeek,
  today,
  selected,
  onOcc,
  onDay,
  query = "",
  marks = null,
}: {
  inputs: PlanInput;
  /** the Monday */
  week: ISODate;
  onWeek: (monday: ISODate) => void;
  today: ISODate;
  selected: { eventId: string; date: ISODate } | null;
  onOcc: (eventId: string, date: ISODate) => void;
  onDay: (date: ISODate) => void;
  /** Find in this view: what doesn't match it fades */
  query?: string;
  /** every block of something is shown (block-marks.ts): framed at its times, as no task is drawn here */
  marks?: Marks | null;
}) {
  const hidden = useHiddenCategories();
  const days = datesWeek(inputs, week, hidden);
  // the small hours only when an event across days ends in them (a night flight landing at 05:00)
  const FIRST = days.some((d) => d.smallHours) || marks?.blocks.some((b) => b.start < MORNING && days.some((d) => d.date === b.date)) ? 0 : MORNING;
  const ROWS = (LAST - FIRST) / STEP;
  return (
    <div className="flex min-w-0 flex-col gap-1 text-[10px]" aria-label="Week at clock times">
      <div className="flex items-center gap-1 text-xs">
        <Button size="icon-xs" variant="ghost" aria-label="Previous week" onClick={() => onWeek(addDays(week, -7))}>
          <ChevronLeft />
        </Button>
        <span className="tabular-nums">
          {formatShort(week)} – {formatShort(addDays(week, 6))}
        </span>
        <Button size="icon-xs" variant="ghost" aria-label="Next week" onClick={() => onWeek(addDays(week, 7))}>
          <ChevronRight />
        </Button>
      </div>
      <div className="flex">
        <div className="w-10 shrink-0 pt-10">
          {Array.from({ length: ROWS }, (_, i) => (
            <div key={i} style={{ height: ROW_PX }} className="pr-1 text-right text-muted-foreground tabular-nums">
              {i % 2 === 0 ? toClock(FIRST + i * STEP) : ""}
            </div>
          ))}
        </div>
        {days.map(({ date, inPlan, holiday, markers, tint, blocks }) => {
          const miss = (...texts: (string | null | undefined)[]) => (query ? !matchesFind(query, ...texts.map((t) => t ?? undefined)) : !!marks);
          const mark = dayMark(marks, date);
          const foundAs = date >= today ? "ahead" : "past";
          const holidayFound = !!holiday && !miss(holiday.label, ...holiday.categories);
          const marker = (query && markers.find((m) => !miss(m.title, m.kind))) || markers[0];
          return (
            <div key={date} data-tint={tint?.match} className={cn("min-w-0 flex-1", !inPlan && "opacity-50")} style={tint && { backgroundImage: dayTint(tint.color) }}>
              <button
                type="button"
                data-found={query && (holidayFound || (marker && !miss(marker.title, marker.kind))) ? foundAs : undefined}
                onClick={() => onDay(date)}
                className={cn("flex h-10 w-full flex-col items-center justify-center rounded text-xs hover:bg-muted/50", date === today && "text-sky-300")}
                title={[holiday && (holiday.label || `No ${holiday.categories.join(", ")}`), ...markers.map((m) => m.title)].filter(Boolean).join(" · ") || "Open the day"}
              >
                <span>
                  {WEEKDAY_SHORT[weekdayIndex(date)]} {Number(date.slice(8))}
                </span>
                <span className="flex max-w-full items-center gap-1 truncate text-[10px] text-muted-foreground">
                  {mark && (
                    <span data-testid="day-mark" title={mark.title} className={cn("shrink-0 rounded border border-fuchsia-400 px-0.5 text-fuchsia-200 tabular-nums", mark.far ? "border-dashed" : "bg-fuchsia-500/20 font-medium")}>
                      {mark.text}
                    </span>
                  )}
                  {holiday ? <span className={cn("text-rose-300", holiday && miss(holiday.label, ...holiday.categories) && "opacity-15")}><Lit text={holiday.label || "holiday"} /></span> : null}
                  {marker ? (
                    <span className={cn("flex items-center gap-0.5 text-violet-300", miss(marker.title, marker.kind) && "opacity-15")}>
                      <Flag className="size-2.5" />
                      <Lit text={marker.title} />
                    </span>
                  ) : null}
                </span>
              </button>
              <div className={cn("relative border-l border-border/60", holiday && "bg-rose-500/[0.05]")} style={{ height: ROWS * ROW_PX }}>
                {Array.from({ length: ROWS }, (_, i) => (
                  <div key={i} className={cn("pointer-events-none border-t", i % 2 === 0 ? "border-border/50" : "border-border/20")} style={{ height: ROW_PX }} />
                ))}
                {blocks.map((o, i) => {
                  const top = ((Math.max(FIRST, o.start) - FIRST) / STEP) * ROW_PX;
                  const h = ((Math.min(LAST, o.end) - Math.max(FIRST, o.start)) / STEP) * ROW_PX;
                  if (h <= 0) return null;
                  if (o.commute)
                    return (
                      <div
                        key={`c${i}`}
                        className={cn("pointer-events-none absolute inset-x-0 overflow-hidden px-1 leading-tight text-muted-foreground", miss(o.title, o.commute.from, o.commute.to) && "opacity-15")}
                        style={{ top, height: h, background: "repeating-linear-gradient(135deg, color-mix(in srgb, var(--muted-foreground) 18%, transparent) 0 4px, transparent 4px 8px)" }}
                        title={o.about}
                      >
                        → <Lit text={o.commute.to} />
                      </div>
                    );
                  const e = o.event;
                  const { color: c, flex, over, change, working } = e;
                  const isSel = selected?.eventId === o.eventId && selected.date === date;
                  const missed = !(!query && marks?.target.kind === "event" && marks.target.id === o.eventId) && miss(o.title, ...e.words);
                  // under half an hour: one line
                  const short = o.end - o.start <= 30 || e.marker;
                  return (
                    <button
                      key={`${o.eventId}${i}`}
                      type="button"
                      data-found={query && !missed ? foundAs : undefined}
                      onClick={() => onOcc(o.eventId, date)}
                      className={cn(
                        "absolute overflow-hidden rounded px-1 text-left leading-tight",
                        isSel && "ring-2 ring-foreground",
                        !isSel && e.stuck && "ring-1 ring-amber-400",
                        e.cancelled && "opacity-40 line-through",
                        flex && (over ? "z-[2]" : "z-[1]"),
                        missed && "opacity-15",
                      )}
                      style={{
                        top,
                        height: e.marker ? ROW_PX : Math.max(h, 9),
                        ...(over ? { left: "35%", width: "65%" } : { left: 0, width: "100%" }),
                        background: flex ? `color-mix(in srgb, ${c} 25%, var(--background))` : `${c}33`,
                        borderLeft: `3px ${flex ? "dashed" : "solid"} ${c}`,
                      }}
                      title={o.about}
                    >
                      {short ? (
                        <span className="block truncate font-medium text-foreground">
                          {e.marker && <Flag className="mr-0.5 inline size-3" style={{ color: c }} aria-hidden />}
                          {e.follows}
                          <Lit text={o.title} /> <span className="font-normal text-muted-foreground">{e.at}</span>
                        </span>
                      ) : (
                        <>
                          <span className="block truncate font-medium text-foreground">
                            {e.follows}
                            <Lit text={o.title} />
                          </span>
                          <span className="block truncate text-muted-foreground">
                            {e.at}
                            {e.shifted ? " ~" : ""}
                            {e.stuck && <span className="text-amber-300"> · overlaps</span>}
                            {change && <span className={change === "replaced" ? "text-amber-300" : "text-sky-300"}> · {change}</span>}
                            {working && <span className="text-emerald-300"> · {working}</span>}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
                {marks?.blocks
                  .filter((b) => b.date === date)
                  .map((b) => (
                    <div
                      key={`${b.workId}|${b.start}`}
                      data-marked
                      className={cn("pointer-events-none absolute inset-x-0.5 z-[3] rounded bg-fuchsia-500/15 px-1 leading-tight text-fuchsia-100 tabular-nums", MARKED_INSIDE)}
                      style={{ top: ((b.start - FIRST) / STEP) * ROW_PX, height: Math.max(((Math.min(LAST, b.end) - b.start) / STEP) * ROW_PX, 9) }}
                    >
                      {b.end - b.start >= 30 && `${toClock(b.start)}–${toClock(b.end)}`}
                    </div>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
