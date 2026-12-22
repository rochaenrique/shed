"use client";

import { useRef, type ReactNode } from "react";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { Zone } from "./prof-zone";
import { Heatmap, WeeklyBars } from "./results";
import { Timeline, type Brush, type TimelineFind } from "./timeline";
import type { Mutator } from "./use-planner";
import { useViewFind } from "./view-find";
import { useMarks } from "./block-marks";

/** The Timeline view: the days, the weeks and the heatmap, with one search over the three (Find in this view). */
export function TimelineView({
  inputs,
  sched,
  update,
  brush,
  setBrush,
  selected,
  onSelect,
  solving,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  update: (m: Mutator, key?: string) => void;
  brush: Brush;
  setBrush: (b: Brush) => void;
  selected: string | null;
  onSelect: (d: string) => void;
  /** said while there's no plan yet */
  solving: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  // Enter goes to the first day from today on that has what's searched, else the first day that has it, drawn or not
  const days = useRef<TimelineFind>(null);
  const find = useViewFind("timeline", root, (q) => days.current?.goTo(q));
  // every block of what's marked (block-marks.ts): its part of each day, week and row is outlined, the rest fades
  const marks = useMarks(inputs, sched);
  return (
    <div ref={root} className="flex flex-col gap-4 p-3">
      {find.bar}
      <section data-tour="timeline">
        <Zone id="Timeline"><Timeline inputs={inputs} sched={sched} update={update} brush={brush} setBrush={setBrush} selected={selected} onSelect={onSelect} query={find.query} find={days} marks={marks} /></Zone>
      </section>
      {sched ? (
        <section data-tour="results" className="flex flex-col gap-4">
          <Zone id="WeeklyBars"><WeeklyBars sched={sched} query={find.query} marks={marks} /></Zone>
          <Zone id="Heatmap"><Heatmap sched={sched} selected={selected} onSelect={onSelect} query={find.query} marks={marks} /></Zone>
        </section>
      ) : (
        solving
      )}
    </div>
  );
}
