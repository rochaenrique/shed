"use client";

import { PickDayCard } from "./pick-day-card";
import { CatchUpPanel } from "./today-view";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { acceptEntry } from "@/core/accept";
import { archivedIds, withoutArchived } from "@/core/archive";
import { formatShort } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import { backlogText, presetRange, rangeReview, rangeTitle, rangeUnit, REVIEW_PRESETS, stepRange, type ReviewRange } from "@/core/review";
import { fmtH, type Schedule } from "@/core/schedule";
import type { VersionTree } from "@/core/history";
import type { PlanInput, Work } from "@/core/schema";
import { setBacklogLooked } from "@/logic/backlog-looked";
import { useBacklogLooked, useReviewTogether } from "./use-stores";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { DateField } from "./pickers";
import { Empty, InsightSections, InsightSummary, Section, useInsights } from "./review-insights";
import { EventsGiving } from "./review-gives";
import { toggleReviewTogether } from "@/logic/review-together";
import { matchesFind, useViewFind } from "./view-find";
import { IssuesBanner } from "./results";
import type { Mutator, RecordLog } from "@/logic/session";
import type { FreeAnswer } from "@/logic/free-check";
import { useToday } from "./use-now";
import { TaskName, taskInfoLookup, type TaskInfo } from "./task-name";

/**
 * Review and lists (TODO R4.2, R4.3): for a Sunday evening, or over any dates.
 * First what the numbers say (review-insights.tsx), then the lists:
 * Planned vs done per area, overdue work, the inbox to triage, the backlog,
 * checklist streaks and the next markers; ends with accepting the coming plan.
 */
export function ReviewView({
  inputs,
  sched,
  free,
  log,
  update,
  record,
  resolve,
  onOpen,
  range,
  onRange,
  tree,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  /** the solver's word on free time */
  free?: FreeAnswer;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  resolve: () => void;
  /** open a task in the task panel */
  onOpen?: (workId: string) => void;
  /** the dates it covers (the planner keeps them: the palette's commands set them too) */
  range: ReviewRange;
  onRange: (r: ReviewRange) => void;
  /** the versions, to say what changed between two accepted plans */
  tree?: VersionTree;
}) {
  // how each task is shown (dot, project, name, ↻ date), the same everywhere
  const info = taskInfoLookup(inputs, sched);
  const today = useToday();
  // `inputs` is the whole plan: archived work counts in what was done, and has nothing left to do
  const live = withoutArchived(inputs, archivedIds(inputs, log, today));
  const looked = useBacklogLooked(tree?.planId);
  const together = useReviewTogether();
  const shown = useInsights({ inputs, sched, free, log, tree, range, together });
  const r = rangeReview(inputs, sched, log, range, today, together);
  const preset = REVIEW_PRESETS.find((p) => {
    const x = presetRange(p.key, today, inputs.horizon);
    return x.from === range.from && x.to === range.to;
  });
  const unit = rangeUnit(range);
  // "Done this week", "Done last month"; other dates by their own name
  const when = preset ? (preset.key === "whole-plan" ? "in the whole plan" : preset.key === "last-4-weeks" ? "in the last 4 weeks" : preset.label.toLowerCase()) : `in ${unit === "week" ? "that week" : unit === "month" ? rangeTitle(range) : "these days"}`;
  const total = r.areas.reduce((t, a) => ({ planned: t.planned + a.planned, actual: t.actual + a.actual }), r.generated);
  const setStatus = (id: string, status: Work["status"]) =>
    update((d) => {
      const w = d.work.find((x) => x.id === id)!;
      if (status === "next") delete w.status;
      else w.status = status;
    });
  const maxH = Math.max(1, ...r.areas.map((a) => Math.max(a.planned, a.actual)));
  // Find in this view narrows the task lists
  const top = useRef<HTMLDivElement>(null);
  const find = useViewFind("review", top);
  const hit = (name: string, id: string) => !find.query || matchesFind(find.query, name, info(id, name).project);
  const inbox = r.inbox.filter((w) => hit(w.name, w.id));
  const backlog = r.backlog.filter((w) => hit(w.name, w.id));
  const done = r.done.filter((d) => hit(d.work.name, d.work.id));

  return (
    <div ref={top} className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-3 @xl:p-4" data-testid="review-view">
      {find.bar}
      <div className="flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" aria-label={`Previous ${unit}`} title={`Previous ${unit}`} onClick={() => onRange(stepRange(range, -1))}>
          <ChevronLeft />
        </Button>
        <h2 className="text-base font-semibold">{rangeTitle(range)}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={`Next ${unit}`} title={`Next ${unit}`} onClick={() => onRange(stepRange(range, 1))}>
          <ChevronRight />
        </Button>
      </div>
      <div className="-mt-3 flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Dates to review">
        {REVIEW_PRESETS.map((p) => (
          <Button key={p.key} size="xs" variant={p === preset ? "secondary" : "ghost"} aria-pressed={p === preset} onClick={() => onRange(presetRange(p.key, today, inputs.horizon))}>
            {p.label}
          </Button>
        ))}
        <span className="flex items-center gap-1" data-review-dates>
          <DateField value={range.from} onChange={(e) => onRange({ from: e.target.value, to: e.target.value > range.to ? e.target.value : range.to })} aria-label="Review from" />
          –
          <DateField value={range.to} onChange={(e) => onRange({ from: e.target.value < range.from ? e.target.value : range.from, to: e.target.value })} aria-label="Review to" />
        </span>
      </div>

      <InsightSummary {...shown} />

      {r.backlog.length > 0 && (
        <p className="-mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" data-testid="backlog-line">
          <button type="button" className="text-left hover:text-foreground hover:underline" title="Open the backlog, further down" onClick={() => runCommand("review-backlog")}>
            {backlogText(r.backlog.length, looked, today)}
          </button>
          {looked !== today && (
            <Button size="xs" variant="ghost" title="Count it as looked at today, without opening it" onClick={() => setBacklogLooked(tree?.planId, today)}>
              Looked through it
            </Button>
          )}
        </p>
      )}

      {/* behind today and what's overdue (the status bar's "behind" and "overdue" come here) */}
      <div className="-mx-3 @xl:-mx-4">
        <CatchUpPanel inputs={live} sched={sched} log={log} update={update} record={record} resolve={resolve} onOpen={(id) => onOpen?.(id)} />
      </div>

      <PickDayCard inputs={live} update={update} today={today} done={(id) => viewLog(log).done.has(id)} onOpen={onOpen} />

      <InsightSections {...shown} look={{ info, onOpen }} />
      <EventsGiving s={shown} inputs={inputs} update={update} />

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
        {r.areas.length === 0 && total.planned + total.actual === 0 && <Empty>Nothing planned or checked in {when}.</Empty>}
        {total.planned + total.actual > 0 && (
          <p className="text-xs text-muted-foreground tabular-nums" aria-label="All areas">
            {fmtH(total.actual)} done of {fmtH(total.planned)} planned
            {r.generated.planned + r.generated.actual > 0 && `; ${fmtH(r.generated.actual)} of ${fmtH(r.generated.planned)} on ${together ? "what belongs to no area" : "repeating tasks and what events make, not in the areas below"}`}
          </p>
        )}
        {total.planned + total.actual > 0 && (
          <Button size="xs" variant={together ? "secondary" : "ghost"} className="self-start" aria-pressed={together} onClick={toggleReviewTogether} title="Count each repeating task's hours, and those of what an event makes, in the area they belong to">
            Count repeating tasks in their areas
          </Button>
        )}
        <ul className="flex flex-col gap-1.5" aria-label="Hours by area">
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

      <Section title={`Inbox (${inbox.length})`} part="inbox">
        {inbox.length === 0 && <Empty>Inbox is empty. Quick capture in Today puts tasks here when they have no time or day.</Empty>}
        {inbox.map((w) => (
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

      <Section title={`Backlog (${backlog.length})`} part="backlog">
        {backlog.length === 0 && <Empty>No backlog.</Empty>}
        {backlog.map((w) => (
          <Row key={w.id} w={w} info={info(w.id, w.name)} onOpen={onOpen} note={w.deadline ? `${w.deadline < today ? "was due" : "due"} ${formatShort(w.deadline)}` : ""}>
            <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "next")}>
              Plan it
            </Button>
          </Row>
        ))}
      </Section>

      <Section title={`Done ${when} (${done.length})`}>
        {done.length === 0 && <Empty>Nothing finished yet.</Empty>}
        {done.map(({ work, date }) => (
          <Row key={work.id} w={work} info={info(work.id, work.name)} onOpen={onOpen} note={formatShort(date)} />
        ))}
      </Section>

      {r.streaks.length > 0 && (
        <Section title="Checklist">
          {r.streaks.map((s) => (
            <div key={s.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">{s.title}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {s.ticked}/{s.due} {when} · streak {s.streak}
              </span>
            </div>
          ))}
        </Section>
      )}

      <Section title={preset?.key === "this-week" ? "Coming up next week" : "Coming up in the 7 days after"}>
        {r.nextMarkers.length === 0 && <Empty>No markers {preset?.key === "this-week" ? "next week" : "then"}.</Empty>}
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

function Row({ w, note, children, onOpen, info }: { w: Work; note?: string; children?: React.ReactNode; onOpen?: (workId: string) => void; info?: TaskInfo }) {
  return (
    // what Find leaves in is a match (view-find.tsx)
    <div data-found className="flex flex-wrap items-center gap-x-2 text-sm">
      <TaskName info={info ?? { id: w.id, base: w.name, color: w.color }} onOpen={onOpen && (() => onOpen(w.id))} />
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
      {children && <span className="flex gap-0.5">{children}</span>}
    </div>
  );
}
