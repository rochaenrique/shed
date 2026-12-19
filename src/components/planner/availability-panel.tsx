"use client";

import { CalendarDays, FileText, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WEEKDAY_SHORT, addDays, daysBetweenInclusive, formatShort, todayISO } from "@/core/dates";
import { COARSE_AUTO_DAYS, coarseOn, type CoarseMode } from "@/core/coarse";
import { setInstantPlan, useInstantPlan } from "@/lib/instant-plan";
import type { CapacityException, PlanInput, StatRule } from "@/core/schema";
import { applyEndMove, endMoveReview, rollingKeep, suggestedEnds, type EndMove } from "@/core/end-move";
import { fixedEndFor, rollingEnd } from "@/core/horizon";
import { exceptionsToText, parseExceptionsText, parseStatsText, parseWeekText, statsToText, weekToText } from "@/core/text-format";
import { CELLS_PER_DAY, dayRanges, gridFromWeekday, gridToWeekday, type WeekGrid } from "@/core/week-grid";
import { DateField, DurationField, Field, InfoTip, NativeSelect, NumField, SectionTitle, uid } from "./fields";
import { RecurringSection } from "./recurring-section";
import { FoldList } from "./fold-list";
import { EventsSection } from "./events-section";
import { PlacesSection } from "./places-section";
import { MarkersSection } from "./markers-section";
import { TextSource } from "./text-source";
import { WeekGridDialog } from "./week-grid-dialog";
import type { Mutator } from "./use-planner";
import { actionOf, useKeymap } from "./keymap";
import { cn } from "@/lib/utils";

const MAX_H = 12;

/** The old sidebar's sections; each view shows its own (Plan settings, Routine, Dates). */
export type AvailabilityPart = "horizon" | "typical-week" | "recurring" | "events" | "markers" | "known-changes" | "approximate";
const ALL_PARTS: AvailabilityPart[] = ["horizon", "typical-week", "recurring", "events", "markers", "known-changes", "approximate"];

export function AvailabilityPanel({
  inputs,
  update,
  onOpenCalendar,
  onOpenWeek,
  parts = ALL_PARTS,
  weekTextOnly,
  askRolling,
  onAskedRolling,
}: {
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  onOpenCalendar?: () => void;
  onOpenWeek?: () => void;
  /** which sections, in their usual order */
  parts?: AvailabilityPart[];
  /** the typical week as its text only: in Routine, whose grid already sets the hours */
  weekTextOnly?: boolean;
  /** the palette's "Plan end: rolling" (a new number each time): open its review */
  askRolling?: number;
  onAskedRolling?: () => void;
}) {
  const has = (x: AvailabilityPart) => parts.includes(x);
  const { horizon, capacity } = inputs;
  const grid = capacity.weekGrid;
  const [gridOpen, setGridOpen] = useState(false);
  const [weekAsText, setWeekAsText] = useState(false);
  const [changesAsText, setChangesAsText] = useState(false);
  const [statsAsText, setStatsAsText] = useState(false);
  // moving the end later asks first what should stay with the old end (TODO "Before more days" A4)
  const [endMove, setEndMove] = useState<EndMoveState | null>(null);
  const setEnd = (v: string) => {
    if (v === horizon.end) return setEndMove(null);
    const m = endMoveReview(inputs, v);
    // a date picked makes the end fixed (also from a rolling one)
    if (!m) return setEndMove(null), update((d) => void ((d.horizon.end = v), delete d.horizon.rolling));
    setEndMove((prev) => ({ m, drifting: prev?.drifting ?? true, repeats: prev?.repeats ?? false, classes: prev?.classes ?? false }));
  };
  // a rolling end (horizon.ts) goes through the same review, once: at its date two years out
  const rollingState = (): EndMoveState | null => {
    const today = todayISO();
    const m = endMoveReview(inputs, rollingEnd(today, horizon.start));
    return m && { m, rolling: true, ...rollingKeep(m, today) };
  };
  const setRolling = (on: boolean) => {
    if (!on) return setEndMove(null), void (horizon.rolling && update((d) => void ((d.horizon.end = fixedEndFor(d, todayISO())), delete d.horizon.rolling)));
    if (horizon.rolling) return;
    const state = rollingState();
    if (state) return setEndMove(state);
    setEndMove(null);
    update((d) => void (d.horizon.rolling = true));
  };
  // the palette's "Plan end: rolling" opens the review here (planner.tsx)
  const [asked, setAsked] = useState<number>();
  if (has("horizon") && askRolling !== undefined && askRolling !== asked) {
    setAsked(askRolling);
    if (!horizon.rolling) setEndMove(rollingState());
  }
  useEffect(() => {
    if (asked !== undefined) onAskedRolling?.();
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const painted = capacity.exceptions.filter((e) => e.id.startsWith("paint-"));
  const exceptions = capacity.exceptions.filter((e) => !e.id.startsWith("paint-"));

  return (
    <div className="flex flex-col gap-5">
      {onOpenCalendar && (
        <button
          type="button"
          onClick={onOpenCalendar}
          className="flex items-center gap-2 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-left text-xs hover:bg-sky-500/15"
        >
          <CalendarDays className="size-4 shrink-0 text-sky-300" />
          <span>
            <span className="font-medium text-foreground">Open the Schedule calendar</span>
            <span className="block text-muted-foreground">Holidays, trips, cancelled classes, tests and markers, by clicking on the days.</span>
          </span>
        </button>
      )}
      {onOpenWeek && (
        <button
          type="button"
          onClick={onOpenWeek}
          className="-mt-3 flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-left text-xs hover:bg-emerald-500/15"
        >
          <CalendarDays className="size-4 shrink-0 text-emerald-300" />
          <span>
            <span className="font-medium text-foreground">Open the Routine</span>
            <span className="block text-muted-foreground">Free time, classes and events, their rules and the daily checklist, on one weekly grid.</span>
          </span>
        </button>
      )}
      {has("horizon") && (
      <section data-jump="horizon" className="flex flex-col gap-2">
        <SectionTitle info={"The dates the plan covers. All work is spread between these two days; a deadline after the end counts as the end."}>Horizon</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Start">
            <DateField value={horizon.start} onChange={(v) => update((d) => void (d.horizon.start = v))} aria-label="Horizon start" />
          </Field>
          <Field label="End">
            <DateField value={endMove?.m.newEnd ?? horizon.end} onChange={setEnd} aria-label="Horizon end" />
          </Field>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" aria-label="Rolling end" checked={!!(horizon.rolling || endMove?.rolling)} onChange={(e) => setRolling(e.target.checked)} />
          Rolling end (2 years ahead)
          <InfoTip>
            The end is always two years from today, so no deadline is ever after it. Off, or a date picked in End: the plan ends on that date (a semester plan). Also the palette&apos;s &quot;Plan end: rolling / fixed date&quot;.
          </InfoTip>
        </label>
        {(() => {
          // longer plans (TODO "Before more days"): the ends worth taking, and what a long one costs
          const ends = suggestedEnds(inputs);
          const weeks = Math.round(daysBetweenInclusive(horizon.start, endMove?.m.newEnd ?? horizon.end) / 7);
          return (
            (ends.length > 0 || weeks > 8) && (
              <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground" role="group" aria-label="Suggested ends">
                {ends.length > 0 && <span>End on:</span>}
                {ends.map((e) => (
                  <Button key={e.date} size="xs" variant="outline" onClick={() => setEnd(e.date)} title={`Until ${e.why}`}>
                    {formatShort(e.date)} <span className="text-muted-foreground">· {e.why}</span>
                  </Button>
                ))}
                {weeks > 8 &&
                  (coarseOn({ ...inputs, horizon: { ...horizon, end: endMove?.m.newEnd ?? horizon.end } }, todayISO()) ? (
                    <span className="basis-full">{weeks} weeks: days past the next weeks are planned by week (below), so a change still re-plans in a few seconds.</span>
                  ) : (
                    <span className="basis-full">{weeks} weeks: each change re-plans a few seconds (8 weeks ≈ 2 s). Past about 12 weeks it gets slow.</span>
                  ))}
              </div>
            )
          );
        })()}
        {endMove && <EndMoveReview state={endMove} onChange={setEndMove} onApply={() => (update((d) => applyEndMove(d, endMove.m, endMove, endMove.rolling)), setEndMove(null))} />}
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={!!inputs.planAhead} onChange={(e) => update((d) => void (e.target.checked ? (d.planAhead = true) : delete d.planAhead))} />
          Plan past days too (what-if)
          <InfoTip>
            Off (the usual): once today is inside the plan, days before today are what you logged, and every change plans from today on. On: past days are planned like any other, for trying out a period that already started.
          </InfoTip>
        </label>
        <FarDaysField inputs={inputs} update={update} />
        <InstantPlanField />
      </section>
      )}

      {has("typical-week") && weekTextOnly && (
        <section data-jump="typical-week" data-tour="typical-week" className="flex flex-col gap-2">
          <SectionTitle info={"The typical week as text: hours per day, or exact times. The grid above sets the same thing."}>Typical week as text</SectionTitle>
          <TextSource
            label="Typical week as text"
            rows={7}
            source={weekToText(capacity)}
            parse={parseWeekText}
            toText={(v) => weekToText({ ...capacity, weekday: v.weekday, weekGrid: v.weekGrid, workCap: v.workCap })}
            onValid={(v) =>
              update((d) => {
                d.capacity.weekday = v.weekday;
                if (v.weekGrid) d.capacity.weekGrid = v.weekGrid;
                else delete d.capacity.weekGrid;
                if (v.workCap) d.capacity.workCap = v.workCap;
                else delete d.capacity.workCap;
              }, "text-week")
            }
            hint={
              <>
                One line per day: <code>Mon 7h</code>, <code>Tue 6h30</code>, <code>Sun off</code>, or time ranges like <code>Wed 09:00-12:00, 13:00-17:00</code> (half-hour steps).
              </>
            }
          />
        </section>
      )}
      {has("typical-week") && !weekTextOnly && (
      <section data-jump="typical-week" data-tour="typical-week" className="flex flex-col gap-2">
        <SectionTitle info={"How much time you have on each weekday: total hours, or exact times with \"As calendar\". The plan fills these hours; events and known changes take time out of them."}
          action={
            <div className="flex gap-1">
              <Button
                size="xs"
                variant={weekAsText ? "secondary" : "ghost"}
                aria-pressed={weekAsText}
                onClick={() => setWeekAsText((v) => !v)}
                title="View and edit the typical week as text"
              >
                <FileText /> Text
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setGridOpen(true)}>
                <CalendarDays /> {grid ? "Calendar" : "As calendar"}
              </Button>
            </div>
          }
        >
          Typical week
        </SectionTitle>
        {weekAsText ? (
          <TextSource
            label="Typical week as text"
            rows={7}
            source={weekToText(capacity)}
            parse={parseWeekText}
            toText={(v) => weekToText({ ...capacity, weekday: v.weekday, weekGrid: v.weekGrid, workCap: v.workCap })}
            onValid={(v) =>
              update((d) => {
                d.capacity.weekday = v.weekday;
                if (v.weekGrid) d.capacity.weekGrid = v.weekGrid;
                else delete d.capacity.weekGrid;
                if (v.workCap) d.capacity.workCap = v.workCap;
                else delete d.capacity.workCap;
              }, "text-week")
            }
            hint={
              <>
                One line per day: <code>Mon 7h</code>, <code>Tue 6h30</code>, <code>Sun off</code>, or time ranges like <code>Wed 09:00-12:00, 13:00-17:00</code> (half-hour steps).
                Using ranges turns the week into a calendar.
              </>
            }
          />
        ) : grid ? (
          <>
            <p className="text-xs text-muted-foreground">Set from your weekly calendar. Open it to change which hours you are available.</p>
            <button
              type="button"
              onClick={() => setGridOpen(true)}
              className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open weekly calendar"
            >
              <GridPreview grid={grid} />
            </button>
          </>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">Drag the bars to set the hours you can usually work each weekday, or edit the exact times as a calendar.</p>
            <WeekdayBars
              hours={capacity.weekday}
              onChange={(days, v) =>
                update((d) => {
                  for (const i of days) d.capacity.weekday[i] = v(d.capacity.weekday[i]);
                }, `weekday-${days.join("")}`)
              }
            />
          </>
        )}
        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
          <span>{capacity.weekday.reduce((a, b) => a + b, 0)}h per typical week</span>
          {grid && (
            <Button
              size="xs"
              variant="ghost"
              title="Keep the hours per day but forget the exact times"
              onClick={() =>
                update((d) => {
                  delete d.capacity.weekGrid;
                })
              }
            >
              Use simple bars
            </Button>
          )}
        </div>
        <WeekGridDialog
          open={gridOpen}
          onOpenChange={setGridOpen}
          initial={grid ?? gridFromWeekday(capacity.weekday)}
          onApply={(g) =>
            update((d) => {
              d.capacity.weekGrid = g;
              d.capacity.weekday = gridToWeekday(g);
            })
          }
        />
      </section>
      )}

      {has("recurring") && <RecurringSection inputs={inputs} update={update} onOpenWeek={onOpenWeek} />}

      {parts === ALL_PARTS && <PlacesSection inputs={inputs} update={update} />}

      {has("events") && <EventsSection inputs={inputs} update={update} />}

      {has("markers") && <MarkersSection inputs={inputs} update={update} />}

      {has("known-changes") && (
      <section data-jump="known-changes" className="flex flex-col gap-2">
        <SectionTitle info={"Days that differ from the typical week: a trip (no time), a short day, a different schedule. Each change covers a range of dates."}
          action={
            <div className="flex gap-1">
              <Button size="xs" variant={changesAsText ? "secondary" : "ghost"} aria-pressed={changesAsText} onClick={() => setChangesAsText((v) => !v)} title="View and edit known changes as text">
                <FileText /> Text
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  update((d) => void d.capacity.exceptions.push({ id: uid(), from: d.horizon.start, to: addDays(d.horizon.start, 1), op: "set", value: 0, label: "Trip" }))
                }
              >
                <Plus /> Add
              </Button>
            </div>
          }
        >
          Known changes
        </SectionTitle>
        {changesAsText ? (
          <TextSource
            label="Known changes as text"
            rows={6}
            source={exceptionsToText(exceptions)}
            parse={(t) => parseExceptionsText(t, exceptions, uid)}
            toText={exceptionsToText}
            onValid={(list) =>
              update((d) => {
                // painted days are managed on the timeline; keep them, after the typed changes
                d.capacity.exceptions = [...list, ...d.capacity.exceptions.filter((e) => e.id.startsWith("paint-"))];
              }, "text-changes")
            }
            hint={
              <>
                One change per line: dates, then <code>off</code>, <code>= 2h</code>, <code>+1h</code>, <code>-2h30</code> or <code>x0.5</code>, then an optional label. E.g.{" "}
                <code>2026-12-08..2026-12-10 off Trip</code>, <code>2026-12-24 -2h Dinner</code>. Painted days are kept separately.
              </>
            }
          />
        ) : (
          <>
            {exceptions.length === 0 && <p className="text-xs text-muted-foreground">Trips, exam days, dinners on known dates. You can also paint days on the timeline.</p>}
            <FoldList
              items={exceptions}
              noun="changes"
              summary={(ex) => (
                <>
                  <span className="min-w-0 flex-1 truncate">{ex.label || "Change"}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {exceptionValue(ex)} · {ex.from === ex.to ? formatShort(ex.from) : `${formatShort(ex.from)} – ${formatShort(ex.to)}`}
                  </span>
                </>
              )}
              render={(ex) => <ExceptionRow ex={ex} update={update} />}
            />
          </>
        )}
        {painted.length > 0 && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {painted.length} painted day{painted.length > 1 ? "s" : ""}
            </span>
            <Button size="xs" variant="ghost" onClick={() => update((d) => void (d.capacity.exceptions = d.capacity.exceptions.filter((e) => !e.id.startsWith("paint-"))))}>
              Clear paint
            </Button>
          </div>
        )}
      </section>

      )}

      {has("approximate") && (
      <section data-jump="approximate" className="flex flex-col gap-2">
        <SectionTitle info={"Things you know will happen but not exactly when, like \"3 family dinners of 2h\". Their expected cost is spread over the days they could fall on."}
          action={
            <div className="flex gap-1">
              <Button size="xs" variant={statsAsText ? "secondary" : "ghost"} aria-pressed={statsAsText} onClick={() => setStatsAsText((v) => !v)} title="View and edit approximate rules as text">
                <FileText /> Text
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  update((d) => void d.capacity.stats.push({ id: uid(), kind: "occurrences", count: 2, hoursEach: 2, from: d.horizon.start, to: d.horizon.end, label: "Dinners" }))
                }
              >
                <Plus /> Events
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  update(
                    (d) => void d.capacity.stats.push({ id: uid(), kind: "fraction", fullFraction: 0.8, reducedHours: 3, from: d.horizon.start, to: d.horizon.end, label: "" }),
                  )
                }
              >
                <Plus /> % days
              </Button>
            </div>
          }
        >
          Approximate
        </SectionTitle>
        {statsAsText ? (
          <TextSource
            label="Approximate rules as text"
            rows={4}
            source={statsToText(capacity.stats, horizon)}
            parse={(t) => parseStatsText(t, capacity.stats, horizon, uid)}
            toText={(list) => statsToText(list, horizon)}
            onValid={(list) => update((d) => void (d.capacity.stats = list), "text-stats")}
            hint={
              <>
                One rule per line: <code>3 x 2h Family dinners</code> (events costing 2h each) or <code>80% full, rest 3h</code> (the other days have 3h). Put{" "}
                <code>2026-12-14..2026-12-20</code> in front to limit a rule to those dates; otherwise it covers the whole plan.
              </>
            }
          />
        ) : (
          <>
            {capacity.stats.length === 0 && (
              <p className="text-xs text-muted-foreground">For things you know will happen but not when, e.g. “3 family dinners” or “80% of days are full days”.</p>
            )}
            <FoldList
              items={capacity.stats}
              noun="rules"
              summary={(r) => (
                <>
                  <span className="min-w-0 flex-1 truncate">
                    {r.label || (r.kind === "occurrences" ? `${r.count} × ${r.hoursEach}h` : `${Math.round(r.fullFraction * 100)}% full days`)}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {r.kind === "occurrences" ? `${r.count} × ${r.hoursEach}h` : `rest ${r.reducedHours}h`}
                  </span>
                </>
              )}
              render={(r) => <StatRow rule={r} update={update} />}
            />
          </>
        )}
      </section>
      )}
    </div>
  );
}

/** Compact read-only view of the weekly calendar: one column per day, 00:00 at the top. */
function GridPreview({ grid }: { grid: WeekGrid }) {
  const H = 96;
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {grid.map((day, d) => {
        const hours = gridToWeekday([day])[0];
        return (
          <div key={d} className="flex flex-col items-center gap-1">
            <span className="text-xs tabular-nums">{hours}h</span>
            <div className="relative w-full overflow-hidden rounded-md bg-muted" style={{ height: H }}>
              {dayRanges(day).map(([a, b]) => (
                <div
                  key={a}
                  className="absolute inset-x-0 rounded-sm bg-emerald-500/70"
                  style={{ top: (a / CELLS_PER_DAY) * H, height: Math.max(1, ((b - a) / CELLS_PER_DAY) * H) }}
                />
              ))}
              {[6, 12, 18].map((h) => (
                <div key={h} className="absolute inset-x-0 border-t border-background/40" style={{ top: (h / 24) * H }} />
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{WEEKDAY_SHORT[d]}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The weekday bars as one Tab stop, with the grid keys (keymap scope "grid"): left and right
 * a day, Shift+left/right a range of days, up and down half an hour on each day of it,
 * Home and End the first and last day, Esc drops the range.
 */
function WeekdayBars({ hours, onChange }: { hours: number[]; onChange: (days: number[], v: (h: number) => number) => void }) {
  const [kb, setKb] = useState({ d: 0, a: 0 });
  const [focus, setFocus] = useState(false);
  const km = useKeymap();
  const [d0, d1] = [Math.min(kb.a, kb.d), Math.max(kb.a, kb.d)];
  const days = Array.from({ length: d1 - d0 + 1 }, (_, i) => d0 + i);
  const onKey = (e: React.KeyboardEvent) => {
    const a = actionOf(e.nativeEvent, "grid");
    const clamp = (x: number) => Math.max(0, Math.min(6, x));
    if (a === "grid-left" || a === "grid-right") setKb((k) => ({ d: clamp(k.d + (a === "grid-left" ? -1 : 1)), a: clamp(k.d + (a === "grid-left" ? -1 : 1)) }));
    else if (a === "grid-extend-left" || a === "grid-extend-right") setKb((k) => ({ ...k, d: clamp(k.d + (a === "grid-extend-left" ? -1 : 1)) }));
    else if (a === "grid-up" || a === "grid-down" || a === "grid-extend-up" || a === "grid-extend-down") {
      const up = a.endsWith("up");
      onChange(days, (h) => Math.max(0, Math.min(MAX_H, h + (up ? 0.5 : -0.5))));
    } else if (a === "grid-start" || a === "grid-end") setKb({ d: a === "grid-start" ? 0 : 6, a: a === "grid-start" ? 0 : 6 });
    else if (a === "grid-cancel" && d0 !== d1) setKb((k) => ({ ...k, a: k.d }));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      role="group"
      aria-label="Hours per weekday"
      aria-describedby="weekday-bars-help"
      tabIndex={0}
      onKeyDown={onKey}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      className="flex flex-col gap-1 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60"
    >
      <div className="grid grid-cols-7 gap-1.5">
        {hours.map((h, i) => (
          <WeekdayBar key={i} label={WEEKDAY_SHORT[i]} value={h} picked={focus && i >= d0 && i <= d1} onChange={(v) => onChange([i], () => v)} />
        ))}
      </div>
      <p id="weekday-bars-help" className={cn("text-[11px] text-muted-foreground", !focus && "sr-only")}>
        {km.text("grid-left")}/{km.text("grid-right")} a day · {km.text("grid-extend-right")} more days · {km.text("grid-up")}/{km.text("grid-down")} half an hour
      </p>
      <p className="sr-only" aria-live="polite">
        {focus ? days.map((i) => `${WEEKDAY_SHORT[i]} ${hours[i]}h`).join(", ") : ""}
      </p>
    </div>
  );
}

function WeekdayBar({ label, value, picked, onChange }: { label: string; value: number; picked: boolean; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const setFrom = (clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    const frac = 1 - (clientY - r.top) / r.height;
    onChange(Math.max(0, Math.min(MAX_H, Math.round(frac * MAX_H * 2) / 2)));
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-xs tabular-nums">{value}h</span>
      <div
        ref={ref}
        role="slider"
        aria-label={`${label} hours`}
        aria-valuemin={0}
        aria-valuemax={MAX_H}
        aria-valuenow={value}
        tabIndex={-1}
        className={cn("relative h-24 w-full cursor-ns-resize touch-none overflow-hidden rounded-md bg-muted outline-none", picked && "outline-2 outline-sky-400")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setFrom(e.clientY);
        }}
        onPointerMove={(e) => e.buttons === 1 && setFrom(e.clientY)}
      >
        <div className="absolute inset-x-0 bottom-0 bg-primary/70 transition-[height] duration-75" style={{ height: `${(value / MAX_H) * 100}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

/** "off", "= 2h", "+1h", "×0.5" or the windows, for a known change's one-line view. */
function exceptionValue(ex: CapacityException): string {
  if (ex.op === "windows") return (ex.windows ?? []).join(", ") || "no time";
  if (ex.op === "set") return ex.value === 0 ? "off" : `= ${ex.value}h`;
  if (ex.op === "add") return `${ex.value >= 0 ? "+" : ""}${ex.value}h`;
  return `×${ex.value}`;
}

function ExceptionRow({ ex, update }: { ex: CapacityException; update: (m: Mutator, key?: string) => void }) {
  const set = (patch: Partial<CapacityException>, key?: string) =>
    update((d) => {
      const e = d.capacity.exceptions.find((x) => x.id === ex.id);
      if (e) Object.assign(e, patch);
    }, key);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      <div className="flex items-center gap-1.5">
        <Input className="h-7 flex-1 px-2 text-sm" value={ex.label} placeholder="Label" onChange={(e) => set({ label: e.target.value }, `ex-label-${ex.id}`)} aria-label="Label" />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Remove"
          onClick={() => update((d) => void (d.capacity.exceptions = d.capacity.exceptions.filter((x) => x.id !== ex.id)))}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <DateField value={ex.from} onChange={(v) => set({ from: v, to: v > ex.to ? v : ex.to })} aria-label="From" />
        <DateField value={ex.to} onChange={(v) => set({ to: v, from: v < ex.from ? v : ex.from })} aria-label="To" />
      </div>
      {ex.op === "windows" ? (
        <div className="flex flex-col gap-1 text-xs">
          <Input
            className="h-7 px-2 text-sm"
            defaultValue={(ex.windows ?? []).join(", ")}
            aria-label="Clock windows"
            title="Free time that day, e.g. 10:00-11:00, 21:00-23:00"
            onBlur={(e) => {
              const ws = e.target.value
                .split(",")
                .map((x) => x.trim().replace(/\s+/g, ""))
                .filter((x) => /^\d\d:\d\d-\d\d:\d\d$/.test(x) && x.slice(6) > x.slice(0, 5));
              set({ windows: ws });
            }}
          />
          <Input className="h-7 px-2 text-sm" defaultValue={ex.tz ?? ""} placeholder="Time zone (optional), e.g. America/Sao_Paulo" aria-label="Time zone" onBlur={(e) => set({ tz: e.target.value.trim() || undefined })} />
          <span className="text-muted-foreground">Free time that day is exactly these windows{ex.tz ? `, in ${ex.tz}` : ""}.</span>
        </div>
      ) : (
      <div className="flex items-center gap-1.5">
        <NativeSelect
          aria-label="Operation"
          value={ex.op}
          onChange={(op) => set({ op, value: op === "mul" ? 0.5 : op === "add" ? -2 : 0, ...(op === "windows" && { windows: ["09:00-12:00"] }) })}
          options={[
            { value: "set", label: "Set to" },
            { value: "add", label: "Add / remove" },
            { value: "mul", label: "Scale by" },
            { value: "windows", label: "Clock windows" },
          ]}
        />
        <NumField
          className="w-24"
          value={ex.value}
          onChange={(v) => set({ value: v }, `ex-val-${ex.id}`)}
          step={ex.op === "mul" ? 0.1 : 0.5}
          suffix={ex.op === "mul" ? "×" : "h"}
          aria-label="Value"
        />
      </div>
      )}
    </div>
  );
}

function StatRow({ rule, update }: { rule: StatRule; update: (m: Mutator, key?: string) => void }) {
  const set = (patch: Partial<StatRule>, key?: string) =>
    update((d) => {
      const r = d.capacity.stats.find((x) => x.id === rule.id);
      if (r) Object.assign(r, patch);
    }, key);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        {rule.kind === "occurrences" ? (
          <>
            <NumField className="w-16" value={rule.count} step={1} min={0} onChange={(v) => set({ count: v }, `st-${rule.id}`)} aria-label="Count" />
            <span>×</span>
            <Input
              className="h-7 w-28 px-2 text-sm"
              value={rule.label}
              placeholder="event"
              onChange={(e) => set({ label: e.target.value }, `st-l-${rule.id}`)}
              aria-label="Event"
            />
            <span>costing</span>
            <DurationField className="w-20" value={rule.hoursEach} min={0} step={0.5} onChange={(v) => set({ hoursEach: v }, `st-h-${rule.id}`)} aria-label="Hours each" />
          </>
        ) : (
          <>
            <NumField
              className="w-20"
              value={Math.round(rule.fullFraction * 100)}
              step={5}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => set({ fullFraction: v / 100 }, `st-${rule.id}`)}
              aria-label="Percent full days"
            />
            <span>of days are full; the rest</span>
            <DurationField
              className="w-20"
              value={rule.reducedHours}
              min={0}
              step={0.5}
              onChange={(v) => set({ reducedHours: v }, `st-h-${rule.id}`)}
              aria-label="Reduced hours"
            />
          </>
        )}
        <Button
          className="ml-auto"
          size="icon-xs"
          variant="ghost"
          aria-label="Remove"
          onClick={() => update((d) => void (d.capacity.stats = d.capacity.stats.filter((x) => x.id !== rule.id)))}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <DateField value={rule.from} onChange={(v) => set({ from: v, to: v > rule.to ? v : rule.to })} aria-label="From" />
        <DateField value={rule.to} onChange={(v) => set({ to: v, from: v < rule.from ? v : rule.from })} aria-label="To" />
      </div>
    </div>
  );
}

type EndMoveState = { m: EndMove; drifting: boolean; repeats: boolean; classes: boolean; rolling?: boolean };

/** What moving the end later changes, with what to keep to the old end; nothing moves until "Move the end". */
function EndMoveReview({ state, onChange, onApply }: { state: EndMoveState; onChange: (s: EndMoveState | null) => void; onApply: () => void }) {
  const { m } = state;
  const names = (xs: { name: string }[]) => `${xs.slice(0, 4).map((x) => x.name).join(", ")}${xs.length > 4 ? `, and ${xs.length - 4} more` : ""}`;
  const old = formatShort(m.oldEnd);
  const choice = (key: "drifting" | "repeats" | "classes", xs: { name: string }[], text: string) =>
    xs.length > 0 && (
      <label className="flex items-start gap-1.5">
        <input type="checkbox" className="mt-0.5" checked={state[key]} onChange={(e) => onChange({ ...state, [key]: e.target.checked })} />
        <span>
          {text} <span className="text-muted-foreground">({names(xs)})</span>
        </span>
      </label>
    );
  return (
    <div role="group" aria-label="Moving the end" className="flex flex-col gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
      <p className="font-medium">
        {state.rolling ? `Making the end rolling: ${old} now, two years ahead from then on` : `Moving the end from ${old} to ${formatShort(m.newEnd)}`}
      </p>
      {choice("drifting", m.drifting, `Keep ${m.drifting.length === 1 ? "the task" : `${m.drifting.length} tasks`} with no deadline due ${old}, instead of the new end`)}
      {choice("repeats", m.openRepeats, `End ${m.openRepeats.length === 1 ? "the repeating or weekly task" : `${m.openRepeats.length} repeating or weekly tasks`} at ${old}`)}
      {choice("classes", m.openClasses, `End ${m.openClasses.length === 1 ? "the class" : `${m.openClasses.length} classes`} at ${old} (their prep and review too)`)}
      {m.nowCounted.length > 0 && <p className="text-muted-foreground">Now planned too: {names(m.nowCounted.map((x) => ({ name: `${x.name} (${formatShort(x.date)})` })))}.</p>}
      <div className="flex gap-1.5">
        <Button size="xs" onClick={onApply} autoFocus={state.rolling}>
          {state.rolling ? "Make it rolling" : "Move the end"}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => onChange(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * Instant plan (lib/instant-plan.ts, this device's setting): a change shows a quick plan at once, the solver refines
 * it behind. Also the palette's "Instant plan: on / off".
 */
function InstantPlanField() {
  const on = useInstantPlan();
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <input type="checkbox" aria-label="Instant plan" checked={on} onChange={(e) => setInstantPlan(e.target.checked)} />
      Instant plan
      <InfoTip>
        On (the usual): after a change, a quick plan shows at once, and the solver looks for a better one behind it (&quot;refining…&quot; at the bottom). It replaces the plan only if it fits more of your work, or is clearly better; Accept waits for it. Off: each change waits for the solver. A setting of this device.
      </InfoTip>
    </label>
  );
}

/**
 * Far days by week (PlanInput.coarse; coarse.ts): days past the next weeks planned per week and four-week run,
 * repeats there summed, so a long plan re-plans in seconds. Also the palette's "Far days by week: …".
 */
function FarDaysField({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const mode: CoarseMode = inputs.coarse ?? "auto";
  const on = coarseOn(inputs, todayISO());
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <label className="flex items-center gap-1.5">
        Far days by week
        <NativeSelect<CoarseMode>
          aria-label="Far days by week"
          value={mode}
          onChange={(v) => update((d) => void (v === "auto" ? delete d.coarse : (d.coarse = v)))}
          options={[
            { value: "auto", label: `Auto (plans over ${COARSE_AUTO_DAYS / 7} weeks)` },
            { value: "always", label: "Always" },
            { value: "off", label: "Off: every day one by one" },
          ]}
        />
        <InfoTip>
          Days out to your latest deadline (at most eight weeks) are planned day by day as usual. Later days are planned as weeks, then four weeks at a time: each task gets its hours per week, and a repeat there is one summed task per week (&quot;Plants · 4 times, week of Mar 1&quot;) until its days come near. Their blocks are spread over the days for display, so they show lighter and dashed: rough, not decided yet. Off plans every day one by one: exact, but slow past about 12 weeks.
        </InfoTip>
      </label>
      <span data-testid="far-days-state">{on ? "On for this plan: far days are planned by week." : mode === "off" ? "Off: every day is planned one by one." : "Not needed now: the plan ends within six weeks."}</span>
    </div>
  );
}
