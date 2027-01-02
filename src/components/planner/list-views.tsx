"use client";

import { Button } from "@/components/ui/button";
import type { ISODate } from "@/core/dates";
import type { PlanInput } from "@/core/schema";
import { AvailabilityPanel, type AvailabilityPart, ExceptionRow, KnownChangesText } from "./availability-panel";
import { CycleCard } from "./cycle-editor";
import { EventPanel, MarkerPanel } from "./event-panel";
import { ChangeRow, ChangesText, EventsText, HolidayRow } from "./events-section";
import { uid } from "@/logic/ids";
import { ListerView, type ListRequest, type ListRow, type ListSection } from "./lister-view";
import { MarkersText, TaskReminderEditor } from "./markers-section";
import { ReminderRow } from "./reminder-row";
import { DefaultSettings, RangeEditor, RoutineSettings } from "./routines-section";
import type { Mutator } from "@/logic/session";
import { removeKnownChange } from "@/logic/capacity-changes";
import { addCycle, removeCycle } from "@/logic/cycles";
import { addRange, addRoutine, deleteRoutine, freeRoutineName, removeRange, routineRows } from "@/logic/routines";
import { removeChange, removeEvent, removeHoliday } from "@/logic/setup-events";
import { addChange, addEvent, addHoliday, addKnown, addMarker, addReminder, categoriesOfEvents, changeRows, clearPaint, cycleRows, eventRows, holidayRows, knownRows, markerRows, paintedCount, rangeRows, reminderRows, routineLines, type SetupRow } from "@/logic/setup-lists";
import { remindBefore, removeMarker } from "@/logic/setup-markers";
import { removeTasks } from "@/logic/task-edits";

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

/** A row of logic/setup-lists.ts as the list takes it, without the thing it is of. */
const line = <T,>({ key, title, meta, dot }: SetupRow<T>) => ({ key, title, meta, dot });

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
    const rows = eventRows(q, inputs).map((r): ListRow => {
      const e = r.item;
      return {
        ...line(r),
        framed: true,
        editor: (close) => <EventPanel e={e} inputs={inputs} update={update} links={[{ label: "Show on the calendar", run: () => onShow(e.id, e.date ?? null) }, { label: "Find its dates…", run: () => onBrowse(e.title) }]} onClose={close} closeLabel="Close" onGone={close} />,
        remove: (d) => removeEvent(d, e.id),
        many: { kind: "event", id: e.id },
        actions: [
          { label: "Show on the calendar", run: () => onShow(e.id, e.date ?? null) },
          { label: "Find its dates…", run: () => onBrowse(e.title) },
        ],
      };
    });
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
            update((d) => addEvent(d, id));
            return id;
          },
        },
      },
    ];
  };
  return (
    <div data-tour="events" data-jump="events">
      <ListerView inputs={inputs} update={update} owner="events-list" label="Events" placeholder="title, category, #project, or “exams in january”" sections={sections} text={<EventsText inputs={inputs} update={update} />} request={request} onRequestDone={onRequestDone} onUndo={onUndo} />
    </div>
  );
}

export function MarkersView({ inputs, update, request, onRequestDone, onUndo, onShowDay }: ListViewProps & { onShowDay: (date: ISODate) => void }) {
  const painted = paintedCount(inputs);
  const categories = categoriesOfEvents(inputs);
  const show = (date: ISODate) => [{ label: "Show on the calendar", run: () => onShowDay(date) }];
  const sections = (q: string): ListSection[] => {
    const markers = markerRows(q, inputs).map((r): ListRow => {
      const m = r.item;
      return {
        ...line(r),
        framed: true,
        editor: (close) => <MarkerPanel m={m} inputs={inputs} update={update} links={show(m.date)} onClose={close} onGone={close} />,
        remove: (d) => removeMarker(d, m.id),
        many: { kind: "marker", id: m.id },
        actions: show(m.date),
      };
    });
    const reminders = reminderRows(q, inputs).map((row): ListRow => {
      if ("before" in row.item) {
        const r = row.item.before;
        return {
          ...line(row),
          editor: () => <TaskReminderEditor r={r} inputs={inputs} update={update} />,
          remove: (d) => remindBefore(d, r.on, []),
          many: { kind: "reminder", id: r.id },
        };
      }
      const w = row.item.weekly;
      return {
        ...line(row),
        editor: () => <ReminderRow w={w} update={update} className="rounded-md border border-border/60 p-2" />,
        remove: (d) => removeTasks(d, [w.id]),
      };
    });
    const oneOff = changeRows(q, inputs).map((r): ListRow => {
      const c = r.item;
      return {
        ...line(r),
        editor: () => <ChangeRow c={c} inputs={inputs} update={update} />,
        remove: (d) => removeChange(d, c.id),
        actions: show(c.date),
      };
    });
    const holidays = holidayRows(q, inputs).map((r): ListRow => {
      const h = r.item;
      return {
        ...line(r),
        editor: () => <HolidayRow h={h} categories={categories} update={update} />,
        remove: (d) => removeHoliday(d, h.id),
        actions: show(h.from),
      };
    });
    const known = knownRows(q, inputs).map((r): ListRow => {
      const ex = r.item;
      return {
        ...line(r),
        editor: () => <ExceptionRow ex={ex} update={update} />,
        remove: (d) => removeKnownChange(d, ex.id),
        actions: show(ex.from),
      };
    });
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
        add: { label: "New marker", run: newId((id) => (d) => addMarker(d, inputs, id)) },
      },
      {
        id: "reminders",
        title: "Reminders",
        rows: reminders,
        empty: "Ticked off in Today, never planned.",
        add: { label: "New reminder", run: newId((id) => (d) => addReminder(d, id)) },
      },
      {
        id: "changes",
        title: "One-off changes",
        rows: oneOff,
        empty: "A class cancelled, moved or replaced on one date.",
        ...(inputs.events.length > 0 && {
          add: { label: "New change", run: newId((id) => (d) => addChange(d, inputs, id)) },
        }),
      },
      {
        id: "holidays",
        title: "Holidays",
        rows: holidays,
        empty: "Whole categories cancelled over dates.",
        add: { label: "New holiday", run: newId((id) => (d) => addHoliday(d, inputs, id)) },
      },
      {
        id: "known",
        title: "Known changes",
        rows: known,
        empty: "Trips, exam days, dinners on known dates: days with other hours.",
        add: { label: "New known change", run: newId((id) => (d) => addKnown(d, inputs, id)) },
        footer: painted > 0 && (
          <div className="flex items-center justify-between px-2 text-xs text-muted-foreground">
            <span>
              {painted} painted day{painted > 1 ? "s" : ""}
            </span>
            <Button size="xs" variant="ghost" onClick={() => update((d) => clearPaint(d))}>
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
          update={update}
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
  const list = routineRows(inputs);
  const custom = list.filter((r) => !r.isDefault);
  const sections = (q: string): ListSection[] => {
    const routines = routineLines(q, list).map((row): ListRow => {
      const r = row.item;
      return {
        ...line(row),
        editor: () =>
          r.isDefault ? <DefaultSettings key={inputs.defaultRoutineName ?? ""} inputs={inputs} update={update} /> : <RoutineSettings key={r.id} inputs={inputs} id={r.id} update={update} onDeleted={() => {}} />,
        ...(!r.isDefault && { remove: (d: PlanInput) => deleteRoutine(d, r.id) }),
        actions: [{ label: "Open its week", run: () => onOpenWeek(r.id) }],
      };
    });
    const ranges = rangeRows(q, inputs).map((r): ListRow => {
      const g = r.item;
      return {
        ...line(r),
        editor: () => <RangeEditor key={g.id} range={g} update={update} />,
        remove: (d) => removeRange(d, g.id),
        many: { kind: "range", id: g.id },
        actions: [{ label: "Show on the calendar", run: () => onShowDay(g.from) }],
      };
    });
    const cycles = cycleRows(q, inputs).map((r): ListRow => {
      const c = r.item;
      return {
        ...line(r),
        editor: () => <CycleCard key={c.ids.join()} c={c} update={update} onOpen={onOpenEvent} />,
        remove: (d) => removeCycle(d, c.ids),
      };
    });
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
            const name = freeRoutineName(inputs);
            update((d) => addRoutine(d, id, name));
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
              update((d) => addRange(d, inputs, id, custom[0].id));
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
            update((d) => addCycle(d, inputs, id));
            return `cycle-${id}`;
          },
        },
      },
    ];
  };
  return (
    <ListerView inputs={inputs} update={update} owner="routines-list" label="Routines" placeholder="routine, range label or cycle" sections={sections} request={request} onRequestDone={onRequestDone} onUndo={onUndo}>
      <div className="border-t border-border/60 pt-4">
        <AvailabilityPanel inputs={inputs} update={update} parts={ROUTINE_TEXT} weekTextOnly />
      </div>
    </ListerView>
  );
}
