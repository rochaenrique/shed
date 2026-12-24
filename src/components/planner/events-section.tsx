"use client";

import { setEndDay, setTimes } from "@/core/events";
import { TimeField } from "./pickers";
import { cn } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { categoryColor } from "@/core/categories";
import { ruleColor } from "@/core/color-rules";
import { formatShort, WEEKDAY_SHORT, addDays, daysBetweenInclusive } from "@/core/dates";
import { eventChangesToText, eventsToText, holidaysToText, parseEventChangesText, parseEventsText, parseHolidaysText } from "@/core/events-text";
import { eventOn } from "@/core/schedule-edits";
import type { CalendarEvent, EventChange, Holiday, PlanInput } from "@/core/schema";
import { Input } from "@/components/ui/input";
import { DateField, FlexField } from "./fields";
import { uid } from "@/logic/ids";
import { ExpandableRange } from "./time-range-field";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";
import { DayChips } from "./week-pattern";
import { PlaceSelect } from "./places-section";
import { GeneratesList } from "./event-generates";
import { eventProject, setProjectLink } from "@/core/project-link";
import { projectFinder } from "@/core/project-tag";
import { ProjectSelect, ProjectTag } from "./project-select";

const small = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";

/** The events as text (one per line): the Events view's "Text". */
export function EventsText({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const { events, horizon } = inputs;
  return (
    <TextSource
      label="Events as text"
      rows={10}
      source={eventsToText(events, horizon, inputs.work)}
      parse={(t) => parseEventsText(t, events, uid, projectFinder(inputs.work))}
      toText={(v) => eventsToText(v, horizon, inputs.work)}
      onValid={(list) =>
        update((d) => {
          d.events = list;
          // changes to events that no longer exist go too
          const ids = new Set(list.map((e) => e.id));
          d.eventChanges = d.eventChanges.filter((c) => ids.has(c.eventId));
        }, "text-events")
      }
      hint={
        <>
          One per line: days or a date, a time range, an optional <code>category:</code>, the title, then options. E.g.{" "}
          <code>Mon, Wed 09:00-10:30 class: Calculus II, 2026-12-01..2026-12-18, before 30m</code> or <code>2026-12-12 19:00-23:00 Dinner</code>. <code>22:00-05:00+1</code> ends the next day (a night flight). The plan works around them. <code>makes Pack 1h day before start</code> makes a task with the event (<code>day after end</code>, <code>within 2 days after</code>, <code>until next</code>…).
        </>
      }
    />
  );
}

/** One-off changes and holidays as text. */
export function ChangesText({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <>
      <span className="text-xs font-medium text-muted-foreground">One-off changes</span>
      <TextSource
        label="One-off event changes as text"
        rows={3}
        source={eventChangesToText(inputs.eventChanges, inputs.events)}
        parse={(t) => parseEventChangesText(t, inputs.eventChanges, inputs.events, uid)}
        toText={(v) => eventChangesToText(v, inputs.events)}
        onValid={(list) => update((d) => void (d.eventChanges = list), "text-event-changes")}
        hint={
          <>
            One class on one date: <code>2026-12-08 cancel Calculus II</code>, <code>2026-12-15 SO 15:00-17:00: SO test</code> (replaced), <code>2026-12-10 Calculus II 10:00-12:00</code> (other hours).
          </>
        }
      />
      <span className="text-xs font-medium text-muted-foreground">Holidays</span>
      <TextSource
        label="Holidays as text"
        rows={3}
        source={holidaysToText(inputs.holidays)}
        parse={(t) => parseHolidaysText(t, inputs.holidays, uid)}
        toText={holidaysToText}
        onValid={(list) => update((d) => void (d.holidays = list), "text-holidays")}
        hint={
          <>
            Cancel whole categories over dates: <code>2026-12-22..2027-01-07 no class, commute: Christmas</code>, or one day: <code>2026-12-08 no class: Inmaculada</code>.
          </>
        }
      />
    </>
  );
}

export function ChangeRow({ c, inputs, update }: { c: EventChange; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const ev = inputs.events.find((e) => e.id === c.eventId);
  const set = (fn: (x: EventChange) => void, key?: string) =>
    update((d) => {
      const x = d.eventChanges.find((y) => y.id === c.id);
      if (x) fn(x);
    }, key);
  const mode = c.cancel ? "cancel" : c.title !== undefined || c.category !== undefined ? "replace" : "time";
  const happens = ev ? eventOn(ev, c.date) : false;
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2 text-xs">
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Event"
          value={c.eventId}
          onChange={(e) => set((x) => void (x.eventId = e.target.value))}
          className={`${small} min-w-0 flex-1`}
        >
          {inputs.events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title} {e.date ? formatShort(e.date) : e.everyDays ? `every ${e.everyDays} days` : (e.weekdays ?? []).map((d) => WEEKDAY_SHORT[d]).join(" ")} {e.start}
            </option>
          ))}
        </select>
        <Button size="icon-xs" variant="ghost" aria-label="Delete change" onClick={() => update((d) => void (d.eventChanges = d.eventChanges.filter((x) => x.id !== c.id)))}>
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <DateField className="w-36" value={c.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" />
        <select
          aria-label="What changes"
          value={mode}
          onChange={(e) =>
            set((x) => {
              delete x.cancel;
              delete x.title;
              delete x.category;
              delete x.start;
              delete x.end;
              if (e.target.value === "cancel") x.cancel = true;
              else if (e.target.value === "replace") {
                x.title = `${ev?.title ?? ""} test`;
                x.category = "exam";
              } else if (ev) x.start = ev.start;
            })
          }
          className={small}
        >
          <option value="cancel">Cancelled</option>
          <option value="time">Other hours</option>
          <option value="replace">Replaced by</option>
        </select>
      </div>
      {mode === "replace" && (
        <div className="flex items-center gap-1.5">
          <Input className="h-7 w-20 px-2 text-xs" value={c.category ?? ""} placeholder="exam" onChange={(e) => set((x) => void (x.category = e.target.value), `ch-c-${c.id}`)} aria-label="Category" />
          <Input className="h-7 flex-1 px-2 text-xs" value={c.title ?? ""} onChange={(e) => set((x) => void (x.title = e.target.value), `ch-t-${c.id}`)} aria-label="Replaced by" />
        </div>
      )}
      {mode !== "cancel" && ev && (
        <div className="flex items-center gap-1 text-muted-foreground">
          <TimeField
            step={900}
            value={c.start ?? ev.start}
            onChange={(e) => e.target.value && set((x) => (e.target.value === ev.start ? delete x.start : (x.start = e.target.value)), `ch-s-${c.id}`)}
            className={small}
            aria-label="Starts"
          />
          –
          <TimeField
            step={900}
            value={c.end ?? ev.end}
            onChange={(e) => e.target.value && set((x) => (e.target.value === ev.end ? delete x.end : (x.end = e.target.value)), `ch-e-${c.id}`)}
            className={small}
            aria-label="Ends"
          />
          <span>usually {ev.start}–{ev.end}</span>
        </div>
      )}
      {!happens && <p className="text-amber-200">{ev?.title ?? "That event"} doesn&apos;t happen on {formatShort(c.date)}, so this does nothing.</p>}
    </div>
  );
}

export function HolidayRow({ h, categories, update }: { h: Holiday; categories: string[]; update: (m: Mutator, key?: string) => void }) {
  const set = (fn: (x: Holiday) => void, key?: string) =>
    update((d) => {
      const x = d.holidays.find((y) => y.id === h.id);
      if (x) fn(x);
    }, key);
  const all = [...new Set([...categories, ...h.categories])];
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2 text-xs">
      <div className="flex items-center gap-1.5">
        <Input className="h-7 flex-1 px-2 text-sm" value={h.label} placeholder="Christmas" onChange={(e) => set((x) => void (x.label = e.target.value), `ho-l-${h.id}`)} aria-label="Holiday name" />
        <Button size="icon-xs" variant="ghost" aria-label={`Delete ${h.label || "holiday"}`} onClick={() => update((d) => void (d.holidays = d.holidays.filter((x) => x.id !== h.id)))}>
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <DateField value={h.from} onChange={(v) => set((x) => void ((x.from = v), v > x.to && (x.to = v)))} aria-label="From" />
        <DateField value={h.to} onChange={(v) => set((x) => void ((x.to = v), v < x.from && (x.from = v)))} aria-label="To" />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted-foreground">No</span>
        {all.map((cat) => (
          <label key={cat} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={h.categories.includes(cat)}
              onChange={(e) =>
                set((x) => {
                  const next = e.target.checked ? [...x.categories, cat] : x.categories.filter((y) => y !== cat);
                  if (next.length) x.categories = next;
                })
              }
            />
            {cat}
          </label>
        ))}
      </div>
    </div>
  );
}

/** One event as plain fields: its editor in the Events view. */
export function EventRow({ e, inputs, update }: { e: CalendarEvent; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const set = (fn: (x: CalendarEvent) => void, key?: string) =>
    update((d) => {
      const x = d.events.find((y) => y.id === e.id);
      if (x) fn(x);
    }, key);
  const time = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      {/* wraps: in a narrow Selection the title keeps a readable width */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: ruleColor(inputs.colorRules, e) ?? categoryColor(e.category) }} />
        <Input className="h-7 min-w-40 flex-1 px-2 text-sm" value={e.title} onChange={(ev) => set((x) => void (x.title = ev.target.value), `evr-t-${e.id}`)} aria-label="Title" />
        <Input className="h-7 w-24 px-2 text-xs" value={e.category} placeholder="category" onChange={(ev) => set((x) => void (x.category = ev.target.value), `evr-c-${e.id}`)} aria-label="Category" />
        <PlaceSelect
          inputs={inputs}
          value={e.place}
          project={e.project}
          update={update}
          onChange={(v) =>
            set((x) => {
              if (v) x.place = v;
              else delete x.place;
            })
          }
        />
        <ProjectSelect work={inputs.work} value={eventProject(inputs, e)?.id} onChange={(id) => update((d) => void setProjectLink(d, { kind: "event", id: e.id }, id))} />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Delete ${e.title}`}
          onClick={() =>
            update((d) => {
              d.events = d.events.filter((x) => x.id !== e.id);
              d.eventChanges = d.eventChanges.filter((c) => c.eventId !== e.id);
            })
          }
        >
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Repeats"
          value={e.date !== undefined ? "once" : "weekly"}
          onChange={(ev) =>
            set((x) => {
              if (ev.target.value === "once") {
                x.date = inputs.horizon.start;
                delete x.everyDays;
                delete x.anchor;
                delete x.cycle;
                delete x.weekdays;
              } else {
                delete x.date;
                x.weekdays = [0];
                // only an event on one date ends on another day
                setEndDay(x, 0);
              }
            })
          }
          className={time}
        >
          <option value="weekly">{e.cycle ? "In a cycle" : e.everyDays ? "Every N days" : "Weekly"}</option>
          <option value="once">Once</option>
        </select>
        {e.date !== undefined ? (
          <DateField className="w-36" value={e.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" />
        ) : e.everyDays ? (
          <span className="text-xs text-muted-foreground">{e.cycle ? `day ${e.cycle.day + 1} of ${e.everyDays}, ${e.cycle.name}` : `every ${e.everyDays} days`}: change it in the Weekly routine</span>
        ) : (
          <DayChips value={e.weekdays ?? []} onChange={(v) => set((x) => void (x.weekdays = v))} />
        )}
      </div>
      <ExpandableRange
        className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
        start={e.start}
        end={e.end}
        onChange={(a, b) => set((x) => setTimes(x, { start: a, end: b }), `evr-r-${e.id}`)}
      >
        <TimeField step={900} value={e.start} onChange={(ev) => ev.target.value && set((x) => setTimes(x, { start: ev.target.value }), `evr-s-${e.id}`)} className={time} aria-label="Starts" />–
        <TimeField step={900} value={e.end} onChange={(ev) => ev.target.value && set((x) => setTimes(x, { end: ev.target.value }), `evr-e-${e.id}`)} className={time} aria-label="Ends" />
        {/* one date: it may end on another (a night flight); an end before its start is the next day */}
        {e.date !== undefined && !e.follows && (
          <span className="flex items-center gap-1" title="The day it ends, by the clock where it ends: 22:00–05:00 ends the next day">
            on
            <DateField className="w-36" value={addDays(e.date, e.endDay ?? 0)} min={e.end <= e.start ? addDays(e.date, 1) : e.date} max={addDays(e.date, 14)} onChange={(v) => set((x) => setEndDay(x, daysBetweenInclusive(x.date!, v) - 1))} aria-label="Ends on" />
          </span>
        )}
        {!e.project && <ProjectTag project={eventProject(inputs, e)} />}
        {e.project && <span className="ml-1">in {e.project}{e.kind ? ` · ${e.kind}` : ""}</span>}
      </ExpandableRange>
      {e.date === undefined && (
        <FlexField
          id={e.title}
          flex={e.flex}
          onChange={(f) =>
            set((x) => {
              if (f) x.flex = f;
              else delete x.flex;
            }, `evr-flex-${e.id}`)
          }
        />
      )}
      {e.date !== undefined && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground" title="Draw it as a small flag in the Dates week, so a short or tight event is readable. It still takes its time.">
          <input type="checkbox" checked={!!e.marker} onChange={(ev) => set((x) => void (ev.target.checked ? (x.marker = true) : delete x.marker), `evr-marker-${e.id}`)} aria-label="Show as a marker" />
          Show as a marker (a small flag)
        </label>
      )}
      {/* a routine that follows others: after every ride; on other days its own time (or none) */}
      {!e.endDay && <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span title="After every event that day whose title contains this (or whose category is it), e.g. bike">After every</span>
        <input
          value={e.follows?.match ?? ""}
          placeholder="e.g. bike"
          onChange={(ev) =>
            set((x) => {
              const v = ev.target.value;
              if (v.trim()) x.follows = { ...x.follows, match: v };
              else delete x.follows;
            }, `evr-fol-${e.id}`)
          }
          className={cn(time, "w-24")}
          aria-label="Follows events matching"
        />
        {e.follows && (
          <label className="flex items-center gap-1" title="On a day without one: nothing, instead of its own time">
            <input type="checkbox" checked={!!e.follows.only} onChange={(ev) => set((x) => void (x.follows = { ...x.follows!, only: ev.target.checked || undefined }))} />
            only then
          </label>
        )}
        <span className="ml-2" title="At its own time, it would rather come right after the day's last event like this (if within how far it may move)">Prefer after</span>
        <input
          value={e.prefersAfter ?? ""}
          placeholder="e.g. class"
          onChange={(ev) =>
            set((x) => {
              const v = ev.target.value;
              if (v.trim()) x.prefersAfter = v;
              else delete x.prefersAfter;
            }, `evr-pa-${e.id}`)
          }
          className={cn(time, "w-24")}
          aria-label="Prefers after events matching"
        />
      </div>}
      <GeneratesList e={e} update={update} />
    </div>
  );
}
