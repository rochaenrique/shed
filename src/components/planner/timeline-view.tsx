"use client";

import { useMemo, useRef, type ReactNode } from "react";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { Zone } from "./prof-zone";
import { Heatmap, WeeklyBars } from "./results";
import { timelineHits } from "@/logic/timeline";
import { Timeline, type Brush, type TimelineFind } from "./timeline";
import type { Mutator } from "@/logic/session";
import { useFindBox, useFindMoves } from "./view-find";
import { useMarks } from "./block-marks";
import { useToday } from "./use-now";
import { LitSearch } from "./lit";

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
  // the search goes from day to day that has it, drawn or not, starting at the first from today on
  const days = useRef<TimelineFind>(null);
  const box = useFindBox("timeline");
  const hits = useMemo(() => timelineHits(inputs, sched, box.query), [inputs, sched, box.query]);
  const today = useToday();
  const find = useFindMoves(box, root, {
    keys: hits.map(String),
    start: String(hits.find((i) => sched!.days[i].date >= today) ?? hits[0]),
    el: (i) => root.current?.querySelector<HTMLElement>(`[data-day-index="${i}"]`),
    reveal: (i) => days.current?.reveal(Number(i)),
    focus: (i) => days.current?.focus(Number(i)),
  });
  // every block of what's marked (block-marks.ts): its part of each day, week and row is outlined, the rest fades
  const marks = useMarks(inputs, sched);
  return (
    <LitSearch by={box.lits}>
    <div ref={root} className="flex flex-col gap-4 p-3">
      {find.bar}
      <section data-tour="timeline">
        <Zone id="Timeline"><Timeline inputs={inputs} sched={sched} update={update} brush={brush} setBrush={setBrush} selected={selected} onSelect={onSelect} query={box.query} find={days} marks={marks} /></Zone>
      </section>
      {sched ? (
        <section data-tour="results" className="flex flex-col gap-4">
          <Zone id="WeeklyBars"><WeeklyBars sched={sched} query={box.query} marks={marks} /></Zone>
          <Zone id="Heatmap"><Heatmap sched={sched} selected={selected} onSelect={onSelect} query={box.query} marks={marks} /></Zone>
        </section>
      ) : (
        solving
      )}
    </div>
    </LitSearch>
  );
}
