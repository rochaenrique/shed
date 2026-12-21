"use client";

import { setDay } from "@/core/date-ref";
import { PickDayCard } from "./pick-day-card";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { acceptEntry } from "@/core/accept";
import { addDays, formatShort, todayISO, weekStart } from "@/core/dates";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { deadlineOf } from "@/core/markers";
import { weeklyReview } from "@/core/review";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";
import { IssuesBanner } from "./results";
import type { Mutator, RecordLog } from "./use-planner";
import { TaskName, taskInfoLookup, type TaskInfo } from "./task-name";

/**
 * Weekly review and lists (TODO R4.2, R4.3): for a Sunday evening. Planned vs
 * done per area, overdue work, the inbox to triage, the backlog, checklist
 * streaks and next week's markers; ends with accepting the coming plan.
 */
export function ReviewView({
  inputs,
  sched,
  log,
  update,
  record,
  onOpen,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  /** open a task in the task panel */
  onOpen?: (workId: string) => void;
}) {
  // how each task is shown (dot, project, name, ↻ date), the same everywhere
  const info = taskInfoLookup(inputs, sched);
  const today = todayISO();
  const [week, setWeek] = useState(() => weekStart(today));
  const r = weeklyReview(inputs, sched, log, week, today);
  const setStatus = (id: string, status: Work["status"]) =>
    update((d) => {
      const w = d.work.find((x) => x.id === id)!;
      if (status === "next") delete w.status;
      else w.status = status;
    });
  const maxH = Math.max(1, ...r.areas.map((a) => Math.max(a.planned, a.actual)));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-3 @xl:p-4" data-testid="review-view">
      <div className="flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" aria-label="Previous week" onClick={() => setWeek((w) => addDays(w, -7))}>
          <ChevronLeft />
        </Button>
        <h2 className="text-base font-semibold">
          Week of {formatShort(week)} <span className="font-normal text-muted-foreground">– {formatShort(addDays(week, 6))}</span>
        </h2>
        <Button size="icon-sm" variant="ghost" aria-label="Next week" onClick={() => setWeek((w) => addDays(w, 7))}>
          <ChevronRight />
        </Button>
      </div>

      <PickDayCard inputs={inputs} update={update} today={today} done={(id) => viewLog(log).done.has(id)} onOpen={onOpen} />

      {(sched?.afterEnd?.length ?? 0) > 0 && (
        <Section title="Not planned: after the plan ends">
          <p className="text-xs text-muted-foreground">Due or starting after {formatShort(inputs.horizon.end)}, so they get no time yet. Extend the plan (Plan settings → Horizon) to plan them.</p>
          <ul className="flex flex-col gap-1 text-sm" aria-label="After the plan ends">
            {sched!.afterEnd!.map((a) => (
              <li key={a.workId} className="flex items-baseline gap-2">
                {onOpen ? (
                  <button type="button" className="text-left hover:underline" onClick={() => onOpen(a.workId)}>
                    {a.label}
                  </button>
                ) : (
                  <span>{a.label}</span>
                )}
                <span className="text-xs text-muted-foreground">
                  {a.reason} {formatShort(a.date)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* a week with routines other than the typical one: its pace per routine (TODO "Before more days" D3) */}
      {r.routines.some((x) => x.name !== "Default") && (
        <Section title="By routine">
          <ul className="flex flex-col gap-1 text-sm" aria-label="Hours by routine">
            {r.routines.map((x) => (
              <li key={x.name} className="flex items-baseline gap-2">
                <span className="font-medium">{x.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {x.days} {x.days === 1 ? "day" : "days"} · {fmtH(x.actual)} done of {fmtH(x.planned)} planned · {fmtH(x.planned / x.days)} a day
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Planned vs done, by area">
        {r.areas.length === 0 && <Empty>Nothing planned or checked in this week.</Empty>}
        <ul className="flex flex-col gap-1.5">
          {r.areas.map((a) => (
            <li key={a.id} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm">
              <span className="flex items-center gap-1.5 truncate">
                <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: a.color }} />
                {a.name}
              </span>
              <span className="relative h-3 rounded-sm bg-muted/40" title={`planned ${fmtH(a.planned)}, done ${fmtH(a.actual)}`}>
                <span className="absolute inset-y-0 left-0 rounded-sm border border-dashed border-muted-foreground/60" style={{ width: `${(a.planned / maxH) * 100}%` }} />
                <span className="absolute inset-y-0.5 left-0 rounded-sm" style={{ width: `${(a.actual / maxH) * 100}%`, background: a.color }} />
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {fmtH(a.actual)} / {fmtH(a.planned)}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={`Overdue (${r.overdue.length})`}>
        {r.overdue.length === 0 && <Empty>Nothing overdue.</Empty>}
        {r.overdue.map((w) => (
          <Row key={w.id} w={w} info={info(w.id, w.name)} onOpen={onOpen} note={`due ${formatShort(deadlineOf(inputs, w) ?? "")}`}>
            <Button size="xs" variant="ghost" onClick={() => record([entry({ kind: "done", workId: w.id, date: today })])}>
              Done
            </Button>
            {w.id.includes("@") ? (
              <Button
                size="xs"
                variant="ghost"
                title="It won't happen (or it doesn't matter any more): this date only"
                onClick={() => update((d) => void ((d.dismissed = [...new Set([...(d.dismissed ?? []), w.id])]), (d.locks = d.locks.filter((l) => l.workId !== w.id))))}
              >
                Remove
              </Button>
            ) : (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  title="Due a week from today"
                  onClick={() =>
                    update((d) => {
                      const x = d.work.find((y) => y.id === w.id)!;
                      setDay(x, "deadline", addDays(today, 7));
                    })
                  }
                >
                  +1 week
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "backlog")}>
                  Backlog
                </Button>
              </>
            )}
          </Row>
        ))}
      </Section>

      <Section title={`Inbox (${r.inbox.length})`}>
        {r.inbox.length === 0 && <Empty>Inbox is empty. Quick capture in Today puts tasks here when they have no time or day.</Empty>}
        {r.inbox.map((w) => (
          <Row key={w.id} w={w} info={info(w.id, w.name)} onOpen={onOpen} note={w.demand.kind === "fixed" ? fmtH(w.demand.hours) : ""}>
            <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "next")}>
              Plan it
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "backlog")}>
              Backlog
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "dropped")}>
              Drop
            </Button>
          </Row>
        ))}
      </Section>

      <Section title={`Backlog (${r.backlog.length})`}>
        {r.backlog.length === 0 && <Empty>No backlog.</Empty>}
        {r.backlog.map((w) => (
          <Row key={w.id} w={w} info={info(w.id, w.name)} onOpen={onOpen}>
            <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "next")}>
              Plan it
            </Button>
          </Row>
        ))}
      </Section>

      <Section title={`Done this week (${r.doneThisWeek.length})`}>
        {r.doneThisWeek.length === 0 && <Empty>Nothing marked done yet.</Empty>}
        {r.doneThisWeek.map(({ work, date }) => (
          <Row key={work.id} w={work} info={info(work.id, work.name)} onOpen={onOpen} note={formatShort(date)} />
        ))}
      </Section>

      {r.streaks.length > 0 && (
        <Section title="Checklist">
          {r.streaks.map((s) => (
            <div key={s.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">{s.title}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {s.ticked}/{s.due} this week · streak {s.streak}
              </span>
            </div>
          ))}
        </Section>
      )}

      <Section title="Coming up next week">
        {r.nextMarkers.length === 0 && <Empty>No markers next week.</Empty>}
        {r.nextMarkers.map((m) => (
          <div key={m.id} className="flex items-center gap-2 text-sm">
            <span className={cn("flex-1", (m.kind === "deadline" || m.kind === "exam") && "text-red-300")}>⚑ {m.title}</span>
            <span className="text-xs text-muted-foreground">{formatShort(m.date)}</span>
          </div>
        ))}
        {sched?.overcommit && (
          <div className="mt-2">
            <IssuesBanner sched={{ ...sched, issues: [] }} solveError={null} />
          </div>
        )}
      </Section>

      {sched && (
        <div className="flex items-center gap-2 border-t border-border/60 pt-3">
          <Button size="sm" onClick={() => record([acceptEntry(sched, today)])} title="Keep this plan from today on: later re-plans move as little of it as they can">
            <Check /> Accept the plan from today
          </Button>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5" data-keylist>
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-muted-foreground/80">{children}</p>;

function Row({ w, note, children, onOpen, info }: { w: Work; note?: string; children?: React.ReactNode; onOpen?: (workId: string) => void; info?: TaskInfo }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-sm">
      <TaskName info={info ?? { id: w.id, base: w.name, color: w.color }} onOpen={onOpen && (() => onOpen(w.id))} />
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
      {children && <span className="flex gap-0.5">{children}</span>}
    </div>
  );
}
