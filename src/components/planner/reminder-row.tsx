"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { removeWork } from "@/core/work";
import type { PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { DurationField } from "./fields";
import type { Mutator } from "@/logic/session";
import { DayChips } from "./week-pattern";
import { useDraftText } from "./use-draft-text";

/**
 * A reminder on weekdays (what the daily checklist was), edited in place:
 * name, minutes, days. The rest of its settings are the task's (task editor).
 */
export function ReminderRow({ w, update, onDelete, className }: { w: Work; inputs?: PlanInput; update: (m: Mutator, key?: string) => void; onDelete?: () => void; className?: string }) {
  const set = (fn: (x: Work) => void, key?: string) =>
    update((d) => {
      const x = d.work.find((y) => y.id === w.id);
      if (x) fn(x);
    }, key);
  const name = useDraftText(w.name, (v) => set((x) => void (x.name = v), `rem-n-${w.id}`));
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center gap-1">
        <input value={name.value} onChange={name.onChange} onBlur={name.onBlur} className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-sm" aria-label="Reminder" />
        <DurationField
          unit="m"
          value={w.reminder?.minutes ?? 0}
          onChange={(v) => set((x) => void (x.reminder = Math.round(v) > 0 ? { minutes: Math.round(v) } : {}), `rem-m-${w.id}`)}
          min={0}
          max={240}
          presets={[0, 2, 5, 10, 15, 30]}
          className="w-20"
          aria-label="Minutes"
        />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Delete ${w.name}`}
          className="hover:text-red-300"
          onClick={() => {
            update((d) => {
              const { work, removed } = removeWork(d.work, w.id);
              d.work = work;
              d.locks = d.locks.filter((l) => !removed.has(l.workId));
            });
            onDelete?.();
          }}
        >
          <Trash2 />
        </Button>
      </div>
      <DayChips value={w.repeat?.weekdays ?? []} onChange={(v) => v.length > 0 && set((x) => void (x.repeat = { ...x.repeat!, every: 7, weekdays: v }))} />
    </div>
  );
}
