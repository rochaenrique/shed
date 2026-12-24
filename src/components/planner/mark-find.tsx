"use client";

import { Frame } from "lucide-react";
import { createContext, useContext } from "react";
import { targetsNamed } from "@/core/block-marks";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { setMarks } from "@/logic/marks";
import { choiceLabels } from "./mark-label";
import { ProjectChip } from "./task-name";

/** The plan Find reads for exact tasks (the planner gives it, so the views' own calls don't change). */
export const MarkPlan = createContext<{ inputs: PlanInput; sched: Schedule | null } | null>(null);

/**
 * Under Find's box, when names aren't enough: each task when several share the name typed, and the wider sets that
 * match (a task with parts, a project, an event that makes tasks). Picking one shows every block of it.
 */
export function FindMarks({ match, onPick }: { match: (name: string) => boolean; onPick: () => void }) {
  const plan = useContext(MarkPlan);
  if (!plan?.sched) return null;
  const { same, wide } = targetsNamed(plan.inputs, plan.sched, match);
  if (!same.length && !wide.length) return null;
  const rows = choiceLabels(plan.inputs, plan.sched, [...same, ...wide]);
  return (
    <div role="group" aria-label="Show every block of" className="flex flex-wrap items-center gap-1 border-t border-border/60 pt-1 text-xs">
      <span className="flex items-center gap-1 text-muted-foreground">
        <Frame className="size-3 text-fuchsia-400" aria-hidden />
        Every block of
      </span>
      {rows.map(({ target, label, about }) => (
        <button
          key={`${target.kind}-${target.id}`}
          type="button"
          onClick={() => {
            onPick();
            setMarks(target);
          }}
          className="flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 rounded border border-border px-1.5 py-0.5 text-left outline-none hover:border-fuchsia-400/60 hover:bg-muted focus-visible:ring-1 focus-visible:ring-sky-400"
        >
          <span className="size-2 shrink-0 rounded-full" style={{ background: label.color }} aria-hidden />
          {label.project && <ProjectChip name={label.project} />}
          <span className="font-medium">{label.name}</span>
          <span className="text-muted-foreground tabular-nums">{about}</span>
        </button>
      ))}
    </div>
  );
}
