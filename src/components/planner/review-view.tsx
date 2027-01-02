"use client";

import { hoursText, ownHours } from "@/logic/behind";
import { PaceSection } from "./pace";
import { PickDayCard } from "./pick-day-card";
import { CatchUpPanel } from "./today-view";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatShort } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { ReviewRange } from "@/core/review";
import { fmtH, type Schedule } from "@/core/schedule";
import type { VersionTree } from "@/core/history";
import type { PlanInput, Work } from "@/core/schema";
import { livePlan } from "@/logic/archive";
import { setBacklogLooked } from "@/logic/backlog-looked";
import { keepTask, letGo, staleEmpty, staleLine, untouched } from "@/logic/stale";
import { toggleDone } from "@/logic/log-edits";
import { allCaughtUp } from "@/logic/catch-up";
import { emptyOnes, emptyText, showEmptySections } from "@/logic/review-empty";
import { isFolded, partLines, secondColumn, tileHeights } from "@/logic/review-parts";
import { REVIEW_PARTS, type ReviewPartId, type ReviewSection } from "@/logic/review-sections";
import { PartFrame, PartsBar } from "./review-parts";
import { useBacklogLooked, useEmptySections, useFoldedParts, useReviewTogether } from "./use-stores";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { DateField } from "./pickers";
import { Empty, insightSections, InsightSummary, LeftOut, Part, Searched, Section, type Shown, useHit, useInsights, useRows } from "./review-insights";
import { EventsGiving } from "./review-gives";
import { backlogLine, isDone, reviewLists, triage } from "@/logic/review";
import { askedRange, fromDay, reviewDates, toDay } from "@/logic/review-range";
import { toggleReviewTogether } from "@/logic/review-together";
import { acceptPlan } from "@/logic/status";
import { pacesOf } from "@/logic/pace";
import { timesToPick } from "@/logic/pick-time";
import { type FindRow, insightRows, plainRows, reviewFound, type ReviewIndex } from "@/logic/review-find";
import { useViewFind } from "./view-find";
import { MoreSection } from "./review-more";
import { IssuesBanner } from "./results";
import type { Mutator, RecordLog } from "@/logic/session";
import type { FreeAnswer } from "@/logic/free-check";
import { useNow, useToday } from "./use-now";
import { taskInfoLookup, type TaskInfo } from "@/logic/task-info";
import { TaskName } from "./task-name";
import { Lit, LitSearch } from "./lit";

/**
 * Review and lists (TODO R4.2, R4.3): for a Sunday evening, or over any dates. One page in four parts (review-parts.tsx,
 * DESIGN §8.5): what is to decide now, what is ahead (ending with accepting the plan), how the dates picked went, and
 * habits. Each section is a tile; which part it is in is said in logic/review-sections.ts.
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
  const live = livePlan(inputs, log, today);
  const looked = useBacklogLooked(tree?.planId);
  const together = useReviewTogether();
  const own = inputs.keepHours ? ownHours(inputs, log, range.from, range.to, today) : null;
  const shown = useInsights({ inputs, sched, free, log, tree, range, together });
  const r = reviewLists(inputs, sched, log, range, today, together);
  const { title, unit, presets, preset, when } = reviewDates(range, today, inputs.horizon);
  const setStatus = (id: string, status: Work["status"]) => update((d) => triage(d, id, status));
  // Find in this view narrows the task lists
  const top = useRef<HTMLDivElement>(null);
  const find = useViewFind("review", top, { always: "Find a section, a task or an event" });
  const searching = !!find.query;
  const allStale = shown.stale.flatMap((s) => {
    const w = live.work.find((x) => x.id === s.workId);
    return w ? [{ ...s, w }] : [];
  });
  const index = searching ? indexOf({ shown, live, log, sched, r, stale: allStale.map((s) => s.w), today }) : null;
  const found = index && reviewFound(find.query, index, (x) => info(x.workId, x.name).project);

  const now = useNow();
  const caughtUp = allCaughtUp(live, sched, log, today, now);
  const empty = emptyOnes({ x: shown.x, more: shown.more, weeks: shown.weeks, today: shown.today, lists: r, stale: allStale.length, paces: pacesOf(live, log).length, caughtUp, sched })
    // (a List day's own hours are said there, whatever else is)
    .filter((e) => e.id !== "areas" || !own);
  const showsEmpty = useEmptySections();
  const folded = useFoldedParts();
  const asks = timesToPick(live, today, (id) => isDone(log, id));
  const lines = partLines({ x: shown.x, more: shown.more, weeks: shown.weeks, today: shown.today, lists: r, asks: asks ? asks.once.length + asks.repeating.length : 0, stale: allStale.length, caughtUp });
  // these are only there with something in them
  const absent: Partial<Record<ReviewSection, boolean>> = { pick: !asks, "after-end": !sched?.afterEnd?.length, "by-routine": !r.ownRoutines, checklist: !r.streaks.length };
  const leftOut = new Set<ReviewSection>();
  const there: Record<ReviewPartId, ReviewSection[]> = { decide: [], ahead: [], went: [], habits: [] };
  for (const p of REVIEW_PARTS) {
    if (!showsEmpty.has(p.id)) for (const e of empty) if ((p.sections as readonly string[]).includes(e.id)) leftOut.add(e.id);
    there[p.id] = p.sections.filter((id) => (found ? found.part(id) : !absent[id] && !leftOut.has(id)));
  }

  // the two columns are shared out again when a section comes or goes, and never for a row: no tile jumps while you work in it
  const shownNow = `${Object.values(there).join("|")} ${!sched}`;
  const [columns, setColumns] = useState<{ of: string; at: Partial<Record<ReviewPartId, number>> }>({ of: "", at: {} });
  if (columns.of !== shownNow) {
    const all = index ?? indexOf({ shown, live, log, sched, r, stale: allStale.map((s) => s.w), today });
    setColumns({ of: shownNow, at: Object.fromEntries(REVIEW_PARTS.map((p) => [p.id, secondColumn(tileHeights(there[p.id], { index: all, x: shown.x, more: shown.more, weeks: shown.weeks }))])) });
  }

  const look = { info, onOpen };
  const sections: Partial<Record<ReviewSection, ReactNode>> = {
    // behind today and what's overdue (the status bar's "behind" and "overdue" come here)
    // (in a tile: no second frame around it, and a name keeps a width to be read in)
    overdue: (
      <Part part="overdue" whole className="p-0 [&>div>section]:border-0 [&>div>section]:bg-transparent [&>div>section]:p-0 [&_li>:first-child]:flex-[1_1_10rem] [&_li>:last-child]:flex-wrap">
        <CatchUpPanel inputs={live} sched={sched} log={log} update={update} record={record} resolve={resolve} onOpen={(id) => onOpen?.(id)} />
      </Part>
    ),
    pick: (
      <Part part="pick" whole className="p-0">
        <PickDayCard inputs={live} update={update} today={today} done={(id) => isDone(log, id)} onOpen={onOpen} />
      </Part>
    ),
    summary: <InsightSummary {...shown} />,
    ...insightSections({ ...shown, look }),
    pace: <PaceSection s={shown} inputs={live} log={log} update={update} info={info} onOpen={onOpen} />,
    give: <EventsGiving s={shown} inputs={inputs} update={update} />,
    ...Object.fromEntries(shown.more.map((m) => [m.part, <MoreSection key={m.part} m={m} s={shown} dates={title} info={info} onOpen={onOpen} />])),
  };
  const lists = { inputs, sched, r, stale: allStale, info, onOpen, today, own: found ? null : own, together, when, thisWeek: preset?.key === "this-week", setStatus, onArchive: (id: string) => update(letGo([id], today)), onKeep: (id: string) => update((d) => keepTask(d, id, today)), onDone: (id: string) => record(toggleDone(log, id, today)) };
  // which dates a part is about; those picked are in How it went
  const picked = (
    <button type="button" className="underline decoration-dotted underline-offset-3 hover:text-foreground hover:decoration-solid" title="Pick other dates, in How it went" onClick={() => runCommand("review-range-pick")}>
      {title}
    </button>
  );
  const days: Record<ReviewPartId, ReactNode> = { decide: "Now", ahead: <>From today; hours and deadlines: {picked}</>, went: title, habits: <>Last 8 weeks, and {picked}</> };
  const heads: Partial<Record<ReviewPartId, ReactNode>> = {
    decide: !found && (r.backlog.length > 0 || shown.stale.length > 0) && (
      <>
        {r.backlog.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" data-testid="backlog-line">
            <button type="button" className="text-left hover:text-foreground hover:underline" title="Open the backlog, further down" onClick={() => runCommand("review-backlog")}>
              {backlogLine(r.backlog.length, looked, today)}
            </button>
            {looked !== today && (
              <Button size="xs" variant="ghost" title="Count it as looked at today, without opening it" onClick={() => setBacklogLooked(tree?.planId, today)}>
                Looked through it
              </Button>
            )}
          </p>
        )}
        {shown.stale.length > 0 && (
          <p className="flex text-xs text-muted-foreground" data-testid="stale-line">
            <button type="button" className="text-left hover:text-foreground hover:underline" title="Open the list, further down" onClick={() => runCommand("review-stale")}>
              {staleLine(shown.stale.length, inputs)}
            </button>
          </p>
        )}
      </>
    ),
    went: (
      <div className="-ml-1.5 flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Dates to review">
        <Button size="icon-sm" variant="ghost" aria-label={`Previous ${unit}`} title={`Previous ${unit}`} onClick={() => onRange(askedRange("prev", range, inputs))}>
          <ChevronLeft />
        </Button>
        <span className="text-sm font-semibold" data-testid="review-dates">
          {title}
        </span>
        <Button size="icon-sm" variant="ghost" aria-label={`Next ${unit}`} title={`Next ${unit}`} onClick={() => onRange(askedRange("next", range, inputs))}>
          <ChevronRight />
        </Button>
        {presets.map((p) => (
          <Button key={p.key} size="xs" variant={p === preset ? "secondary" : "ghost"} aria-pressed={p === preset} onClick={() => onRange(p.range)}>
            {p.label}
          </Button>
        ))}
        <span className="ml-1.5 flex items-center gap-1" data-review-dates>
          <DateField value={range.from} onChange={(e) => onRange(fromDay(range, e.target.value))} aria-label="Review from" />
          –
          <DateField value={range.to} onChange={(e) => onRange(toDay(range, e.target.value))} aria-label="Review to" />
        </span>
      </div>
    ),
  };

  return (
    <LitSearch by={find.lits}>
    <Searched value={found}>
    <LeftOut value={leftOut}>
    <div ref={top} className="mx-auto flex w-full max-w-6xl flex-col pb-10" data-testid="review-view">
      <PartsBar view={top} there={there}>
        {find.bar}
      </PartsBar>
      {found?.nothing && <p className="py-6 text-center text-sm text-muted-foreground">Nothing in Review matches “{find.query}”.</p>}
      <div className="flex flex-col gap-4 pt-3" data-keylist-flow>
        {REVIEW_PARTS.map((p) => {
          // a search opens what it found something in, and leaves the rest out
          if (found && !there[p.id].length) return null;
          const none = empty.filter((e) => (p.sections as readonly string[]).includes(e.id));
          const all = showsEmpty.has(p.id);
          return (
            <PartFrame
              key={p.id}
              id={p.id}
              line={found ? undefined : lines[p.id]}
              days={days[p.id]}
              folded={!found && isFolded(folded, p.id)}
              head={heads[p.id]}
              second={columns.at[p.id] ?? 0}
              tiles={there[p.id].map((id) => <ListOf key={id} id={id} {...lists} own={id === "areas" ? lists.own : null}>{sections[id]}</ListOf>)}
            >
              {!found && none.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-1.5 px-1 pt-1 text-xs text-muted-foreground" data-testid={`empty-sections-${p.id}`}>
                  <button type="button" aria-expanded={all} className="text-left underline decoration-dotted underline-offset-3 hover:text-foreground hover:decoration-solid" title={all ? "Leave them out again" : "Show them too, each in its place"} onClick={() => showEmptySections(!all, p.id)}>
                    {all ? `Hide the ${emptyText(none.length)}` : `${emptyText(none.length)}, not shown`}
                  </button>
                  {none.map((e) => (
                    <button key={e.id} type="button" data-left-out={all ? undefined : e.id} className="hover:text-foreground hover:underline" title="Show it" onClick={() => runCommand(`review-${e.id}`)}>
                      · {e.name}
                    </button>
                  ))}
                </p>
              )}
              {p.id === "ahead" && sched && !found && (
                <div className="px-1 pt-3">
                  <Button size="sm" onClick={() => acceptPlan(record, sched, today)} title="Keep this plan from today on: later re-plans move as little of it as they can">
                    <Check /> Accept the plan from today
                  </Button>
                </div>
              )}
            </PartFrame>
          );
        })}
      </div>
    </div>
    </LeftOut>
    </Searched>
    </LitSearch>
  );
}

/** What there is to find in Review: worked out only once something is typed. */
function indexOf({ shown, live, log, sched, r, stale, today }: { shown: Shown; live: PlanInput; log: LogEntry[]; sched: Schedule | null; r: ReturnType<typeof reviewLists>; stale: Work[]; today: string }): ReviewIndex {
  const tasks = (ws: Work[]) => ws.map((w) => ({ id: w.id, name: w.name, task: true }));
  const some = (rows: FindRow[]) => (rows.length ? rows : undefined);
  const asks = timesToPick(live, today, (id) => isDone(log, id));
  return {
    ...insightRows(shown),
    summary: [],
    overdue: plainRows("overdue", tasks(r.overdue)),
    pick: asks ? plainRows("pick", [...asks.once, ...asks.repeating].map((p) => ({ id: p.workId, name: p.name, task: true }))) : undefined,
    pace: pacesOf(live, log).map((p) => ({ id: `pace:${p.id}`, name: p.name, behind: (p.pace.group ? p.pace.tasks : [p]).map((t) => ({ workId: t.id, name: t.name })) })),
    "after-end": some(plainRows("after-end", (sched?.afterEnd ?? []).map((a) => ({ id: a.workId, name: a.label, task: true })))),
    "by-routine": r.ownRoutines ? plainRows("by-routine", r.routines.map((x) => ({ id: x.name, name: x.name }))) : undefined,
    areas: plainRows("areas", r.areas),
    inbox: plainRows("inbox", tasks(r.inbox)),
    backlog: plainRows("backlog", tasks(r.backlog)),
    stale: plainRows("stale", tasks(stale)),
    done: plainRows("done", tasks(r.done.map((d) => d.work))),
    checklist: some(plainRows("checklist", r.streaks.map((s) => ({ id: s.id, name: s.title })))),
    next: plainRows("next", r.nextMarkers.map((m) => ({ id: m.id, name: m.title }))),
  };
}

/** A section that is a list, by its id; the others are `children`. What a search leaves of it: all when the section was found, else the rows that were. */
function ListOf({ id, children, inputs, sched, r, stale, info, onOpen, today, own, together, when, thisWeek, setStatus, onArchive, onKeep, onDone }: {
  id: ReviewSection;
  children?: ReactNode;
  inputs: PlanInput;
  sched: Schedule | null;
  r: ReturnType<typeof reviewLists>;
  stale: (Shown["stale"][number] & { w: Work })[];
  info: (id: string, name?: string) => TaskInfo;
  onOpen?: (workId: string) => void;
  today: string;
  own: ReturnType<typeof ownHours> | null;
  together: boolean;
  when: string;
  thisWeek: boolean;
  setStatus: (id: string, status: Work["status"]) => void;
  onArchive: (id: string) => void;
  onKeep: (id: string) => void;
  onDone: (id: string) => void;
}) {
  const rows = useRows();
  const hit = useHit();
  const { total, maxH } = r;
  switch (id) {
    case "after-end":
      return (
        <Section title="Not planned: after the plan ends" part="after-end" list={false}>
          <p className="text-xs text-muted-foreground">Due or starting after {formatShort(inputs.horizon.end)}, so they get no time yet. Extend the plan (Settings → Horizon) to plan them.</p>
          <ul className="flex flex-col gap-1 text-sm" aria-label="After the plan ends">
            {sched?.afterEnd?.filter((a) => rows("after-end", a.workId)).map((a) => (
              <li key={a.workId} data-found={hit({ workId: a.workId, name: a.label })} className="flex items-baseline gap-2">
                {onOpen ? (
                  <button type="button" className="text-left hover:underline" onClick={() => onOpen(a.workId)}>
                    <Lit text={a.label} />
                  </button>
                ) : (
                  <span>
                    <Lit text={a.label} />
                  </span>
                )}
                <span className="text-xs text-muted-foreground">
                  {a.reason} {formatShort(a.date)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      );
    case "by-routine":
      return (
        <Section title="By routine" part="by-routine" list={false}>
          <ul className="flex flex-col gap-1 text-sm" aria-label="Hours by routine">
            {r.routines.filter((x) => rows("by-routine", x.name)).map((x) => (
              <li key={x.name} data-found={hit({ name: x.name })} className="flex items-baseline gap-2">
                <span className="font-medium">
                  <Lit text={x.name} />
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {x.days} {x.days === 1 ? "day" : "days"} · {fmtH(x.actual)} done of {fmtH(x.planned)} planned · {fmtH(x.planned / x.days)} a day
                </span>
              </li>
            ))}
          </ul>
        </Section>
      );
    case "areas":
      return (
        <Section title="Planned vs done, by area" part="areas">
          {own && (
            <p className="text-sm tabular-nums" data-testid="own-hours">
              List days: {hoursText(own)} <span className="text-xs text-muted-foreground">({own.days} {own.days === 1 ? "day" : "days"} up to yesterday)</span>
            </p>
          )}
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
            {r.areas.filter((a) => rows("areas", a.id)).map((a) => (
              <li key={a.id} data-found={hit({ name: a.name })} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: a.color }} />
                  <Lit text={a.name} />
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
      );
    case "inbox":
      return (
        <Section title={`Inbox (${r.inbox.length})`} part="inbox">
          {r.inbox.length === 0 && <Empty>Inbox is empty. Quick capture in Today puts tasks here when they have no time or day.</Empty>}
          {r.inbox.filter((w) => rows("inbox", w.id)).map((w) => (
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
      );
    case "backlog":
      return (
        <Section title={`Backlog (${r.backlog.length})`} part="backlog">
          {r.backlog.length === 0 && <Empty>No backlog.</Empty>}
          {r.backlog.filter((w) => rows("backlog", w.id)).map((w) => (
            <Row key={w.id} w={w} info={info(w.id, w.name)} onOpen={onOpen} note={w.deadline ? `${w.deadline < today ? "was due" : "due"} ${formatShort(w.deadline)}` : ""}>
              <Button size="xs" variant="ghost" onClick={() => setStatus(w.id, "next")}>
                Plan it
              </Button>
            </Row>
          ))}
        </Section>
      );
    case "stale":
      return (
        <Section title={`Going stale (${stale.length})`} part="stale">
          {stale.length === 0 && <Empty>{staleEmpty(inputs)}</Empty>}
          {stale.filter((s) => rows("stale", s.workId)).map((s) => (
            <Row key={s.workId} w={s.w} info={info(s.w.id, s.w.name)} onOpen={onOpen} note={untouched(s)}>
              <Button size="xs" variant="ghost" title={s.part ? "Give it up. It is archived with its project" : "Give it up: dropped, and out of the views (Archived has it)"} onClick={() => onArchive(s.workId)}>
                {s.part ? "Drop" : "Archive"}
              </Button>
              <Button size="xs" variant="ghost" title="Still wanted: its days count from today again" onClick={() => onKeep(s.workId)}>
                Keep
              </Button>
              <Button size="xs" variant="ghost" title="It was finished already" onClick={() => onDone(s.workId)}>
                Done
              </Button>
            </Row>
          ))}
        </Section>
      );
    case "done":
      return (
        <Section title={`Done ${when} (${r.done.length})`} part="done">
          {r.done.length === 0 && <Empty>Nothing finished yet.</Empty>}
          {r.done.filter((d) => rows("done", d.work.id)).map(({ work, date }) => (
            <Row key={work.id} w={work} info={info(work.id, work.name)} onOpen={onOpen} note={formatShort(date)} />
          ))}
        </Section>
      );
    case "checklist":
      return (
        <Section title="Checklist" part="checklist">
          {r.streaks.filter((s) => rows("checklist", s.id)).map((s) => (
            <div key={s.id} data-found={hit({ name: s.title })} className="flex items-center gap-2 text-sm">
              <span className="flex-1">
                <Lit text={s.title} />
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {s.ticked}/{s.due} {when} · streak {s.streak}
              </span>
            </div>
          ))}
        </Section>
      );
    case "next":
      return (
        <Section title={thisWeek ? "Coming up next week" : "Coming up in the 7 days after"} part="next">
          {r.nextMarkers.length === 0 && <Empty>No markers {thisWeek ? "next week" : "then"}.</Empty>}
          {r.nextMarkers.filter((m) => rows("next", m.id)).map((m) => (
            <div key={m.id} data-found={hit({ name: m.title })} className="flex items-center gap-2 text-sm">
              <span className={cn("flex-1", (m.kind === "deadline" || m.kind === "exam") && "text-red-300")}>⚑ <Lit text={m.title} /></span>
              <span className="text-xs text-muted-foreground">{formatShort(m.date)}</span>
            </div>
          ))}
          {sched?.overcommit && (
            <div className="mt-2">
              <IssuesBanner sched={{ ...sched, issues: [] }} solveError={null} />
            </div>
          )}
        </Section>
      );
    default:
      return children;
  }
}

function Row({ w, note, children, onOpen, info }: { w: Work; note?: string; children?: React.ReactNode; onOpen?: (workId: string) => void; info?: TaskInfo }) {
  const hit = useHit();
  return (
    <div data-row-of={w.id} data-found={hit({ workId: w.id, name: w.name })} className="flex flex-wrap items-center gap-x-2 text-sm">
      {/* the name keeps a width to be read in: what doesn't fit beside it goes below */}
      <span className="flex min-w-0 flex-1 basis-40">
        <TaskName info={info ?? { id: w.id, base: w.name, color: w.color }} onOpen={onOpen && (() => onOpen(w.id))} />
      </span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
      {children && <span className="flex gap-0.5">{children}</span>}
    </div>
  );
}
