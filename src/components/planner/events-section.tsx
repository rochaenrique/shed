"use client";

import { TimeField } from "./pickers";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatShort, WEEKDAY_SHORT } from "@/core/dates";
import type { EventChange, Holiday, PlanInput } from "@/core/schema";
import { Input } from "@/components/ui/input";
import { DateField } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";
import { changeApplies, changeKind, type ChangeKind, changesText, editChange, editHoliday, eventsText, holidaysText, readChanges, readEvents, readHolidays, removeChange, removeHoliday, replaceChanges, replaceEvents, replaceHolidays, setChangeKind, setChangeTime, setHolidayCategory, setHolidayFrom, setHolidayTo } from "@/logic/setup-events";
import { fillsDay } from "@/logic/typed-fields";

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

