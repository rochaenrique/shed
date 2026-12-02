"use client";

import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { dateRange, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { pickDayPrompts, pinOccurrence, type PickPrompt } from "@/core/repeat";
import type { PlanInput } from "@/core/schema";
import { InfoTip } from "./fields";
import type { Mutator } from "./use-planner";

const day = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
const small = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

/**
 * "Pick a day" (TODO): repeating things whose day is decided each time (a
 * mentoring session) ask here a few days ahead; picking a day and time pins
 * that occurrence, and the rest of its group plans around it.
 */
export function PickDayCard({ inputs, update, today }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; today: ISODate }) {
  const prompts = pickDayPrompts(inputs, today);
  if (!prompts.length) return null;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-sky-500/40 bg-sky-500/5 p-3" aria-label="Pick a day">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        <CalendarClock className="size-4 text-sky-300" />
        Pick a day
        <InfoTip>These repeat, but their day is decided each time. Pick when it happens; the plan pins it there and fits the rest (like the prep) around it. Turn it on in a task&apos;s details: “Ask me to pick the day”.</InfoTip>
      </h3>
      {prompts.map((p) => (
        <PickRow key={p.workId} p={p} today={today} onPin={(date, start) => update((d) => pinOccurrence(d, p.workId, date, start, p.hours))} />
      ))}
    </section>
  );
}

function PickRow({ p, today, onPin }: { p: PickPrompt; today: ISODate; onPin: (date: ISODate, start: string) => void }) {
  const days = dateRange(p.from > today ? p.from : today, p.to);
  const [date, setDate] = useState(days[0] ?? p.from);
  const [start, setStart] = useState("17:00");
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="min-w-0 flex-1 basis-full sm:basis-auto">
        <span className="font-medium">{p.name}</span>
        {p.group && <span className="text-muted-foreground"> · {p.group}</span>}
        <span className="text-muted-foreground"> · between {day(p.from)} and {day(p.to)}</span>
      </span>
      <select value={date} onChange={(e) => setDate(e.target.value)} className={small} aria-label={`Day for ${p.name}`}>
        {days.map((d) => (
          <option key={d} value={d}>
            {day(d)}
          </option>
        ))}
      </select>
      <input type="time" step={900} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={small} aria-label={`Time for ${p.name}`} />
      <Button size="xs" onClick={() => onPin(date, start)} disabled={!days.length}>
        Pin
      </Button>
    </div>
  );
}
