"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { addMonths, formatMonth, monthsBetween, monthStart, todayISO, type ISODate } from "@/core/dates";

/**
 * Getting around the dates of the views that go on for years (Calendar, Timeline, Week): the month in sight,
 * today, a month. One bar in each, and one way to ask a view for a date from elsewhere (`askDates`: the palette's
 * commands, a task's day, a search), which waits until the view is up.
 */
export type DatesView = "calendar" | "timeline" | "week";
export type DatesAsk = "today" | "month-next" | "month-prev" | "month-pick" | { date: ISODate };

/** The views' bars on screen, by view. */
const bars = new Map<DatesView, (ask: DatesAsk) => boolean>();
/** What else moves with a view's bar (the heat map and the weekly bars, with the Timeline's). */
const followers = new Map<DatesView, Set<(d: ISODate) => void>>();
let asked = 0;

/**
 * Ask a view for a date: at once when it's showing, else once it is (a layout switch takes a few frames). Asked from
 * the palette, once it has closed: closing gives the focus back to the day that had it, which scrolls to that day.
 */
export function askDates(view: DatesView, ask: DatesAsk) {
  const mine = ++asked;
  let waited = false;
  const go = (tries: number) => {
    // a later ask wins
    if (mine !== asked || tries <= 0) return;
    if (document.querySelector('[data-slot="dialog-content"]')) waited = true;
    else if (waited) waited = false;
    else if (bars.get(view)?.(ask)) return;
    setTimeout(() => go(tries - 1), 50);
  };
  go(60);
}

/** Runs with the date the view's bar goes to. */
export function useDatesFollow(view: DatesView, on: (d: ISODate) => void) {
  const latest = useRef(on);
  useEffect(() => {
    latest.current = on;
  });
  useEffect(() => {
    const f = (d: ISODate) => latest.current(d);
    const all = followers.get(view) ?? new Set();
    followers.set(view, all.add(f));
    return () => void all.delete(f);
  }, [view]);
}

export function DateNav({
  view,
  at,
  from,
  to,
  onGo,
}: {
  view: DatesView;
  /** a date in the month in sight */
  at: ISODate;
  from: ISODate;
  to: ISODate;
  /** show this date (`today`, a month's first day, or one asked for from elsewhere) */
  onGo: (d: ISODate) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const pick = useRef<HTMLSelectElement>(null);
  const months = monthsBetween(from, to);
  const here = monthStart(at);
  const go = (d: ISODate) => {
    // within the plan: a month's first day may be before its start
    const day = d < from ? from : d > to ? to : d;
    onGo(day);
    followers.get(view)?.forEach((f) => f(day));
  };
  const run = (ask: DatesAsk): boolean => {
    // not on screen yet (its tab behind another, its layout on the way)
    if (!root.current?.getClientRects().length) return false;
    if (ask === "today") go(todayISO());
    else if (ask === "month-next" || ask === "month-prev") go(addMonths(here, ask === "month-next" ? 1 : -1));
    else if (ask === "month-pick") {
      pick.current?.focus();
    } else go(ask.date);
    return true;
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const f = (ask: DatesAsk) => latest.current(ask);
    bars.set(view, f);
    return () => void (bars.get(view) === f && bars.delete(view));
  }, [view]);
  return (
    <div ref={root} className="flex items-center gap-0.5 text-xs" role="group" aria-label="Go to a date">
      <Button size="icon-xs" variant="ghost" aria-label="Previous month" title="Previous month" disabled={here <= from} onClick={() => run("month-prev")}>
        <ChevronLeft />
      </Button>
      <select ref={pick} aria-label="Month" title="Go to a month" value={here} onChange={(e) => go(e.target.value)} className="h-6 rounded-md bg-transparent px-1 font-medium text-foreground outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-sky-400">
        {/* a month outside the plan (the Week goes past its ends) */}
        {!months.includes(here) && <option value={here}>{formatMonth(here)}</option>}
        {months.map((m) => (
          <option key={m} value={m} className="bg-background">
            {formatMonth(m)}
          </option>
        ))}
      </select>
      <Button size="icon-xs" variant="ghost" aria-label="Next month" title="Next month" disabled={addMonths(here, 1) > to} onClick={() => run("month-next")}>
        <ChevronRight />
      </Button>
      <Button size="xs" variant="ghost" title="Go to today" onClick={() => run("today")}>
        Today
      </Button>
    </div>
  );
}
