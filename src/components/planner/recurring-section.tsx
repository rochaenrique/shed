"use client";

import { CalendarRange, ClipboardPaste } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WEEKDAY_SHORT } from "@/core/dates";
import type { PlanInput } from "@/core/schema";
import { DateField, GeneratedNamesField, SectionTitle } from "./fields";
import { addTimetable, readClassRules, readRecurring, readTimetable, recurringText, setRecurring } from "@/logic/recurring";
import { TextSource } from "./text-source";
import type { Mutator } from "@/logic/session";

/**
 * Recurring (TODO C, D): each project's repeating events (classes, meetings,
 * rides, tutoring…) as one text block, with kinds, rules for what each
 * occurrence generates, and a sequence; a weekly timetable editor; and Paste
 * timetable to start from a grid.
 */
export function RecurringSection({ inputs, update, onOpenWeek }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; onOpenWeek?: () => void }) {
  const [pasting, setPasting] = useState(false);
  return (
    <section className="flex flex-col gap-2" data-tour="classes" data-jump="recurring">
      <SectionTitle info={"Things that repeat inside a project (classes, meetings, rides) and the tasks each occurrence creates, like prep the day before or a review after. Timetable sets them up with the mouse; the text box shows the same thing as text."}
        action={
          <div className="flex gap-1">
            {onOpenWeek && (
              <Button size="xs" variant="ghost" onClick={onOpenWeek} title="Edit the times and each project's rules on the weekly grid">
                <CalendarRange /> Weekly routine
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={() => setPasting(true)} title="Paste a timetable grid or lines; each subject becomes a project with its recurring events">
              <ClipboardPaste /> Paste
            </Button>
          </div>
        }
      >
        Recurring
      </SectionTitle>
      <GeneratedNamesField value={inputs.generatedNames} onChange={(v) => update((d) => void (v === "date" ? delete d.generatedNames : (d.generatedNames = v)))} />
      <TextSource
        label="Recurring as text"
        rows={8}
        source={recurringText(inputs)}
        parse={(t) => readRecurring(t, inputs)}
        toText={(v) => recurringText({ events: v.events, series: v.series, horizon: inputs.horizon })}
        onValid={(v) =>
          update((d) => setRecurring(d, v), "text-classes")
        }
        hint={
          <>
            Things that repeat in a project (classes, meetings, rides…), one block per project: its times (<code>Tue 09:00-11:00 lab, at uni</code>, or <code>at: uni</code> once for the project), <code>category: class</code>,{" "}
            <code>kinds by week: theory, lab</code>, <code>from 2026-12-10: theory</code>, rules per kind (<code>theory: prep 30m day before evening; review 1h until next theory</code>,{" "}
            <code>lab: finish 1h after, due next lab</code>, <code>each: …</code>) and <code>sequence: theory Intro, lab L1, …</code>. Each occurrence gets its own tasks, in the project.
          </>
        }
      />
      <PasteTimetableDialog open={pasting} onOpenChange={setPasting} inputs={inputs} update={update} />
    </section>
  );
}

function PasteTimetableDialog({ open, onOpenChange, inputs, update }: { open: boolean; onOpenChange: (o: boolean) => void; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [text, setText] = useState("");
  const [from, setFrom] = useState(inputs.horizon.start);
  const [to, setTo] = useState(inputs.horizon.end);
  const [rules, setRules] = useState("prep 15m day before evening; review 45m until next");
  const { classes, errors, subjects } = readTimetable(text);
  const { rules: gens, error: genError } = readClassRules(rules);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Paste a timetable</DialogTitle>
          <DialogDescription>
            Copy a weekly grid from a web page or a spreadsheet (weekdays across, hours down; &quot;SO (IWM32)&quot;: the name; rooms are skipped, set the course&apos;s place on the project), or type lines like &quot;Martes 9-11 SO (IWM32)&quot;. Each name becomes a project with its recurring events.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          aria-label="Timetable"
          placeholder={"Horas\tLunes\tMartes\t…\n9:00 - 10:00\t\tSO (IWM32)\t…"}
          className="w-full rounded-md border border-border bg-muted/30 p-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          Term
          <DateField className="w-36" value={from} onChange={setFrom} aria-label="Term starts" />
          to
          <DateField className="w-36" value={to} onChange={setTo} aria-label="Term ends" />
        </div>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Each occurrence generates (leave empty for none; refine per kind later)
          <input value={rules} onChange={(e) => setRules(e.target.value)} className="h-8 rounded-md border border-border bg-transparent px-2 text-sm text-foreground" aria-label="Rules for every class" />
        </label>
        {(errors.length > 0 || genError) && <p className="text-xs text-red-300">{[...errors.slice(0, 3), genError].filter(Boolean).join(" ")}</p>}
        {classes.length > 0 && (
          <ul className="max-h-48 overflow-y-auto text-xs tabular-nums" aria-label="Classes found">
            {classes.map((c, i) => (
              <li key={i}>
                {WEEKDAY_SHORT[c.weekday]} {c.start}–{c.end} <span className="font-medium">{c.subject}</span>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            disabled={classes.length === 0 || !!genError}
            onClick={() => {
              update((d) => addTimetable(d, { classes, subjects }, { from, to }, gens));
              onOpenChange(false);
              setText("");
            }}
          >
            Add {classes.length} recurring events in {subjects.length} projects
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
