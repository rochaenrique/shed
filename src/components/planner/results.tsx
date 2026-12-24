"use client";

import { AlertTriangle, Info, XCircle } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatShort, todayISO, WEEKDAY_SHORT } from "@/core/dates";
import { withTime } from "@/core/due-time";
import type { Fix } from "@/core/overcommit";
import { fmtH, type Schedule } from "@/core/schedule";
import { categoryColor } from "@/core/categories";
import { occurrenceLabel, occurrencesOn, toClock, type Occurrence } from "@/core/events";
import { entry, viewLog, type LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { revealAt, useSeen } from "@/lib/windowed";
import { useDatesFollow } from "./date-nav";
import { DurationField } from "./fields";
import type { Mutator, RecordLog } from "@/logic/session";
import { useAsk } from "./ask";
import { matchesFind } from "./view-find";
import type { Marks } from "@/core/block-marks";
import { FADED, MARKED_INSIDE, useMarkGo } from "./block-marks";

export function IssuesBanner({ sched, solveError, onFix }: { sched: Schedule | null; solveError: string | null; onFix?: (fix: Fix) => void }) {
  const [open, setOpen] = useState(false);
  const all = [...(solveError ? [{ severity: "error" as const, message: `Could not schedule: ${solveError}` }] : []), ...(sched?.issues ?? [])];
  const oc = sched?.overcommit ?? null;
  const folded = oc ? all.filter((i) => "folded" in i && i.folded) : [];
  const issues = oc ? all.filter((i) => !("folded" in i && i.folded)) : all;
  if (issues.length === 0 && !oc)
    return sched ? <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">Everything fits.</div> : null;
  return (
    <div className="flex flex-col gap-1">
      {oc && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" data-testid="overcommit">
          <div className="flex items-start gap-2 font-medium text-red-300">
            <XCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              {fmtH(oc.total)} more than you have{oc.byWhen ? `, first by ${withTime(formatShort(oc.byWhen), oc.byTime)} (${fmtH(oc.gapByWhen)} short then)` : ""}.
            </span>
          </div>
          <ul className="mt-1 ml-6 flex flex-col gap-0.5 text-xs text-red-200/90">
            {oc.groups.slice(0, 5).map((g) => (
              <li key={g.id}>
                <span className="tabular-nums">{fmtH(g.short)}</span> from {g.name}
                {g.items.length > 0 && <span className="text-red-200/60"> ({g.items.slice(0, 4).map((i) => `${i.name} ${fmtH(i.short)}`).join(", ")}{g.items.length > 4 ? ", …" : ""})</span>}
              </li>
            ))}
            {oc.groups.length > 5 && <li className="text-red-200/60">and {oc.groups.length - 5} more groups</li>}
          </ul>
          {oc.suggestions.length > 0 && (
            <div className="mt-2 ml-6 flex flex-col gap-1">
              <span className="text-xs text-red-200/70">Ways to fit it:</span>
              {oc.suggestions.map((sg, k) => (
                <div key={k} className="flex items-center gap-2 text-xs">
                  <span className="flex-1">{sg.text}.</span>
                  {onFix && (
                    <button type="button" onClick={() => onFix(sg.fix)} className="rounded border border-red-300/30 px-2 py-0.5 hover:bg-red-300/10">
                      Apply
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {folded.length > 0 && (
            <button type="button" onClick={() => setOpen((v) => !v)} className="mt-2 ml-6 text-xs text-red-200/70 underline-offset-2 hover:underline">
              {open ? "Hide" : "Show"} {folded.length} detail{folded.length > 1 ? "s" : ""}
            </button>
          )}
          {open && (
            <ul className="mt-1 ml-6 flex flex-col gap-0.5 text-xs text-red-200/80">
              {folded.map((i, k) => (
                <li key={k}>{i.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {issues.map((i, k) => {
        const Icon = i.severity === "error" ? XCircle : i.severity === "warning" ? AlertTriangle : Info;
        return (
          <div
            key={k}
            className={cn(
              "flex items-start gap-2 rounded-md border px-3 py-1.5 text-sm",
              i.severity === "error" && "border-red-500/30 bg-red-500/10 text-red-300",
              i.severity === "warning" && "border-amber-500/30 bg-amber-500/10 text-amber-200",
              i.severity === "info" && "border-border bg-muted/40 text-muted-foreground",
            )}
          >
            <Icon className="mt-0.5 size-4 shrink-0" />
            {i.message}
          </div>
        );
      })}
    </div>
  );
}

/** The first column of the tables below: as wide as its longest name, up to a point (a mono font: a character is 0.6 of its size, `rem`). */
const nameWidth = (names: string[], rem: number) => `${((Math.min(28, names.reduce((m, n) => Math.max(m, n.length), 16)) + 4) * 0.6 * rem).toFixed(2)}rem`;
const WEEK_W = 108;
const PROGRESS_W = 56;
const PROGRESS_H = 29;

/** A bar per week, and how much of each task is done by each week's end. Only what's in and near sight is drawn (lib/windowed.ts). `query`: Find in this view (the Timeline's); the tasks that don't match it fade. `marks`: every block of something is shown (block-marks.ts), outlined here. */
export function WeeklyBars({ sched, query = "", marks = null }: { sched: Schedule; query?: string; marks?: Marks | null }) {
  const on = (b: Schedule["buckets"][number]) => !!marks?.ids.has(b.id);
  const miss = (b: Schedule["buckets"][number]) => (!!query && !matchesFind(query, b.name, b.label)) || (!!marks && !on(b));
  const weeks = sched.weeks;
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.capacity, w.hours.reduce((a, b) => a + b, 0))));
  const H = 180;
  const fixed = sched.buckets.map((b, i) => ({ b, i })).filter(({ b }) => b.mode === "fixed");
  const bars = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const seenBars = useSeen(bars, "x");
  const seenCols = useSeen(cols, "x");
  const seenRows = useSeen(rows, "y");
  const within = (seen: { from: number; to: number }, size: number, n: number): [number, number] => [Math.min(n, Math.floor(seen.from / size)), Math.min(n, Math.ceil(seen.to / size))];
  const [barFrom, barTo] = within(seenBars, WEEK_W, weeks.length);
  const [colFrom, colTo] = within(seenCols, PROGRESS_W, weeks.length);
  const [rowFrom, rowTo] = within(seenRows, PROGRESS_H, fixed.length);
  const names = nameWidth(fixed.map(({ b }) => b.name), 0.875);
  // the Timeline's bar takes these along; opened at today's week
  const show = (date: string) => {
    const i = Math.max(0, weeks.findLastIndex((w) => w.start <= date));
    if (bars.current) revealAt(bars.current, "x", i * WEEK_W, WEEK_W, "start");
    if (cols.current) revealAt(cols.current, "x", i * PROGRESS_W, PROGRESS_W, "start", nameOf(cols.current));
  };
  useDatesFollow("timeline", show);
  useOpenedAt(show);
  useMarkGo((go) => show(go.date));
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto overflow-y-hidden pb-1">
        <div ref={bars} className="flex items-end gap-3" style={{ width: weeks.length * WEEK_W - 12, paddingLeft: barFrom * WEEK_W }}>
          {weeks.slice(barFrom, barTo).map((w) => {
            const total = w.hours.reduce((a, b) => a + b, 0);
            return (
              <div key={w.start} className="flex w-24 shrink-0 flex-col items-center gap-1">
                <span className="text-xs tabular-nums">{fmtH(total)}</span>
                <div className="relative w-full" style={{ height: H }}>
                  <div className="absolute inset-x-0 bottom-0 rounded-t-md border border-dashed border-muted-foreground/50" style={{ height: (w.capacity / max) * H }} title={`capacity ${fmtH(w.capacity)}`} />
                  <div className="absolute inset-x-2 bottom-0 flex flex-col-reverse overflow-hidden rounded-t-sm">
                    {w.hours.map((h, i) =>
                      h > 0 ? (
                        <div key={i} style={{ height: (h / max) * H, background: sched.buckets[i].color }} title={`${sched.buckets[i].label}: ${fmtH(h)}`} className={cn("flex items-center justify-center overflow-hidden text-[10px] font-medium text-black/70", on(sched.buckets[i]) && MARKED_INSIDE, miss(sched.buckets[i]) && FADED)}>
                          {(h / max) * H > 14 ? fmtH(h) : ""}
                        </div>
                      ) : null,
                    )}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">wk of {formatShort(w.start)}</span>
                <span className="text-[10px] text-muted-foreground/70 tabular-nums">cap {fmtH(w.capacity)}</span>
                {/* one line in every week, so a bar's place doesn't change with what's drawn beside it */}
                <span className="h-4 text-[10px] text-muted-foreground/70 tabular-nums" title={w.slack >= 0.25 ? "Range-estimate time this week that could still be cut before anything is short" : undefined}>
                  {w.slack >= 0.25 && `slack ${fmtH(w.slack)}`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {fixed.length > 0 && (
        <div className="overflow-x-auto overflow-y-hidden text-sm tabular-nums" role="table" aria-label="Done by end of week" aria-rowcount={fixed.length + 1} aria-colcount={weeks.length + 1}>
          <div role="row" className="flex h-6 items-center text-xs text-muted-foreground" style={{ width: `calc(${names} + ${weeks.length * PROGRESS_W}px)` }}>
            <span role="columnheader" data-name-col className="sticky left-0 z-10 shrink-0 bg-background" style={{ width: names }}>
              Done by end of week
            </span>
            <div ref={cols} className="flex shrink-0" style={{ width: weeks.length * PROGRESS_W, paddingLeft: colFrom * PROGRESS_W }}>
              {weeks.slice(colFrom, colTo).map((w) => (
                <span key={w.start} role="columnheader" className="w-14 shrink-0 px-1 text-right whitespace-nowrap">
                  {formatShort(w.start)}
                </span>
              ))}
            </div>
          </div>
          <div ref={rows} role="rowgroup" style={{ width: `calc(${names} + ${weeks.length * PROGRESS_W}px)`, height: fixed.length * PROGRESS_H, paddingTop: rowFrom * PROGRESS_H }}>
            {fixed.slice(rowFrom, rowTo).map(({ b, i }) => (
              <div key={b.id} role="row" className={cn("flex items-center border-t border-border/50", miss(b) && FADED)} style={{ height: PROGRESS_H }}>
                <span role="rowheader" className="sticky left-0 z-10 shrink-0 truncate bg-background pr-3" style={{ width: names }} title={b.name}>
                  <span className="mr-2 inline-block size-2 rounded-full" style={{ background: b.color }} />
                  {b.name}
                </span>
                <span className="shrink-0" style={{ width: colFrom * PROGRESS_W }} />
                {weeks.slice(colFrom, colTo).map((w) => {
                  const p = w.progress[i];
                  return (
                    <span key={w.start} role="cell" className={cn("w-14 shrink-0 px-1 text-right", w.start > b.to && "text-muted-foreground/40")}>
                      {p === null ? "–" : `${Math.round(p * 100)}%`}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** How wide the sticky name column beside the columns is, in pixels. */
const nameOf = (cols: HTMLElement) => (cols.parentElement?.querySelector("[data-name-col]") as HTMLElement | null)?.offsetWidth ?? 0;

/** Once, when the view is first drawn: at today. */
function useOpenedAt(show: (date: string) => void) {
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (!opened.current) show(todayISO());
    opened.current = true;
  });
}

const CELL = 22;

/** Each task's hours per day, darker for more. Only the days and tasks in and near sight are drawn (lib/windowed.ts). */
export function Heatmap({ sched, onSelect, selected, query = "", marks = null }: { sched: Schedule; onSelect: (d: string) => void; selected: string | null; query?: string; marks?: Marks | null }) {
  const days = sched.days;
  const n = days.length;
  // a loop, not a spread: a long plan has 100,000+ cells, past what a call takes as arguments
  const max = useMemo(() => sched.alloc.reduce((m, row) => row.reduce((x, h) => (h > x ? h : x), m), 0.25), [sched.alloc]);
  const cols = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const x = useSeen(cols, "x");
  const y = useSeen(rows, "y");
  const [colFrom, colTo] = [Math.min(n, Math.floor(x.from / CELL)), Math.min(n, Math.ceil(x.to / CELL))];
  const [rowFrom, rowTo] = [Math.min(sched.buckets.length, Math.floor(y.from / CELL)), Math.min(sched.buckets.length, Math.ceil(y.to / CELL))];
  const names = nameWidth(sched.buckets.map((b) => b.name), 0.75);
  const width = `calc(${names} + ${n * CELL}px)`;
  const show = (date: string, where: "start" | "nearest" = "start") => {
    const i = days.findIndex((d) => d.date === date);
    if (i >= 0 && cols.current) revealAt(cols.current, "x", i * CELL, CELL, where, nameOf(cols.current));
  };
  useDatesFollow("timeline", show);
  useOpenedAt(show);
  useMarkGo((go) => show(go.date, "nearest"));
  const shownDay = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (selected && selected !== shownDay.current) show(selected, "nearest");
    shownDay.current = selected;
  });
  return (
    <div className="overflow-x-auto overflow-y-hidden text-xs" data-testid="heatmap">
      <div className="flex" style={{ width, height: 16 }}>
        <span data-name-col className="sticky left-0 z-10 shrink-0 bg-background" style={{ width: names }} />
        <div ref={cols} className="flex shrink-0" style={{ width: n * CELL, paddingLeft: colFrom * CELL }}>
          {days.slice(colFrom, colTo).map((d, k) => (
            // each Monday; the month's name on its first
            <span key={d.date} className="shrink-0 text-center text-[9px] whitespace-nowrap text-muted-foreground" style={{ width: CELL }}>
              {d.weekday === 0 ? (Number(d.date.slice(8)) <= 7 || colFrom + k === 0 ? formatShort(d.date) : Number(d.date.slice(8))) : ""}
            </span>
          ))}
        </div>
      </div>
      <div ref={rows} style={{ width, height: sched.buckets.length * CELL, paddingTop: rowFrom * CELL }}>
        {sched.buckets.slice(rowFrom, rowTo).map((b, k) => (
          <div key={b.id} className={cn("flex items-center", ((query && !matchesFind(query, b.name, b.label)) || (marks && !marks.ids.has(b.id))) && FADED)} style={{ height: CELL }}>
            <span className="sticky left-0 z-10 shrink-0 truncate bg-background pr-2 leading-[22px]" style={{ width: names }} title={b.name}>
              <span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: b.color }} />
              {b.name}
            </span>
            <span className="shrink-0" style={{ width: colFrom * CELL }} />
            {days.slice(colFrom, colTo).map((d, j) => {
              const h = sched.alloc[rowFrom + k][colFrom + j];
              const inWindow = d.date >= b.from && d.date <= b.to;
              return (
                <span
                  key={d.date}
                  data-heat={d.date}
                  data-marked={(h > 0 && marks?.ids.has(b.id)) || undefined}
                  onClick={() => onSelect(d.date)}
                  title={`${b.name} · ${formatShort(d.date)}: ${fmtH(h)}`}
                  className={cn("mr-0.5 size-5 shrink-0 cursor-pointer rounded-[3px]", !inWindow && "opacity-30", selected === d.date && "ring-1 ring-foreground", h > 0 && marks?.ids.has(b.id) && MARKED_INSIDE)}
                  style={{ background: h > 0 ? withAlpha(b.color, 0.25 + 0.75 * (h / max)) : "var(--muted)" }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DayDetail({
  sched,
  date,
  inputs,
  update,
  log,
  record,
}: {
  sched: Schedule;
  date: string;
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  log: LogEntry[];
  record: RecordLog;
}) {
  const di = sched.days.findIndex((d) => d.date === date);
  if (di < 0) return <p className="text-sm text-muted-foreground">Pick a day on the timeline.</p>;
  const day = sched.days[di];
  const actuals = viewLog(log).actuals;
  const actualOf = (bucketId: string) => actuals.find((a) => a.workId === bucketId && a.date === date)?.hours;
  const events = occurrencesOn(inputs, date, true);
  // the strip spans the day's windows, events and sessions, in whole hours
  const marks = [...day.windows.flat().map((m) => m / 60), ...events.flatMap((e) => [(e.start - e.before) / 60, (e.end + e.after) / 60]), ...day.sessions.flatMap((s) => [s.start, s.start + s.duration])];
  const from = Math.floor(Math.min(...(marks.length ? marks : [9])));
  const to = Math.max(from + 1, Math.ceil(Math.max(...(marks.length ? marks : [17]))));
  const pos = (h: number) => `${((h - from) / (to - from)) * 100}%`;
  const len = (h: number) => `${(h / (to - from)) * 100}%`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">
          {WEEKDAY_SHORT[day.weekday]} {formatShort(day.date)}
        </h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {fmtH(day.allocated)} planned · {fmtH(day.capacity)} available
        </span>
      </div>

      {/* clock strip: free windows (faint), events (category colour), sessions (work colour) */}
      <div className="relative h-9 w-full overflow-hidden rounded-md bg-muted/20" data-testid="day-strip">
        {day.windows.map(([a, b], i) => (
          <div key={`w${i}`} className="absolute inset-y-0 bg-muted/50" style={{ left: pos(a / 60), width: len((b - a) / 60) }} />
        ))}
        {events
          .filter((e) => !e.cancelled)
          .map((e, i) => (
            <div key={`e${i}`} className="absolute inset-y-0" style={{ left: pos((e.start - e.before) / 60), width: len((e.end + e.after - e.start + e.before) / 60) }}>
              <div className="absolute inset-0 opacity-30" style={{ background: categoryColor(e.category) }} />
              <div
                className="absolute inset-y-0 flex items-center overflow-hidden px-1 text-[10px] text-black/80"
                style={{ left: len(e.before / 60), width: len((e.end - e.start) / 60), background: categoryColor(e.category) }}
                title={`${e.title}: ${occurrenceLabel(e)}`}
              >
                {e.title}
              </div>
            </div>
          ))}
        {day.sessions.map((s, i) => (
          <div
            key={i}
            className={cn("absolute inset-y-1 flex items-center justify-center overflow-hidden rounded-sm border-r border-background text-[10px] font-medium text-black/70", s.outside && "opacity-60 outline outline-dashed outline-red-400")}
            style={{ left: pos(s.start), width: len(s.duration), background: sched.buckets[s.bucketIndex].color }}
            title={`${sched.buckets[s.bucketIndex].label}: ${clock(s.start)}–${clock(s.start + s.duration)}`}
          >
            {fmtH(s.duration)}
          </div>
        ))}
        {Array.from({ length: to - from + 1 }, (_, h) => (
          <div key={h} className="pointer-events-none absolute inset-y-0 w-px bg-background/40" style={{ left: pos(from + h) }} />
        ))}
      </div>
      <div className="-mt-2 flex justify-between text-[10px] text-muted-foreground tabular-nums">
        <span>{clock(from)}</span>
        <span>{clock(to)}</span>
      </div>

      <ol className="flex flex-col gap-0.5 text-sm">
        {[...events.map((e) => ({ at: e.start / 60, kind: "event" as const, e })), ...day.sessions.map((s) => ({ at: s.start, kind: "session" as const, s }))]
          .sort((a, b) => a.at - b.at)
          .map((row, i) =>
            row.kind === "session" ? (
              <li key={i} className="flex items-center gap-2 tabular-nums">
                <span className="w-24 shrink-0 text-xs text-muted-foreground">
                  {clock(row.s.start)}–{clock(row.s.start + row.s.duration)}
                </span>
                <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: sched.buckets[row.s.bucketIndex].color }} />
                <span className="truncate">{sched.buckets[row.s.bucketIndex].name}</span>
                {row.s.pinned && <span className="text-[10px] text-muted-foreground">pinned</span>}
                {row.s.outside && <span className="text-[10px] text-red-300" title="More is planned for this day than its free time holds, so this went after everything else.">no room left this day</span>}
                <span className="ml-auto text-muted-foreground">{fmtH(row.s.duration)}</span>
              </li>
            ) : (
              <EventRow key={i} e={row.e} update={update} />
            ),
          )}
        {day.sessions.length === 0 && events.length === 0 && <li className="text-muted-foreground">Nothing planned.</li>}
      </ol>

      <div className="flex flex-col gap-1.5 border-t border-border/60 pt-3">
        <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Log what actually happened</h4>
        {sched.buckets.map((b, bi) => {
          const actual = actualOf(b.id);
          return (
            <div key={b.id} className="flex items-center gap-2 text-sm">
              <span className="inline-block size-2 rounded-full" style={{ background: b.color }} />
              <span className="flex-1 truncate">{b.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">plan {fmtH(sched.alloc[bi][di])}</span>
              <DurationField
                className="w-20"
                value={actual ?? sched.alloc[bi][di]}
                min={0}
                max={24}
                step={0.25}
                aria-label={`${b.name} actual hours`}
                onChange={(v) => record([entry({ kind: "checkin", workId: b.id, date, hours: v, block: "day" })], { coalesce: true })}
              />
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">Logged hours count once you re-plan from a later date (header → Re-plan).</p>
      </div>
    </div>
  );
}

export function Explanation({ sched }: { sched: Schedule }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-muted-foreground">
      {sched.explanation.map((l, i) => (
        <li key={i}>{l}</li>
      ))}
    </ul>
  );
}

function withAlpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a.toFixed(2)})`;
}

const clock = (h: number) => toClock(h * 60);

/** One event occurrence in a day's list, with cancel / restore / replace for that date only (TODO 4b). */
function EventRow({ e, update }: { e: Occurrence & { cancelled?: "change" | "holiday" }; update: (m: Mutator, key?: string) => void }) {
  // one moved here from another day keeps its change under that day (and, replaced, stays here)
  const key = e.span?.on ?? e.movedFrom ?? e.date;
  const setChange = (patch: { cancel?: boolean; title?: string; category?: string } | null) =>
    update((d) => {
      d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === e.eventId && c.date === key));
      if (patch) d.eventChanges.push({ id: Math.random().toString(36).slice(2, 9), eventId: e.eventId, date: key, ...(e.movedFrom && !patch.cancel && { day: e.span?.date ?? e.date }), ...patch });
    });
  const { ask, dialog } = useAsk();
  return (
    <li className="flex items-center gap-2 tabular-nums">
      {dialog}
      <span className={cn("w-24 shrink-0 text-xs text-muted-foreground", e.cancelled && "line-through")}>
        {occurrenceLabel(e)}
      </span>
      <span className="inline-block size-2 shrink-0 rounded-sm" style={{ background: categoryColor(e.category) }} />
      <span className={cn("truncate", e.cancelled && "text-muted-foreground line-through")}>
        {e.title}
        {e.category && <span className="text-muted-foreground"> · {e.category}</span>}
      </span>
      {e.cancelled === "holiday" && <span className="text-[10px] text-muted-foreground">holiday</span>}
      <span className="ml-auto flex gap-2 text-xs">
        {e.cancelled === "change" || e.change ? (
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setChange(null)}>
            Restore
          </button>
        ) : !e.cancelled ? (
          <>
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setChange({ cancel: true })}>
              Cancel
            </button>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              onClick={async () => {
                const v = await ask({
                  title: `Replace ${e.title}, this day only`,
                  hint: "The time stays taken under another name. A category before a colon, e.g. “exam: Final”.",
                  fields: [{ label: "With", value: "", placeholder: "exam: Final" }],
                  check: ([x]) => (x.trim() ? null : "Say what replaces it."),
                  ok: "Replace",
                });
                if (!v) return;
                const t = v[0];
                const m = t.match(/^([^:]{1,30}):\s*(.+)$/);
                setChange(m ? { category: m[1].trim(), title: m[2].trim() } : { title: t.trim() });
              }}
            >
              Replace
            </button>
          </>
        ) : null}
      </span>
    </li>
  );
}
