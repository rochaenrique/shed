"use client";

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AvailabilityPanel } from "./availability-panel";
import { BucketsPanel } from "./buckets-panel";
import { Header } from "./header";
import { ModifierBar } from "./modifier-bar";
import { DayDetail, Explanation, Heatmap, IssuesBanner, WeeklyBars } from "./results";
import { Timeline, type Brush } from "./timeline";
import { usePlanner } from "./use-planner";

/** Timeline-centred workbench: inspector on the left, shared axis + results on the right. */
export function Planner() {
  const { tree, inputs, sched, solving, solveError, update, act, replaceTree } = usePlanner();
  const [brush, setBrush] = useState<Brush>({ on: false, value: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<string>("weeks");

  if (!tree || !inputs) return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading…</div>;

  return (
    <div className="flex h-dvh flex-col">
      <Header tree={tree} update={update} act={act} replaceTree={replaceTree} solving={solving} solveMs={sched?.solveMs} />
      <div className="flex min-h-0 flex-1">
        <aside className="w-[22rem] shrink-0 overflow-y-auto border-r border-border/70 p-4">
          <Tabs defaultValue="buckets">
            <TabsList className="mb-4 w-full">
              <TabsTrigger value="buckets">Subjects</TabsTrigger>
              <TabsTrigger value="availability">Availability</TabsTrigger>
            </TabsList>
            <TabsContent value="buckets">
              <BucketsPanel inputs={inputs} update={update} results={sched?.buckets} />
            </TabsContent>
            <TabsContent value="availability">
              <AvailabilityPanel inputs={inputs} update={update} />
            </TabsContent>
          </Tabs>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <ModifierBar inputs={inputs} update={update} />
          <IssuesBanner sched={sched} solveError={solveError} />
          <section className="rounded-lg border border-border/70 p-3">
            <Timeline inputs={inputs} sched={sched} update={update} brush={brush} setBrush={setBrush} selected={selected} onSelect={setSelected} />
          </section>

          {sched && (
            <div className="grid min-h-0 gap-4 xl:grid-cols-[1fr_22rem]">
              <section className="min-w-0 rounded-lg border border-border/70 p-3">
                <Tabs value={view} onValueChange={(v) => setView(String(v))}>
                  <TabsList className="mb-3">
                    <TabsTrigger value="weeks">Weeks</TabsTrigger>
                    <TabsTrigger value="heatmap">Days</TabsTrigger>
                    <TabsTrigger value="explain">Explanation</TabsTrigger>
                  </TabsList>
                  <TabsContent value="weeks">
                    <WeeklyBars sched={sched} />
                  </TabsContent>
                  <TabsContent value="heatmap">
                    <Heatmap sched={sched} selected={selected} onSelect={setSelected} />
                  </TabsContent>
                  <TabsContent value="explain">
                    <Explanation sched={sched} />
                  </TabsContent>
                </Tabs>
              </section>
              <section className="rounded-lg border border-border/70 p-3">
                {selected ? <DayDetail sched={sched} date={selected} inputs={inputs} update={update} /> : <p className="text-sm text-muted-foreground">Click a day on the timeline to see its 15-minute sessions and log what happened.</p>}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
