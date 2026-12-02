"use client";

import { FileText, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { categoryColor } from "@/core/categories";
import { formatShort, WEEKDAY_SHORT } from "@/core/dates";
import { eventChangesToText, eventsToText, holidaysToText, parseEventChangesText, parseEventsText, parseHolidaysText } from "@/core/events-text";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { Input } from "@/components/ui/input";
import { DateField, SectionTitle, uid } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "./use-planner";
import { DayChips } from "./week-pattern";
import { FoldList } from "./fold-list";

/**
 * Events (TODO 4, 4b, 5): classes, meetings, travel. They take their time off
 * each day; the plan works around them. Edited as text (one per line), with
 * one-off changes and holidays below.
 */
export function EventsSection({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [asText, setAsText] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const { events, horizon } = inputs;

  return (
    <section className="flex flex-col gap-2" data-tour="events">
      <SectionTitle info={"Fixed things at a clock time: classes, meetings, appointments. They take that time out of the day and show in Today and the calendar."}
        action={
          <div className="flex gap-1">
            <Button size="xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} onClick={() => setAsText((v) => !v)} title="View and edit events as text">
              <FileText /> Text
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setAsText(false);
                update((d) => void d.events.push({ id: uid(), title: "New event", category: "", weekdays: [0], start: "18:00", end: "19:00" }));
              }}
            >
              <Plus /> Add
            </Button>
          </div>
        }
      >
        Events
      </SectionTitle>
      {asText ? (
        <TextSource
          label="Events as text"
          rows={5}
          source={eventsToText(events, horizon)}
          parse={(t) => parseEventsText(t, events, uid)}
          toText={(v) => eventsToText(v, horizon)}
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
              <code>Mon, Wed 09:00-10:30 class: Calculus II, 2026-12-01..2026-12-18, before 30m</code> or <code>2026-12-12 19:00-23:00 Dinner</code>. The plan works around them.
            </>
          }
        />
      ) : (
        <>
          {events.length === 0 && <p className="text-xs text-muted-foreground">Classes, meetings, appointments. Add one here, or drag on Schedule → Week.</p>}
          <FoldList
            items={events}
            noun="events"
            summary={(e) => (
              <>
                <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: categoryColor(e.category) }} />
                <span className="min-w-0 flex-1 truncate">
                  {e.title}
                  {e.category && <span className="text-muted-foreground"> · {e.category}</span>}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {e.date ? formatShort(e.date) : (e.weekdays ?? []).map((d) => WEEKDAY_SHORT[d]).join(" ")} {e.start}
                </span>
              </>
            )}
            render={(e) => <EventRow e={e} inputs={inputs} update={update} />}
          />
        </>
      )}
      {events.length > 0 && (
        <button type="button" className="self-start text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => setMoreOpen((v) => !v)}>
          {moreOpen ? "Hide" : "Show"} one-off changes and holidays
          {inputs.eventChanges.length + inputs.holidays.length > 0 ? ` (${inputs.eventChanges.length + inputs.holidays.length})` : ""}
        </button>
      )}
      {moreOpen && events.length > 0 && (
        <>
          <span className="text-xs font-medium text-muted-foreground">One-off changes</span>
          <TextSource
            label="One-off event changes as text"
            rows={3}
            source={eventChangesToText(inputs.eventChanges, events)}
            parse={(t) => parseEventChangesText(t, inputs.eventChanges, events, uid)}
            toText={(v) => eventChangesToText(v, events)}
            onValid={(list) => update((d) => void (d.eventChanges = list), "text-event-changes")}
            hint={
              <>
                <code>2026-12-15 Calculus II: cancel</code> · <code>2026-12-16 Calculus II: 10:00-11:00</code> · <code>2026-12-18 Calculus II: replace with exam: Final</code>. Also from a day&apos;s detail.
              </>
            }
          />
          <span className="text-xs font-medium text-muted-foreground">Holidays</span>
          <TextSource
            label="Holidays as text"
            rows={2}
            source={holidaysToText(inputs.holidays)}
            parse={(t) => parseHolidaysText(t, inputs.holidays, uid)}
            toText={holidaysToText}
            onValid={(list) => update((d) => void (d.holidays = list), "text-holidays")}
            hint={
              <>
                Cancel whole categories over dates: <code>2026-12-22..2027-01-07 no class, commute: Christmas</code>.
              </>
            }
          />
        </>
      )}
    </section>
  );
}

/** One event as plain fields: the fallback to the Week grid and the text. */
function EventRow({ e, inputs, update }: { e: CalendarEvent; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const set = (fn: (x: CalendarEvent) => void, key?: string) =>
    update((d) => {
      const x = d.events.find((y) => y.id === e.id);
      if (x) fn(x);
    }, key);
  const time = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      <div className="flex items-center gap-1.5">
        <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: categoryColor(e.category) }} />
        <Input className="h-7 flex-1 px-2 text-sm" value={e.title} onChange={(ev) => set((x) => void (x.title = ev.target.value), `evr-t-${e.id}`)} aria-label="Title" />
        <Input className="h-7 w-24 px-2 text-xs" value={e.category} placeholder="category" onChange={(ev) => set((x) => void (x.category = ev.target.value), `evr-c-${e.id}`)} aria-label="Category" />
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
                delete x.weekdays;
              } else {
                delete x.date;
                x.weekdays = [0];
              }
            })
          }
          className={time}
        >
          <option value="weekly">Weekly</option>
          <option value="once">Once</option>
        </select>
        {e.date !== undefined ? (
          <DateField className="w-36" value={e.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" />
        ) : (
          <DayChips value={e.weekdays ?? []} onChange={(v) => set((x) => void (x.weekdays = v))} />
        )}
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <input type="time" step={900} value={e.start} onChange={(ev) => ev.target.value && ev.target.value < e.end && set((x) => void (x.start = ev.target.value), `evr-s-${e.id}`)} className={time} aria-label="Starts" />–
        <input type="time" step={900} value={e.end} onChange={(ev) => ev.target.value && ev.target.value > e.start && set((x) => void (x.end = ev.target.value), `evr-e-${e.id}`)} className={time} aria-label="Ends" />
        {e.project && <span className="ml-1">in {e.project}{e.kind ? ` · ${e.kind}` : ""}</span>}
      </div>
    </div>
  );
}
