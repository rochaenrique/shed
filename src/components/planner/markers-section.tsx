"use client";

import { TimeField } from "./pickers";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatShort } from "@/core/dates";
import { MARKER_KINDS, markersToText, parseMarkersText, parseRemindersText, reminderTarget, remindersToText } from "@/core/markers";
import { addWeekdayReminder, weekdayReminders } from "@/core/reminders";
import { repeatText } from "@/core/repeat";
import type { Marker, PlanInput } from "@/core/schema";
import { projectFinder } from "@/core/project-tag";
import { markerProject, reminderProject, setProjectLink } from "@/core/project-link";
import { ProjectSelect, ProjectTag } from "./project-select";
import { DateField, SectionTitle, uid } from "./fields";
import { ReminderRow } from "./reminder-row";
import { TextSource } from "./text-source";
import type { Mutator } from "./use-planner";
import { FoldList } from "./fold-list";

/**
 * Markers, nudges and reminders on weekdays (TODO P3): things to see and tick
 * off, never planned as work. Edited as rows (the fallback to Schedule), or as
 * text, one per line.
 */
export function MarkersSection({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [asText, setAsText] = useState(false);
  return (
    <section className="flex flex-col gap-2" data-tour="markers" data-jump="markers">
      <SectionTitle
        info={"Dates to keep in mind (an exam, a holiday, a deadline). They take no time; they show on the timeline and can remind you, and a task's deadline can follow one."}
        action={
          <div className="flex gap-1">
            <Button size="xs" variant={asText ? "secondary" : "ghost"} aria-pressed={asText} onClick={() => setAsText((v) => !v)} title="View and edit markers, reminders and the checklist as text">
              <FileText /> Text
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setAsText(false);
                update((d) => void d.markers.push({ id: uid(), date: d.horizon.start, title: "New marker", kind: "other" }));
              }}
            >
              <Plus /> Add
            </Button>
          </div>
        }
      >
        Markers
      </SectionTitle>
      {asText ? <MarkersText inputs={inputs} update={update} /> : <MarkerLists inputs={inputs} update={update} />}
    </section>
  );
}

function MarkersText({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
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

/** Markers, nudges and reminders on weekdays as plain rows: the fallback to Schedule and the text. */
function MarkerLists({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const setMarker = (id: string, fn: (m: Marker) => void, key?: string) =>
    update((d) => {
      const m = d.markers.find((x) => x.id === id);
      if (!m) return;
      fn(m);
      // tasks that follow the marker move with it
      for (const w of d.work) if (w.deadlineMarker === id) w.deadline = m.date;
    }, key);
  const setReminder = (on: string, offsets: number[]) =>
    update((d) => {
      const r = d.reminders.find((x) => x.on === on);
      if (!offsets.length) d.reminders = d.reminders.filter((x) => x.on !== on);
      else if (r) r.offsets = offsets;
      else d.reminders.push({ id: uid(), on, offsets });
    });
  const taskReminders = inputs.reminders.filter((r) => !inputs.markers.some((m) => m.id === r.on));
  const small = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";
  return (
    <>
      {inputs.markers.length === 0 && <p className="text-xs text-muted-foreground">Exams, deadlines and holidays to see on the timeline. Also from a day in Schedule.</p>}
      <FoldList
        items={[...inputs.markers].sort((a, b) => a.date.localeCompare(b.date))}
        noun="markers"
        summary={(m) => (
          <>
            <span className="min-w-0 flex-1 truncate">
              {m.title} <span className="text-muted-foreground">{m.kind}</span> <ProjectTag project={markerProject(inputs, m)} />
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">{formatShort(m.date)}</span>
          </>
        )}
        render={(m) => {
        const r = inputs.reminders.find((x) => x.on === m.id);
        return (
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
            <div className="flex items-center gap-1.5">
              <Input className="h-7 flex-1 px-2 text-sm" value={m.title} onChange={(e) => setMarker(m.id, (x) => void (x.title = e.target.value), `mk-t-${m.id}`)} aria-label="Marker title" />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete ${m.title}`}
                onClick={() =>
                  update((d) => {
                    for (const w of d.work) if (w.deadlineMarker === m.id) delete w.deadlineMarker;
                    d.markers = d.markers.filter((x) => x.id !== m.id);
                    d.reminders = d.reminders.filter((x) => x.on !== m.id);
                  })
                }
              >
                <Trash2 />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <DateField className="w-36" value={m.date} onChange={(v) => setMarker(m.id, (x) => void (x.date = v))} aria-label="Date" />
              <select aria-label="Kind" value={m.kind} onChange={(e) => setMarker(m.id, (x) => void (x.kind = e.target.value as Marker["kind"]))} className={small}>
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
                  setMarker(
                    m.id,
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
                <input key={daysText(r?.offsets ?? [])} defaultValue={daysText(r?.offsets ?? [])} placeholder="7, 1" onBlur={(e) => setReminder(m.id, readDays(e.target.value))} className={`${small} w-16`} aria-label="Reminder, days before" />
                days before
              </label>
            </div>
          </div>
        );
        }}
      />

      {taskReminders.length > 0 && (
        <>
          <span className="text-xs font-medium text-muted-foreground">Reminders on task deadlines</span>
          {taskReminders.map((r) => (
            <div key={r.id} className="flex items-center gap-1.5 text-xs">
              <span className="flex-1 truncate">{reminderTarget(inputs, r.on)?.title ?? "(a removed task)"}</span>
              <ProjectSelect work={inputs.work} value={reminderProject(inputs, r)?.id} onChange={(id) => update((d) => void setProjectLink(d, { kind: "reminder", id: r.id }, id))} />
              <input key={daysText(r.offsets)} defaultValue={daysText(r.offsets)} onBlur={(e) => setReminder(r.on, readDays(e.target.value))} className={`${small} w-16`} aria-label="Days before" />
              <span className="text-muted-foreground">days before</span>
              <Button size="icon-xs" variant="ghost" aria-label="Delete reminder" onClick={() => setReminder(r.on, [])}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </>
      )}

      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">Reminders on weekdays</span>
        <Button size="xs" variant="ghost" onClick={() => update((d) => void addWeekdayReminder(d, uid(), "New reminder", [0, 1, 2, 3, 4, 5, 6], 5))}>
          <Plus /> Add
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Ticked off in Today, never planned; their minutes come off each day. Any task can be a reminder (task editor → Reminder), with every N days, a start and an end.</p>
      <FoldList
        items={weekdayReminders(inputs.work)}
        noun="reminders"
        summary={(w) => (
          <>
            <span className="min-w-0 flex-1 truncate">{w.name}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {w.reminder?.minutes ? `${w.reminder.minutes}m · ` : ""}
              {repeatText(w.repeat!)}
            </span>
          </>
        )}
        render={(w) => <ReminderRow w={w} update={update} className="rounded-md border border-border/60 p-2" />}
      />
    </>
  );
}

