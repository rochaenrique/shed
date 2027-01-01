"use client";

import { Button } from "@/components/ui/button";
import type { PlanInput } from "@/core/schema";
import { runCommand } from "@/logic/commands";
import { keepSelected, selectTask } from "@/logic/selection";

const DO = [
  ["task-set-deadline", "Deadline…"],
  ["task-set-length", "Length…"],
  ["task-set-priority", "Priority…"],
  ["task-move-to", "Move to…"],
  ["task-status-backlog", "Backlog"],
  ["task-done", "Finish"],
  ["task-delete", "Delete"],
] as const;

/** Under a list of tasks while several are picked: the most used of the commands that act on all of them. Below the rows, so none moves while picking. */
export function SeveralTasks({ ids, inputs }: { ids: string[]; inputs: PlanInput }) {
  // one made again each time is no task of its own: the commands leave it out
  const n = inputs.work.filter((w) => ids.includes(w.id)).length;
  return (
    <div role="toolbar" aria-label="The picked tasks" className="sticky bottom-0 z-10 flex flex-wrap items-center gap-1 rounded-md border border-sky-400/60 bg-background px-2 py-1.5 text-xs">
      <span className="mr-1 tabular-nums">{ids.length} picked</span>
      {n > 0 && DO.map(([id, label]) => (
        <Button key={id} size="xs" variant="ghost" onClick={() => {
          // picked elsewhere too, out of sight here: not meant
          keepSelected(ids);
          runCommand(id);
        }}>
          {label}
        </Button>
      ))}
      {n < ids.length && <span className="text-muted-foreground">{n ? `${ids.length - n} left out: ` : ""}made again each time, so changed where {ids.length - n === 1 ? "it repeats" : "they repeat"}.</span>}
      <Button size="xs" variant="ghost" className="ml-auto" onClick={() => selectTask(null)} title="None picked (Esc)">
        Clear
      </Button>
    </div>
  );
}
