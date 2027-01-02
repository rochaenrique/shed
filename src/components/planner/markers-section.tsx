"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlanInput } from "@/core/schema";
import { ProjectSelect } from "./project-select";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";
import { daysBeforeText, linkReminder, markersText, projectOfReminder, readDays, readMarkers, readReminders, remindBefore, remindersText, reminderTitle, replaceMarkers, replaceReminders } from "@/logic/setup-markers";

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
