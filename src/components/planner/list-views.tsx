"use client";

import { usualTime } from "@/core/events";
import { Button } from "@/components/ui/button";
import { categoryColor } from "@/core/categories";
import { ruleColor } from "@/core/color-rules";
import { cyclesOf, newCycle, removeEvents } from "@/core/cycle";
import { addDays, formatShort, todayISO, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { findEvents } from "@/core/event-query";
import { reminderTarget } from "@/core/markers";
import { markerProject } from "@/core/project-link";
import { addWeekdayReminder, weekdayReminders } from "@/core/reminders";
import { repeatText } from "@/core/repeat";
import { DEFAULT_ROUTINE, removeRoutine, routineList, routineName } from "@/core/routines";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { removeWork } from "@/core/work";
import { AvailabilityPanel, ExceptionRow, exceptionValue, KnownChangesText, type AvailabilityPart } from "./availability-panel";
import { CycleCard } from "./cycle-editor";
import { ChangeRow, ChangesText, EventRow, EventsText, HolidayRow } from "./events-section";
import { uid } from "@/logic/ids";
import { ListerView, type ListRequest, type ListRow, type ListSection } from "./lister-view";
import { MarkerEditor, MarkersText, removeMarker, removeTaskReminder, TaskReminderEditor } from "./markers-section";
import { ReminderRow } from "./reminder-row";
import { DefaultSettings, RangeEditor, routineColor, RoutineSettings } from "./routines-section";
import type { Mutator } from "@/logic/session";
import { newCycleStart } from "@/logic/plan-edits";

/**
 * The Setup lists (lister-view.tsx): Events, Markers & changes, Routine. Each row is one thing with the same
 * editor the old pages used; the plan's text for them is behind "Text".
 */
export interface ListViewProps {
  inputs: PlanInput;
  update: (m: Mutator, key?: string) => void;
  request?: ListRequest;
  onRequestDone?: () => void;
  onUndo?: () => void;
}

/** Every word is in one of the parts. */
const hasWords = (q: string, ...parts: (string | undefined)[]) => {
  const hay = parts.filter(Boolean).join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};
const span = (from: ISODate, to: ISODate) => (from === to ? formatShort(from) : `${formatShort(from)} – ${formatShort(to)}`);
const days = (w: number[] | undefined) => (w ?? []).map((d) => WEEKDAY_SHORT[d]).join(" ");

/** When an event happens, in a few words. */
export const eventWhenText = (e: CalendarEvent) =>
  `${e.date ? formatShort(e.date) : e.cycle ? `day ${e.cycle.day + 1} of ${e.everyDays} (${e.cycle.name})` : e.everyDays ? `every ${e.everyDays} days` : days(e.weekdays)} ${usualTime(e)}`;

/** Repeating ones first, by day of the week and time; then single dates in order. */
const eventOrder = (a: CalendarEvent, b: CalendarEvent) =>
  Number(!!a.date) - Number(!!b.date) || (a.date ?? "").localeCompare(b.date ?? "") || (a.weekdays?.[0] ?? 9) - (b.weekdays?.[0] ?? 9) || a.start.localeCompare(b.start);

export function EventsView({
  inputs,
  update,
  request,
  onRequestDone,
  onUndo,
  onShow,
  onBrowse,
}: ListViewProps & { onShow: (eventId: string, date: ISODate | null) => void; onBrowse: (query: string) => void }) {
  const sections = (q: string): ListSection[] => {
    // a search by date, order, category or project ("exams in january", "#SO") goes by when they happen
    const found = q ? findEvents(q, inputs, todayISO(), { limit: 1000 }) : null;
    const byDate = found && found.query.applies && !found.query.error && found.query.chips.some((c) => !c.text) ? new Set(found.hits.filter((h) => h.kind === "event").map((h) => h.id)) : null;
    const rows: ListRow[] = inputs.events
      .filter((e) => (byDate ? byDate.has(e.id) : hasWords(q, e.title, e.category, e.project, e.kind)))
      .sort(eventOrder)
      .map((e) => ({
        key: e.id,
        title: e.title,
        meta: [e.category, e.project, eventWhenText(e)].filter(Boolean).join(" · "),
        dot: ruleColor(inputs.colorRules, e) ?? categoryColor(e.category),
        editor: () => <EventRow e={e} inputs={inputs} update={update} />,
        remove: () => update((d) => removeEvents(d, [e.id])),
        actions: [
          { label: "Show on the calendar", run: () => onShow(e.id, e.date ?? null) },
          { label: "Find its dates…", run: () => onBrowse(e.title) },
        ],
      }));
    return [
      {
        id: "events",
        title: "Events",
        rows,
        empty: "Classes, meetings, appointments. Add one here, or drag on the Weekly routine.",
        add: {
          label: "New event",
          run: () => {
            const id = uid();
            update((d) => void d.events.push({ id, title: "New event", category: "", weekdays: [0], start: "18:00", end: "19:00" }));
            return id;
          },
        },
      },
    ];
  };
  return (
    <div data-tour="events" data-jump="events">
      <ListerView inputs={inputs} owner="events-list" label="Events" placeholder="title, category, #project, or “exams in january”" sections={sections} text={<EventsText inputs={inputs} update={update} />} request={request} onRequestDone={onRequestDone} onUndo={onUndo} />
    </div>
  );
}

export function MarkersView({ inputs, update, request, onRequestDone, onUndo, onShowDay }: ListViewProps & { onShowDay: (date: ISODate) => void }) {
  const changes = inputs.capacity.exceptions.filter((e) => !e.id.startsWith("paint-"));
  const painted = inputs.capacity.exceptions.filter((e) => e.id.startsWith("paint-"));
  const eventById = new Map(inputs.events.map((e) => [e.id, e]));
  const categories = [...new Set(inputs.events.map((e) => e.category).filter(Boolean))];
  const show = (date: ISODate) => [{ label: "Show on the calendar", run: () => onShowDay(date) }];
  // the date a new one gets: today, once the plan has started
  const newDate = () => (todayISO() > inputs.horizon.start ? todayISO() : inputs.horizon.start);
  const sections = (q: string): ListSection[] => {
    const markers: ListRow[] = [...inputs.markers]
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((m) => hasWords(q, m.title, m.kind, m.date, markerProject(inputs, m)?.name))
      .map((m) => ({
        key: m.id,
        title: m.title,
        meta: [m.kind, markerProject(inputs, m)?.name, `${formatShort(m.date)}${m.time ? ` ${m.time}` : ""}`].filter(Boolean).join(" · "),
        editor: () => <MarkerEditor m={m} inputs={inputs} update={update} />,
        remove: () => removeMarker(update, m.id),
        actions: show(m.date),
      }));
    const reminders: ListRow[] = [
      ...inputs.reminders
        .filter((r) => !inputs.markers.some((m) => m.id === r.on))
        .map((r) => ({
          key: r.id,
          title: reminderTarget(inputs, r.on)?.title ?? "(a removed task)",
          meta: `${r.offsets.join(", ")} days before its deadline`,
          editor: () => <TaskReminderEditor r={r} inputs={inputs} update={update} />,
          remove: () => removeTaskReminder(update, r.on),
        })),
      ...weekdayReminders(inputs.work).map((w) => ({
        key: w.id,
        title: w.name,
        meta: `${w.reminder?.minutes ? `${w.reminder.minutes}m · ` : ""}${repeatText(w.repeat!)}`,
        editor: () => <ReminderRow w={w} update={update} className="rounded-md border border-border/60 p-2" />,
        remove: () =>
          update((d) => {
            const { work, removed } = removeWork(d.work, w.id);
            d.work = work;
            d.locks = d.locks.filter((l) => !removed.has(l.workId));
          }),
      })),
    ].filter((r) => hasWords(q, r.title, r.meta, "reminder"));
    const oneOff: ListRow[] = [...inputs.eventChanges]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((c) => {
        const ev = eventById.get(c.eventId);
        const what = c.cancel ? "cancelled" : c.title !== undefined || c.category !== undefined ? `→ ${c.title ?? ""}` : `${c.start ?? ""}–${c.end ?? ""}`;
        return {
          key: c.id,
          title: `${ev?.title ?? "?"} ${what}`,
          meta: formatShort(c.date),
          editor: () => <ChangeRow c={c} inputs={inputs} update={update} />,
          remove: () => update((d) => void (d.eventChanges = d.eventChanges.filter((x) => x.id !== c.id))),
          actions: show(c.date),
        };
      })
      .filter((r) => hasWords(q, r.title, r.meta, "change"));
    const holidays: ListRow[] = [...inputs.holidays]
      .sort((a, b) => a.from.localeCompare(b.from))
      .filter((h) => hasWords(q, h.label, h.categories.join(" "), h.from, "holiday"))
      .map((h) => ({
        key: h.id,
        title: `${h.label || "Holiday"} (no ${h.categories.join(", ")})`,
        meta: span(h.from, h.to),
        editor: () => <HolidayRow h={h} categories={categories} update={update} />,
        remove: () => update((d) => void (d.holidays = d.holidays.filter((x) => x.id !== h.id))),
        actions: show(h.from),
      }));
    const known: ListRow[] = changes
      .map((ex) => ({
        key: ex.id,
        title: ex.label || "Change",
        meta: `${exceptionValue(ex)} · ${span(ex.from, ex.to)}`,
        editor: () => <ExceptionRow ex={ex} update={update} />,
        remove: () => update((d) => void (d.capacity.exceptions = d.capacity.exceptions.filter((x) => x.id !== ex.id))),
        actions: show(ex.from),
      }))
      .filter((r) => hasWords(q, r.title, r.meta));
    const newId = (fn: (id: string) => Mutator) => () => {
      const id = uid();
      update(fn(id));
      return id;
    };
    return [
      {
        id: "markers",
        title: "Markers",
        rows: markers,
        empty: "Exams, deadlines and holidays to see on the timeline. They take no time.",
        add: { label: "New marker", run: newId((id) => (d) => void d.markers.push({ id, date: newDate(), title: "New marker", kind: "other" })) },
      },
      {
        id: "reminders",
        title: "Reminders",
        rows: reminders,
        empty: "Ticked off in Today, never planned.",
        add: { label: "New reminder", run: newId((id) => (d) => void addWeekdayReminder(d, id, "New reminder", [0, 1, 2, 3, 4, 5, 6], 5)) },
      },
      {
        id: "changes",
        title: "One-off changes",
        rows: oneOff,
        empty: "A class cancelled, moved or replaced on one date.",
        ...(inputs.events.length > 0 && {
          add: { label: "New change", run: newId((id) => (d) => void d.eventChanges.push({ id, eventId: d.events[0].id, date: newDate(), cancel: true })) },
        }),
      },
      {
        id: "holidays",
        title: "Holidays",
        rows: holidays,
        empty: "Whole categories cancelled over dates.",
        add: { label: "New holiday", run: newId((id) => (d) => void d.holidays.push({ id, from: newDate(), to: newDate(), categories: [categories[0] ?? "class"], label: "" })) },
      },
      {
        id: "known",
        title: "Known changes",
        rows: known,
        empty: "Trips, exam days, dinners on known dates: days with other hours.",
        add: { label: "New known change", run: newId((id) => (d) => void d.capacity.exceptions.push({ id, from: newDate(), to: addDays(newDate(), 1), op: "set", value: 0, label: "Trip" })) },
        footer: painted.length > 0 && (
          <div className="flex items-center justify-between px-2 text-xs text-muted-foreground">
            <span>
              {painted.length} painted day{painted.length > 1 ? "s" : ""}
            </span>
            <Button size="xs" variant="ghost" onClick={() => update((d) => void (d.capacity.exceptions = d.capacity.exceptions.filter((e) => !e.id.startsWith("paint-"))))}>
              Clear paint
            </Button>
          </div>
        ),
      },
    ];
  };
  return (
    <div data-tour="markers" data-jump="markers">
      {/* "known-changes" is a palette jump of its own */}
      <div data-jump="known-changes">
        <ListerView
          inputs={inputs}
          owner="markers-list"
          label="Markers and changes"
          placeholder="title, kind, project or date"
          sections={sections}
          request={request}
          onRequestDone={onRequestDone}
          onUndo={onUndo}
          text={
            <>
              <MarkersText inputs={inputs} update={update} />
              <ChangesText inputs={inputs} update={update} />
              <span className="text-xs font-medium text-muted-foreground">Known changes</span>
              <KnownChangesText inputs={inputs} update={update} />
            </>
          }
        />
      </div>
    </div>
  );
}

const ROUTINE_TEXT: AvailabilityPart[] = ["recurring", "typical-week"];

export function RoutinesView({
  inputs,
  update,
  request,
  onRequestDone,
  onUndo,
  onOpenWeek,
  onOpenEvent,
  onShowDay,
}: ListViewProps & { onOpenWeek: (routine: string) => void; onOpenEvent: (eventId: string) => void; onShowDay: (date: ISODate) => void }) {
  const list = routineList(inputs);
  const custom = list.filter((r) => !r.isDefault);
  const sections = (q: string): ListSection[] => {
    const routines: ListRow[] = list
      .filter((r) => hasWords(q, r.name, "routine"))
      .map((r) => {
        const count = (inputs.ranges ?? []).filter((g) => g.routine === r.id).length;
        return {
          key: `routine-${r.id}`,
          title: r.name,
          meta: r.isDefault ? "days no range covers" : `${count} ${count === 1 ? "range" : "ranges"}`,
          dot: r.isDefault ? undefined : routineColor(inputs, r.id),
          editor: () =>
            r.isDefault ? <DefaultSettings key={inputs.defaultRoutineName ?? ""} inputs={inputs} update={update} /> : <RoutineSettings key={r.id} inputs={inputs} id={r.id} update={update} onDeleted={() => {}} />,
          ...(!r.isDefault && { remove: () => update((d) => removeRoutine(d, r.id)) }),
          actions: [{ label: "Open its week", run: () => onOpenWeek(r.id) }],
        };
      });
    const ranges: ListRow[] = [...(inputs.ranges ?? [])]
      .sort((a, b) => a.from.localeCompare(b.from))
      .filter((g) => hasWords(q, routineName(inputs, g.routine), g.label, g.from, "range"))
      .map((g) => ({
        key: `range-${g.id}`,
        title: `${routineName(inputs, g.routine)}${g.label ? ` · ${g.label}` : ""}`,
        meta: span(g.from, g.to),
        dot: g.routine === DEFAULT_ROUTINE ? undefined : routineColor(inputs, g.routine),
        editor: () => <RangeEditor key={g.id} range={g} update={update} />,
        remove: () => update((d) => void ((d.ranges = (d.ranges ?? []).filter((x) => x.id !== g.id)), (d.overlaps = (d.overlaps ?? []).filter((o) => o.a !== g.id && o.b !== g.id)))),
        actions: [{ label: "Show on the calendar", run: () => onShowDay(g.from) }],
      }));
    const cycles: ListRow[] = cyclesOf(inputs.events)
      .filter((c) => hasWords(q, c.name, "cycle"))
      .map((c) => ({
        key: `cycle-${c.ids[0]}`,
        title: c.name,
        meta: `every ${c.length} days from ${formatShort(c.start)}`,
        editor: () => <CycleCard key={c.ids.join()} c={c} update={update} onOpen={onOpenEvent} />,
        remove: () => update((d) => removeEvents(d, c.ids)),
      }));
    return [
      {
        id: "routines",
        title: "Routines",
        rows: routines,
        empty: "",
        add: {
          label: "New routine",
          run: () => {
            const id = uid();
            const taken = new Set(list.map((r) => r.name.toLowerCase()));
            let n = 1;
            while (taken.has(`routine ${n}`)) n++;
            update((d) => void (d.routines ??= []).push({ id, name: `Routine ${n}` }));
            return `routine-${id}`;
          },
        },
      },
      {
        id: "ranges",
        title: "Date ranges",
        rows: ranges,
        empty: "Which dates follow a routine. Select days on the Calendar, or add one here.",
        ...(custom.length > 0 && {
          add: {
            label: "New range",
            run: () => {
              const id = uid();
              const from = todayISO() > inputs.horizon.start ? todayISO() : inputs.horizon.start;
              update((d) => void (d.ranges ??= []).push({ id, routine: custom[0].id, from, to: addDays(from, 2) }));
              return `range-${id}`;
            },
          },
        }),
      },
      {
        id: "cycles",
        title: "Cycles",
        rows: cycles,
        empty: "What repeats every so many days instead of each week.",
        add: {
          label: "New cycle",
          run: () => {
            const id = uid();
            update((d) => void newCycle(d, newCycleStart(inputs), () => id));
            return `cycle-${id}`;
          },
        },
      },
    ];
  };
  return (
    <ListerView inputs={inputs} owner="routines-list" label="Routines" placeholder="routine, range label or cycle" sections={sections} request={request} onRequestDone={onRequestDone} onUndo={onUndo}>
      <div className="border-t border-border/60 pt-4">
        <AvailabilityPanel inputs={inputs} update={update} parts={ROUTINE_TEXT} weekTextOnly />
      </div>
    </ListerView>
  );
}
