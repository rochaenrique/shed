"use client";

import { Link2, X } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { examDialog, examOf, examToSay, findChoices, linkedWork, linkWork, needsNone, setNeedsNone, unlinkWork, workChoices, type Exam } from "@/logic/exam-work";
import type { Update } from "@/logic/session";
import { remindExamWork } from "@/logic/switches";
import { TaskList } from "./task-list";
import { useToday } from "./use-now";
import { useSearchMode, useSwitch } from "./use-stores";

/** In Today: the next exam nothing is linked to, until something is (Settings turns it off). */
export function ExamNote({ inputs, update }: { inputs: PlanInput; update: Update }) {
  const today = useToday();
  const on = useSwitch(remindExamWork);
  const next = on ? examToSay(inputs, today) : null;
  if (!next) return null;
  return (
    <div role="group" aria-label="Exam with no work" className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/60 px-2 py-1 text-xs">
      <span className="min-w-48 flex-1">
        {next.says}
        {next.more > 0 && <span className="text-muted-foreground"> And {next.more} more.</span>}
      </span>
      <Button size="xs" variant="outline" onClick={() => examDialog.open(next.exam)}>
        <Link2 /> Link work…
      </Button>
      <Button size="xs" variant="ghost" onClick={() => update((d) => setNeedsNone(d, next.exam.id, true))} title="It isn't said again for this exam">
        It needs none
      </Button>
    </div>
  );
}

/** In an exam's editor: what is linked to it. Nothing for what isn't an exam, or is over. */
export function ExamWork({ inputs, update, kind, id }: { inputs: PlanInput; update: Update } & Pick<Exam, "kind" | "id">) {
  const today = useToday();
  const exam = examOf(inputs, { kind, id }, today);
  if (!exam) return null;
  const linked = linkedWork(inputs, exam);
  const none = needsNone(inputs, id);
  return (
    <div role="group" aria-label="Work for it" className="flex flex-col gap-1 border-t border-border/60 pt-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">{linked.length ? "Work for it" : none ? "Needs no work." : "No work linked yet."}</span>
        <Button size="xs" variant="outline" onClick={() => examDialog.open(exam)}>
          <Link2 /> Link work…
        </Button>
        {!linked.length && (
          <Button size="xs" variant="ghost" aria-pressed={none} onClick={() => update((d) => setNeedsNone(d, id, !none))}>
            {none ? "It does need some" : "It needs none"}
          </Button>
        )}
      </div>
      {linked.length > 0 && (
        <ul className="flex flex-col">
          {linked.map((w) => (
            <li key={w.id} className="flex items-center gap-1">
              <span className="min-w-0 flex-1 break-words">{w.name}</span>
              <Button size="icon-xs" variant="ghost" aria-label={`Unlink ${w.name}`} title="Unlink it. It keeps its date" onClick={() => update((d) => unlinkWork(d, w.id))}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Picking the work for an exam (`examDialog`): one task after another, until it is closed. */
export function ExamWorkDialog(p: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; update: Update }) {
  const today = useToday();
  const ref = useSyncExternalStore(examDialog.subscribe, examDialog.get, () => null);
  const exam = ref ? examOf(p.inputs, ref, today) : undefined;
  return (
    <Dialog open={!!exam} onOpenChange={(o) => !o && examDialog.open(null)}>
      <DialogContent className="top-[8vh] max-h-[84vh] translate-y-0 content-start sm:max-w-2xl">
        {exam && (
          <>
            <DialogHeader>
              <DialogTitle>Work for {exam.title}</DialogTitle>
              <DialogDescription>A task you pick is due the day before it, in place of any deadline it has, and moves with it. Pick as many as you need, then Esc.</DialogDescription>
            </DialogHeader>
            <Choices key={exam.id} exam={exam} {...p} today={today} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choices({ inputs, sched, log, update, exam, today }: { inputs: PlanInput; sched: Schedule | null; log: LogEntry[]; update: Update; exam: Exam; today: string }) {
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const { rows, group } = useMemo(() => workChoices(inputs, sched, log, exam, today), [inputs, sched, log, exam, today]);
  const linked = linkedWork(inputs, exam);
  return (
    <>
      {linked.length > 0 && (
        <p role="status" className="text-xs text-muted-foreground">
          Linked: {linked.map((w) => w.name).join(", ")}
        </p>
      )}
      <TaskList rows={findChoices(rows, q, mode, today, inputs)} query={q} onQuery={setQ} today={today} autoFocus plan={inputs} groupBy={group} series={false} onPick={(r) => (update((d) => linkWork(d, exam, r.w.id)), setQ(""))} />
    </>
  );
}
