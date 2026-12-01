"use client";

import { checklistToText, markersToText, parseChecklistText, parseMarkersText, parseRemindersText, remindersToText } from "@/core/markers";
import type { PlanInput } from "@/core/schema";
import { SectionTitle, uid } from "./fields";
import { TextSource } from "./text-source";
import type { Mutator } from "./use-planner";

/**
 * Markers, reminders and the daily checklist (TODO P3): things to see and tick
 * off, never planned as work. Edited as text, one per line.
 */
export function MarkersSection({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <section className="flex flex-col gap-2" data-tour="markers">
      <SectionTitle info={"Dates to keep in mind (an exam, a holiday, a deadline). They take no time; they show on the timeline and can remind you, and a task's deadline can follow one."}>Markers</SectionTitle>
      <TextSource
        label="Markers as text"
        rows={3}
        source={markersToText(inputs.markers)}
        parse={(t) => parseMarkersText(t, inputs.markers, uid)}
        toText={markersToText}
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
        parse={(t) => parseRemindersText(t, inputs.reminders, inputs, uid)}
        toText={(v) => remindersToText(v, inputs)}
        onValid={(list) => update((d) => void (d.reminders = list), "text-reminders")}
        hint={
          <>
            Nudges before a marker or a task&apos;s deadline, shown in Today until ticked: <code>Prac due: 2w, 2d, 0d</code>.
          </>
        }
      />
      <span className="text-xs font-medium text-muted-foreground">Daily checklist</span>
      <TextSource
        label="Daily checklist as text"
        rows={2}
        source={checklistToText(inputs.checklist)}
        parse={(t) => parseChecklistText(t, inputs.checklist, uid)}
        toText={checklistToText}
        onValid={(list) => update((d) => void (d.checklist = list), "text-checklist")}
        hint={
          <>
            Tiny habits to tick off; their minutes come off each day: <code>Contar calorías 5m daily</code>, <code>Aligner 2m Mon-Fri</code>.
          </>
        }
      />
    </section>
  );
}
