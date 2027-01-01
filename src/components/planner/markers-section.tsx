"use client";

import { TimeField } from "./pickers";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Marker, PlanInput } from "@/core/schema";
import { ProjectSelect } from "./project-select";
import { fillsDay } from "@/logic/typed-fields";
import { ExamWork } from "./exam-work";
import { DateField } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";
import { daysBeforeText, editMarker, KINDS_OF_MARKER, linkMarker, linkReminder, markersText, projectOfMarker, projectOfReminder, readDays, readMarkers, readReminders, remindBefore, remindersText, reminderTitle, removeMarker, replaceMarkers, replaceReminders, setMarkerTime } from "@/logic/setup-markers";

export function MarkersText({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <>
      <TextSource
        label="Markers as text"
        rows={3}
        source={markersText(inputs.markers, inputs.work)}
        parse={(t) => readMarkers(t, inputs.markers, inputs.work)}
        toText={(v) => markersText(v, inputs.work)}
        onValid={(list) => update((d) => replaceMarkers(d, list), "text-markers")}
        hint={
          <>
            Dates to remember, never planned: <code>2026-12-12 deadline: Prac due</code>, <code>2026-12-15 14:00 exam: Calculus</code>, <code>2026-12-24 holiday: Christmas Eve</code>. A task
            can follow one with <code>deadline: @Prac due</code>.
          </>
        }
      />
      <span className="text-xs font-medium text-muted-foreground">Reminders</span>
      <TextSource
        label="Reminders as text"
        rows={2}
        source={remindersText(inputs.reminders, inputs)}
        parse={(t) => readReminders(t, inputs.reminders, inputs)}
        toText={(v) => remindersText(v, inputs)}
        onValid={(list) => update((d) => replaceReminders(d, list), "text-reminders")}
        hint={
          <>
            Nudges before a marker or a task&apos;s deadline, shown in Today until ticked: <code>Prac due: 2w, 2d, 0d</code>.
          </>
        }
      />
    </>
  );
}

const small = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";

/** One marker as fields: its editor in the Markers view. */
export function MarkerEditor({ m, inputs, update }: { m: Marker; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const set = (fn: (x: Marker) => void, key?: string) => update((d) => editMarker(d, m.id, fn), key);
  const r = inputs.reminders.find((x) => x.on === m.id);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      <div className="flex items-center gap-1.5">
        <Input className="h-7 flex-1 px-2 text-sm" value={m.title} onChange={(e) => set((x) => void (x.title = e.target.value), `mk-t-${m.id}`)} aria-label="Marker title" />
        <Button size="icon-xs" variant="ghost" aria-label={`Delete ${m.title}`} onClick={() => update((d) => removeMarker(d, m.id))}>
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <DateField className="w-36" value={m.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" refs={fillsDay(inputs, (v) => set((x) => void (x.date = v)))} />
        <select aria-label="Kind" value={m.kind} onChange={(e) => set((x) => void (x.kind = e.target.value as Marker["kind"]))} className={small}>
          {KINDS_OF_MARKER.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <ProjectSelect work={inputs.work} value={projectOfMarker(inputs, m)?.id} onChange={(id) => update((d) => linkMarker(d, m.id, id))} />
        <TimeField
          step={900}
          value={m.time ?? ""}
          onChange={(e) => set((x) => setMarkerTime(x, e.target.value), `mk-h-${m.id}`)}
          className={small}
          aria-label="Time (optional)"
        />
        <label className="flex items-center gap-1" title="Days before to remind you, e.g. 7, 1 (0 = that day; 2w = two weeks)">
          remind
          <input key={daysBeforeText(r?.offsets ?? [])} defaultValue={daysBeforeText(r?.offsets ?? [])} placeholder="7, 1" onBlur={(e) => update((d) => remindBefore(d, m.id, readDays(e.target.value)))} className={`${small} w-16`} aria-label="Reminder, days before" />
          days before
        </label>
      </div>
      <ExamWork inputs={inputs} update={update} kind="marker" id={m.id} />
    </div>
  );
}

/** A reminder on a task's deadline: its project and the days before. */
export function TaskReminderEditor({ r, inputs, update }: { r: PlanInput["reminders"][number]; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/60 p-2 text-xs">
      <span className="flex-1 truncate">{reminderTitle(inputs, r)}</span>
      <ProjectSelect work={inputs.work} value={projectOfReminder(inputs, r)?.id} onChange={(id) => update((d) => linkReminder(d, r.id, id))} />
      <input key={daysBeforeText(r.offsets)} defaultValue={daysBeforeText(r.offsets)} onBlur={(e) => update((d) => remindBefore(d, r.on, readDays(e.target.value)))} className={`${small} w-16`} aria-label="Days before" />
      <span className="text-muted-foreground">days before</span>
      <Button size="icon-xs" variant="ghost" aria-label="Delete reminder" onClick={() => update((d) => remindBefore(d, r.on, []))}>
        <Trash2 />
      </Button>
    </div>
  );
}
