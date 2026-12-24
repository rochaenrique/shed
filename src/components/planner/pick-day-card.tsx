"use client";

import { TimeField } from "./pickers";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { dateRange, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { pickDayPrompts, pinOccurrence, type PickPrompt } from "@/core/repeat";
import { pickTime, timePrompts } from "@/core/set-time";
import type { PlanInput } from "@/core/schema";
import { InfoTip } from "./fields";
import type { Mutator } from "@/logic/session";
import { TaskName, taskInfoLookup, type TaskInfo } from "./task-name";

const day = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
const small = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";

/**
 * "Pick a time": things whose time you decide later. Repeating ones (a
 * mentoring session) ask a few days before each occurrence; one-off tasks set
 * to "I'll pick the time later" ask `remind` days before (with the place, when
 * that's still open too). Picking sets the time: the rest is planned around
 * it, commutes included.
 */
export function PickDayCard({ inputs, update, today, done, onOpen }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; today: ISODate; done?: (id: string) => boolean; onOpen?: (workId: string) => void }) {
  const prompts = pickDayPrompts(inputs, today);
  const times = timePrompts(inputs, today, done);
  if (!prompts.length && !times.length) return null;
  const info = taskInfoLookup(inputs);
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-sky-500/40 bg-sky-500/5 p-3" aria-label="Pick a time">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        <CalendarClock className="size-4 text-sky-300" />
        Pick a time
        <InfoTip>
          These happen at a time you decide later. Pick when (and where, if that&apos;s open too); the plan holds it there and fits everything else, commutes included, around it. Until then its time is kept free in its window. Set it in a task&apos;s editor: When → “I&apos;ll pick the time later”, or for something that repeats: “I&apos;ll pick each one&apos;s time”. Click a name to open the task.
        </InfoTip>
      </h3>
      {times.map((p) => (
        <PickRow
          key={p.workId}
          p={{ workId: p.workId, name: p.name, from: p.from, to: p.to, hours: p.hours }}
          places={p.places.length > 1 ? p.places : undefined}
          today={today}
          info={info(p.workId, p.name)}
          onOpen={onOpen}
          onPin={(date, start, place) =>
            update((d) => {
              pickTime(d, p.workId, date, start, place);
              if (date === today) d.replanFrom = today;
            })
          }
        />
      ))}
      {prompts.map((p) => (
        <PickRow key={p.workId} p={p} today={today} info={info(p.workId, p.name)} onOpen={onOpen} onPin={(date, start) => update((d) => pinOccurrence(d, p.workId, date, start, p.hours))} />
      ))}
    </section>
  );
}

function PickRow({ p, today, onPin, places, onOpen, info }: { p: PickPrompt; today: ISODate; onPin: (date: ISODate, start: string, place?: string) => void; places?: string[]; onOpen?: (workId: string) => void; info: TaskInfo }) {
  const days = dateRange(p.from > today ? p.from : today, p.to);
  const [date, setDate] = useState(days[0] ?? p.from);
  const [start, setStart] = useState("17:00");
  const [place, setPlace] = useState(places?.[0]);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="min-w-0 flex-1 basis-full @xl:basis-auto">
        <TaskName info={info} onOpen={onOpen && (() => onOpen(p.workId))} className="text-sm" after={<span className="text-muted-foreground">between {day(p.from)} and {day(p.to)}</span>} />
      </span>
      <select value={date} onChange={(e) => setDate(e.target.value)} className={small} aria-label={`Day for ${p.name}`}>
        {days.map((d) => (
          <option key={d} value={d}>
            {day(d)}
          </option>
        ))}
      </select>
      <TimeField step={300} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={small} aria-label={`Time for ${p.name}`} />
      {places && (
        <select value={place} onChange={(e) => setPlace(e.target.value)} className={small} aria-label={`Place for ${p.name}`}>
          {places.map((x) => (
            <option key={x} value={x}>
              at {x}
            </option>
          ))}
        </select>
      )}
      <Button size="xs" onClick={() => onPin(date, start, place)} disabled={!days.length}>
        Set
      </Button>
    </div>
  );
}
