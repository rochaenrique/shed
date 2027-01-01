"use client";

import { TimeField } from "./pickers";
import { cn } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, WEEKDAY_SHORT } from "@/core/dates";
import type { CalendarEvent, EventChange, Holiday, PlanInput } from "@/core/schema";
import { Input } from "@/components/ui/input";
import { ExamWork } from "./exam-work";
import { DateField, DurationField, FlexField, NativeSelect } from "./fields";
import { ExpandableRange } from "./time-range-field";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";
import { DayChips } from "./week-pattern";
import { PlaceSelect } from "./places-section";
import { GeneratesList } from "./event-generates";
import { changeApplies, changeKind, type ChangeKind, changesText, editChange, editEvent, editHoliday, eventsText, holidaysText, linkEvent, projectOfEvent, readChanges, readEvents, readHolidays, removeChange, removeEvent, removeHoliday, replaceChanges, replaceEvents, replaceHolidays, setChangeKind, setChangeTime, setEventEndDate, setEventFlag, setEventFlex, setEventFollows, setEventOnce, setEventPlace, setEventTimes, setFollowsOnly, setHolidayCategory, setHolidayFrom, setHolidayTo, setPrefersAfter } from "@/logic/setup-events";
import { eventLength, eventTakesOf, setEventTakes } from "@/logic/event-takes";
import { hasListDays } from "@/logic/list-day";
import { eventDot } from "@/logic/setup-lists";
import { fillsDay } from "@/logic/typed-fields";
import { ProjectSelect, ProjectTag } from "./project-select";

const small = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";

/** The events as text (one per line): the Events view's "Text". */
export function EventsText({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const { events, horizon } = inputs;
  return (
    <TextSource
      label="Events as text"
      rows={10}
      source={eventsText(events, horizon, inputs.work)}
      parse={(t) => readEvents(t, events, inputs.work)}
      toText={(v) => eventsText(v, horizon, inputs.work)}
      onValid={(list) => update((d) => replaceEvents(d, list), "text-events")}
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
        source={changesText(inputs.eventChanges, inputs.events)}
        parse={(t) => readChanges(t, inputs.eventChanges, inputs.events)}
        toText={(v) => changesText(v, inputs.events)}
        onValid={(list) => update((d) => replaceChanges(d, list), "text-event-changes")}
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
        source={holidaysText(inputs.holidays)}
        parse={(t) => readHolidays(t, inputs.holidays)}
        toText={holidaysText}
        onValid={(list) => update((d) => replaceHolidays(d, list), "text-holidays")}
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
  const set = (fn: (x: EventChange) => void, key?: string) => update((d) => editChange(d, c.id, fn), key);
  const mode = changeKind(c);
  const happens = changeApplies(ev, c.date);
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
        <Button size="icon-xs" variant="ghost" aria-label="Delete change" onClick={() => update((d) => removeChange(d, c.id))}>
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <DateField className="w-36" value={c.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" refs={fillsDay(inputs, (v) => set((x) => void (x.date = v)))} />
        <select
          aria-label="What changes"
          value={mode}
          onChange={(e) => set((x) => setChangeKind(x, e.target.value as ChangeKind, ev))}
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
            onChange={(e) => e.target.value && set((x) => setChangeTime(x, "start", e.target.value, ev), `ch-s-${c.id}`)}
            className={small}
            aria-label="Starts"
          />
          –
          <TimeField
            step={900}
            value={c.end ?? ev.end}
            onChange={(e) => e.target.value && set((x) => setChangeTime(x, "end", e.target.value, ev), `ch-e-${c.id}`)}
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
  const set = (fn: (x: Holiday) => void, key?: string) => update((d) => editHoliday(d, h.id, fn), key);
  const all = [...new Set([...categories, ...h.categories])];
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2 text-xs">
      <div className="flex items-center gap-1.5">
        <Input className="h-7 flex-1 px-2 text-sm" value={h.label} placeholder="Christmas" onChange={(e) => set((x) => void (x.label = e.target.value), `ho-l-${h.id}`)} aria-label="Holiday name" />
        <Button size="icon-xs" variant="ghost" aria-label={`Delete ${h.label || "holiday"}`} onClick={() => update((d) => removeHoliday(d, h.id))}>
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <DateField value={h.from} onChange={(v) => set((x) => setHolidayFrom(x, v))} aria-label="From" />
        <DateField value={h.to} onChange={(v) => set((x) => setHolidayTo(x, v))} aria-label="To" />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted-foreground">No</span>
        {all.map((cat) => (
          <label key={cat} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={h.categories.includes(cat)}
              onChange={(e) => set((x) => setHolidayCategory(x, cat, e.target.checked))}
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
  const set = (fn: (x: CalendarEvent) => void, key?: string) => update((d) => editEvent(d, e.id, fn), key);
  const time = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";
  const length = eventLength(e);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      {/* wraps: in a narrow Selection the title keeps a readable width */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: eventDot(inputs.colorRules, e) }} />
        <Input className="h-7 min-w-40 flex-1 px-2 text-sm" value={e.title} onChange={(ev) => set((x) => void (x.title = ev.target.value), `evr-t-${e.id}`)} aria-label="Title" />
        <Input className="h-7 w-24 px-2 text-xs" value={e.category} placeholder="category" onChange={(ev) => set((x) => void (x.category = ev.target.value), `evr-c-${e.id}`)} aria-label="Category" />
        <PlaceSelect
          inputs={inputs}
          value={e.place}
          project={e.project}
          update={update}
          onChange={(v) => set((x) => setEventPlace(x, v))}
        />
        <ProjectSelect work={inputs.work} value={projectOfEvent(inputs, e)?.id} onChange={(id) => update((d) => linkEvent(d, e.id, id))} />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Delete ${e.title}`}
          onClick={() => update((d) => removeEvent(d, e.id))}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Repeats"
          value={e.date !== undefined ? "once" : "weekly"}
          onChange={(ev) => set((x) => setEventOnce(x, ev.target.value === "once", inputs.horizon.start))}
          className={time}
        >
          <option value="weekly">{e.cycle ? "In a cycle" : e.everyDays ? "Every N days" : "Weekly"}</option>
          <option value="once">Once</option>
        </select>
        {e.date !== undefined ? (
          <DateField className="w-36" value={e.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" refs={fillsDay(inputs, (v) => set((x) => void (x.date = v)))} />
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
        onChange={(a, b) => set((x) => setEventTimes(x, { start: a, end: b }), `evr-r-${e.id}`)}
      >
        <TimeField step={900} value={e.start} onChange={(ev) => ev.target.value && set((x) => setEventTimes(x, { start: ev.target.value }), `evr-s-${e.id}`)} className={time} aria-label="Starts" />–
        <TimeField step={900} value={e.end} onChange={(ev) => ev.target.value && set((x) => setEventTimes(x, { end: ev.target.value }), `evr-e-${e.id}`)} className={time} aria-label="Ends" />
        {/* one date: it may end on another (a night flight); an end before its start is the next day */}
        {e.date !== undefined && !e.follows && (
          <span className="flex items-center gap-1" title="The day it ends, by the clock where it ends: 22:00–05:00 ends the next day">
            on
            <DateField className="w-36" value={addDays(e.date, e.endDay ?? 0)} min={e.end <= e.start ? addDays(e.date, 1) : e.date} max={addDays(e.date, 14)} onChange={(v) => set((x) => setEventEndDate(x, v))} aria-label="Ends on" />
          </span>
        )}
        {!e.project && <ProjectTag project={projectOfEvent(inputs, e)} />}
        {e.project && <span className="ml-1">in {e.project}{e.kind ? ` · ${e.kind}` : ""}</span>}
      </ExpandableRange>
      {e.date === undefined && (
        <FlexField
          id={e.title}
          flex={e.flex}
          onChange={(f) => set((x) => setEventFlex(x, f), `evr-flex-${e.id}`)}
        />
      )}
      {e.date !== undefined && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground" title="Draw it as a small flag in the Dates week, so a short or tight event is readable. It still takes its time.">
          <input type="checkbox" checked={!!e.marker} onChange={(ev) => set((x) => setEventFlag(x, ev.target.checked), `evr-marker-${e.id}`)} aria-label="Show as a marker" />
          Show as a marker (a small flag)
        </label>
      )}
      {(eventTakesOf(e) !== "usual" || hasListDays(inputs)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <label className="flex items-center gap-1.5" title="A Timeline day is planned around it. A List day has no clock times, so it loses hours instead: this says how many">
            On List days it takes
            <NativeSelect
              className="h-7 text-xs"
              value={e.takes !== undefined ? "set" : e.takesNothing ? "none" : "usual"}
              onChange={(v) => set((x) => setEventTakes(x, v === "set" ? "all" : (v as "usual" | "none")), `evr-takes-${e.id}`)}
              aria-label="On List days it takes"
              options={[
                { value: "usual", label: "its part in your work time" },
                { value: "set", label: "a set time" },
                { value: "none", label: "nothing" },
              ]}
            />
          </label>
          {e.takes !== undefined && <DurationField value={e.takes === "all" ? length : e.takes} onChange={(m) => set((x) => setEventTakes(x, Math.round(m) === length ? "all" : Math.max(1, Math.round(m))), `evr-takes-${e.id}`)} unit="m" min={1} className="w-20" aria-label="How much it takes" />}
        </div>
      )}
      {/* a routine that follows others: after every ride; on other days its own time (or none) */}
      {!e.endDay && <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span title="After every event that day whose title contains this (or whose category is it), e.g. bike">After every</span>
        <input
          value={e.follows?.match ?? ""}
          placeholder="e.g. bike"
          onChange={(ev) => set((x) => setEventFollows(x, ev.target.value), `evr-fol-${e.id}`)}
          className={cn(time, "w-24")}
          aria-label="Follows events matching"
        />
        {e.follows && (
          <label className="flex items-center gap-1" title="On a day without one: nothing, instead of its own time">
            <input type="checkbox" checked={!!e.follows.only} onChange={(ev) => set((x) => setFollowsOnly(x, ev.target.checked))} />
            only then
          </label>
        )}
        <span className="ml-2" title="At its own time, it would rather come right after the day's last event like this (if within how far it may move)">Prefer after</span>
        <input
          value={e.prefersAfter ?? ""}
          placeholder="e.g. class"
          onChange={(ev) => set((x) => setPrefersAfter(x, ev.target.value), `evr-pa-${e.id}`)}
          className={cn(time, "w-24")}
          aria-label="Prefers after events matching"
        />
      </div>}
      <GeneratesList e={e} update={update} />
      <ExamWork inputs={inputs} update={update} kind="event" id={e.id} />
    </div>
  );
}
