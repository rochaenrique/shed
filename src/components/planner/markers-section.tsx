"use client";

import { TimeField } from "./pickers";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MARKER_KINDS, markersToText, parseMarkersText, parseRemindersText, reminderTarget, remindersToText } from "@/core/markers";
import type { Marker, PlanInput } from "@/core/schema";
import { projectFinder } from "@/core/project-tag";
import { markerProject, reminderProject, setProjectLink } from "@/core/project-link";
import { ProjectSelect } from "./project-select";
import { DateField } from "./fields";
import { uid } from "@/logic/ids";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";

export function MarkersText({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <>
      <TextSource
        label="Markers as text"
        rows={3}
        source={markersToText(inputs.markers, inputs.work)}
        parse={(t) => parseMarkersText(t, inputs.markers, uid, projectFinder(inputs.work))}
        toText={(v) => markersToText(v, inputs.work)}
        onValid={(list) =>
          update((d) => {
            d.markers = list;
            const ids = new Set(list.map((m) => m.id));
            // a task that followed a removed marker keeps its last date
            for (const w of d.work) if (w.deadlineMarker && !ids.has(w.deadlineMarker)) delete w.deadlineMarker;
            d.reminders = d.reminders.filter((r) => ids.has(r.on) || d.work.some((w) => w.id === r.on));
            for (const w of d.work) if (w.deadlineMarker) w.deadline = list.find((m) => m.id === w.deadlineMarker)!.date;
          }, "text-markers")
        }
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
        source={remindersToText(inputs.reminders, inputs)}
        parse={(t) => parseRemindersText(t, inputs.reminders, inputs, uid, projectFinder(inputs.work))}
        toText={(v) => remindersToText(v, inputs)}
        onValid={(list) => update((d) => void (d.reminders = list), "text-reminders")}
        hint={
          <>
            Nudges before a marker or a task&apos;s deadline, shown in Today until ticked: <code>Prac due: 2w, 2d, 0d</code>.
          </>
        }
      />
    </>
  );
}

const daysText = (offsets: number[]) => offsets.join(", ");
/** "7, 1", "2w 0" → days before, largest first. */
function readDays(t: string): number[] {
  const out = t
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((x) => (/^\d+w$/i.test(x) ? Number(x.slice(0, -1)) * 7 : Number(x.replace(/d$/i, ""))))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
  return [...new Set(out)].sort((a, b) => b - a);
}

const small = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";

/** Set (or with no days, remove) the days before on which a marker or a task's deadline reminds. */
function setReminder(update: (m: Mutator, key?: string) => void, on: string, offsets: number[]) {
  update((d) => {
    const r = d.reminders.find((x) => x.on === on);
    if (!offsets.length) d.reminders = d.reminders.filter((x) => x.on !== on);
    else if (r) r.offsets = offsets;
    else d.reminders.push({ id: uid(), on, offsets });
  });
}

/** Delete a marker: tasks that followed it keep their date, its reminders go. */
export function removeMarker(update: (m: Mutator, key?: string) => void, id: string) {
  update((d) => {
    for (const w of d.work) if (w.deadlineMarker === id) delete w.deadlineMarker;
    d.markers = d.markers.filter((x) => x.id !== id);
    d.reminders = d.reminders.filter((x) => x.on !== id);
  });
}

export const removeTaskReminder = (update: (m: Mutator, key?: string) => void, on: string) => setReminder(update, on, []);

/** One marker as fields: its editor in the Markers view. */
export function MarkerEditor({ m, inputs, update }: { m: Marker; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const set = (fn: (x: Marker) => void, key?: string) =>
    update((d) => {
      const x = d.markers.find((y) => y.id === m.id);
      if (!x) return;
      fn(x);
      // tasks that follow the marker move with it
      for (const w of d.work) if (w.deadlineMarker === m.id) w.deadline = x.date;
    }, key);
  const r = inputs.reminders.find((x) => x.on === m.id);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
      <div className="flex items-center gap-1.5">
        <Input className="h-7 flex-1 px-2 text-sm" value={m.title} onChange={(e) => set((x) => void (x.title = e.target.value), `mk-t-${m.id}`)} aria-label="Marker title" />
        <Button size="icon-xs" variant="ghost" aria-label={`Delete ${m.title}`} onClick={() => removeMarker(update, m.id)}>
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <DateField className="w-36" value={m.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" />
        <select aria-label="Kind" value={m.kind} onChange={(e) => set((x) => void (x.kind = e.target.value as Marker["kind"]))} className={small}>
          {MARKER_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <ProjectSelect work={inputs.work} value={markerProject(inputs, m)?.id} onChange={(id) => update((d) => void setProjectLink(d, { kind: "marker", id: m.id }, id))} />
        <TimeField
          step={900}
          value={m.time ?? ""}
          onChange={(e) =>
            set(
              (x) => {
                if (e.target.value) x.time = e.target.value;
                else delete x.time;
              },
              `mk-h-${m.id}`,
            )
          }
          className={small}
          aria-label="Time (optional)"
        />
        <label className="flex items-center gap-1" title="Days before to remind you, e.g. 7, 1 (0 = that day; 2w = two weeks)">
          remind
          <input key={daysText(r?.offsets ?? [])} defaultValue={daysText(r?.offsets ?? [])} placeholder="7, 1" onBlur={(e) => setReminder(update, m.id, readDays(e.target.value))} className={`${small} w-16`} aria-label="Reminder, days before" />
          days before
        </label>
      </div>
    </div>
  );
}

/** A reminder on a task's deadline: its project and the days before. */
export function TaskReminderEditor({ r, inputs, update }: { r: PlanInput["reminders"][number]; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/60 p-2 text-xs">
      <span className="flex-1 truncate">{reminderTarget(inputs, r.on)?.title ?? "(a removed task)"}</span>
      <ProjectSelect work={inputs.work} value={reminderProject(inputs, r)?.id} onChange={(id) => update((d) => void setProjectLink(d, { kind: "reminder", id: r.id }, id))} />
      <input key={daysText(r.offsets)} defaultValue={daysText(r.offsets)} onBlur={(e) => setReminder(update, r.on, readDays(e.target.value))} className={`${small} w-16`} aria-label="Days before" />
      <span className="text-muted-foreground">days before</span>
      <Button size="icon-xs" variant="ghost" aria-label="Delete reminder" onClick={() => removeTaskReminder(update, r.on)}>
        <Trash2 />
      </Button>
    </div>
  );
}
