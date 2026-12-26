"use client";

import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { findWorkedTasks, workedTasks } from "@/logic/worked-tasks";
import { TaskList } from "./task-list";
import { useToday } from "./use-now";
import { useSearchMode } from "./use-stores";

type Choices = {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  date: ISODate;
  /** tasks left out */
  but?: readonly string[];
  onPick: (id: string, name: string) => void;
};

/** Which task time went to: the app's task list, the day's own tasks first. `focusAfter`: where the keys go when it closes. */
export function WorkedTaskDialog({ open, onOpenChange, title, hint, focusAfter, ...p }: Choices & { open: boolean; onOpenChange: (o: boolean) => void; title: string; hint: string; focusAfter: () => HTMLElement | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[8vh] max-h-[84vh] translate-y-0 content-start sm:max-w-2xl" finalFocus={() => focusAfter() ?? true}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{hint}</DialogDescription>
        </DialogHeader>
        <WorkedTaskList {...p} />
      </DialogContent>
    </Dialog>
  );
}

function WorkedTaskList({ inputs, sched, log, date, but, onPick }: Choices) {
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const today = useToday();
  // as it was opened: the one picked stays in the list while the dialog fades
  const [left] = useState(but);
  // worked out once, not on every letter typed
  const tasks = useMemo(() => workedTasks(inputs, sched, log, date, left), [inputs, sched, log, date, left]);
  return (
    <TaskList
      rows={findWorkedTasks(tasks, q, mode, inputs)}
      query={q}
      onQuery={setQ}
      today={today}
      autoFocus
      plan={inputs}
      groupBy={(r) => (tasks.day.has(r.w.id) ? tasks.heading : (r.project?.name ?? "No project"))}
      series={(r) => !tasks.day.has(r.w.id)}
      onPick={(r) => onPick(r.w.id, r.w.name)}
    />
  );
}
