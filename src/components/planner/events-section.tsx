"use client";

import { FileText, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { WEEKDAY_SHORT, formatShort } from "@/core/dates";
import { categoryColor } from "@/core/categories";
import { eventChangesToText, eventsToText, holidaysToText, parseEventChangesText, parseEventsText, parseHolidaysText } from "@/core/events-text";
import type { PlanInput } from "@/core/schema";
import { SectionTitle, uid } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "./use-planner";

/**
 * Events (TODO 4, 4b, 5): classes, meetings, travel. They take their time off
 * each day; the plan works around them. Edited as text (one per line), with
 * one-off changes and holidays below.
 */
export function EventsSection({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [asText, setAsText] = useState(inputs.events.length === 0);
  const [moreOpen, setMoreOpen] = useState(inputs.eventChanges.length + inputs.holidays.length > 0);
  const { events, horizon } = inputs;

  return (
    <section className="flex flex-col gap-2" data-tour="events">
      <SectionTitle info={"Fixed things at a clock time: classes, meetings, appointments. They take that time out of the day and show in Today and the calendar."}
        action={
          <Button size="xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} onClick={() => setAsText((v) => !v)} title="View and edit events as text">
            <FileText /> Text
          </Button>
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
        <ul className="flex flex-col gap-1 text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex items-center gap-2">
              <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: categoryColor(e.category) }} />
              <span className="flex-1 truncate">
                {e.title}
                {e.category && <span className="text-muted-foreground"> · {e.category}</span>}
              </span>
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {e.date ? formatShort(e.date) : (e.weekdays ?? []).map((d) => WEEKDAY_SHORT[d]).join(" ")} {e.start}–{e.end}
              </span>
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
            </li>
          ))}
        </ul>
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
