"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { rangeLabel, toClock } from "@/core/events";
import { eventCategories, findEvents, inDays, type EventFilter, type EventPlan, type Hit } from "@/core/event-query";
import { isProject } from "@/core/projects";
import { cn } from "@/lib/utils";
import { KeyHints } from "./key-hints";
import { listAction, listStep } from "@/logic/lister";

/** The date filter's choices: the same days the words "this week", "next month"… give. */
const WHEN = [
  { key: "", label: "From today" },
  { key: "this week", label: "This week" },
  { key: "next week", label: "Next week" },
  { key: "this month", label: "This month" },
  { key: "next month", label: "Next month" },
  { key: "past", label: "Past" },
  { key: "all", label: "All dates" },
];

function whenFilter(key: string, today: ISODate): { words: string; filter: EventFilter; limit: number } {
  if (key === "past") return { words: "", filter: { from: "1900-01-01", to: addDays(today, -1) }, limit: 1000 };
  if (key === "all") return { words: "", filter: { from: "1900-01-01" }, limit: 1000 };
  return { words: key, filter: {}, limit: 200 };
}

/** The row's day, time and what's worth saying about it. */
export function hitMeta(h: Hit, today: ISODate): string {
  const time = h.start === undefined ? "" : h.end === undefined ? toClock(h.start) : rangeLabel(h.start, h.end);
  return [`${WEEKDAY_SHORT[weekdayIndex(h.date)]} ${formatShort(h.date)}${h.date.slice(0, 4) !== today.slice(0, 4) ? ` ${h.date.slice(0, 4)}` : ""}`, time, h.category, h.project?.name, inDays(h.date, today), h.note]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The lister of events and markers: the search's language in a box (core/event-query.ts), with filters by
 * category, project and date beside it. Opened from a date field ("Browse…": the pick is what the date follows)
 * and from the palette (the pick opens). Same moving keys as every list; Tab reaches the filters.
 */
export function EventLister({
  open,
  onOpenChange,
  plan,
  today,
  initialQuery = "",
  title = "Events and markers",
  picking = false,
  onPick,
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  plan: EventPlan;
  today: ISODate;
  initialQuery?: string;
  title?: string;
  /** the pick becomes a date: what doesn't happen can't be picked */
  picking?: boolean;
  onPick: (h: Hit) => void;
  /** where the keys go when it closes (else: where they were) */
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent finalFocus={finalFocus} className="top-[8vh] max-h-[84vh] translate-y-0 content-start sm:max-w-2xl">
          <ListerBody plan={plan} today={today} initialQuery={initialQuery} title={title} picking={picking} onPick={onPick} />
        </DialogContent>
      )}
    </Dialog>
  );
}

/** Mounted with the dialog: every opening is a fresh search. */
function ListerBody({ plan, today, initialQuery, title, picking, onPick }: { plan: EventPlan; today: ISODate; initialQuery: string; title: string; picking: boolean; onPick: (h: Hit) => void }) {
  const [q, setQ] = useState(initialQuery);
  const [category, setCategory] = useState("");
  const [project, setProject] = useState("");
  const [when, setWhen] = useState("");
  const [active, setActive] = useState(0);
  const [said, setSaid] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const byKey = useRef(false);
  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const w = whenFilter(when, today);
  const { query, hits, more } = findEvents(`${q} ${w.words}`, plan, today, { limit: w.limit, filter: { ...w.filter, ...(category && { category }), ...(project && { projectId: project }) } });
  const at = Math.max(0, Math.min(active, hits.length - 1));
  const projects = plan.work.filter((x) => isProject(plan.work, x));
  const pick = (h: Hit | undefined) => {
    if (!h) return;
    if (picking && h.off) return setSaid(`${h.title} doesn't happen on ${formatShort(h.date)} (${h.note}).`);
    onPick(h);
  };
  const reset = () => {
    setActive(0);
    setSaid(null);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const key = listAction(e);
    const step = listStep(key, at, hits.length);
    if (step !== null) {
      e.preventDefault();
      byKey.current = true;
      setActive(step);
    } else if (key === "list-open") {
      e.preventDefault();
      pick(hits[at]);
    }
  };
  const select = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs";
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">Search events and markers: a category, first or next, a month or a week, after or before something. Enter picks the row.</DialogDescription>
      </DialogHeader>
      <Input
        autoFocus
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          reset();
        }}
        onKeyDown={onKeyDown}
        placeholder="first exam · exams in january · before the trip · #SO"
        aria-label="Search events and markers"
        className="h-9"
      />
      <div className="flex flex-wrap gap-1.5">
        <select aria-label="Category" className={select} value={category} onChange={(e) => (setCategory(e.target.value), reset())}>
          <option value="">All categories</option>
          {eventCategories(plan).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select aria-label="Project" className={select} value={project} onChange={(e) => (setProject(e.target.value), reset())}>
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="Dates" className={select} value={when} onChange={(e) => (setWhen(e.target.value), reset())}>
          {WHEN.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </select>
      </div>
      {(query.chips.length > 0 || query.error) && (
        <div className="-mt-2 flex flex-wrap items-center gap-1 text-[11px]" aria-label="How the search was read">
          {query.chips
            .filter((c) => !c.text)
            .map((c, i) => (
              <span key={i} className={cn("rounded bg-sky-500/10 px-1.5 py-px text-sky-300", c.neg && "line-through decoration-red-400/70")}>
                {c.label}
              </span>
            ))}
          {query.error && <span className="text-red-300">{query.error}</span>}
          {!query.applies && <span className="text-muted-foreground">Words like “overdue” or “due” are for tasks: no event matches them.</span>}
        </div>
      )}
      <ul ref={listRef} role="listbox" aria-label="Events and markers" className="-mx-1 flex max-h-[50vh] flex-col gap-1 overflow-y-auto px-1">
        {hits.map((h, i) => (
          <li
            key={h.key}
            role="option"
            aria-selected={i === at}
            data-active={i === at}
            onMouseEnter={() => ((byKey.current = false), setActive(i))}
            className={cn("rounded-md border", i === at ? "border-foreground/40 bg-muted/40" : "border-border/60")}
          >
            <button type="button" tabIndex={-1} onClick={() => pick(h)} className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1.5 text-left text-sm">
              {h.project && <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: h.project.color }} />}
              <span className={cn("min-w-40 flex-1 break-words", h.off && "text-muted-foreground line-through")}>
                {h.title}
                {h.kind === "marker" && <span className="ml-1.5 text-[10px] text-muted-foreground">marker</span>}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">{hitMeta(h, today)}</span>
            </button>
          </li>
        ))}
        {hits.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No events or markers here.</li>}
      </ul>
      {more && <p className="text-[11px] text-muted-foreground">The first {hits.length} are shown: narrow the search for the rest.</p>}
      {said && (
        <p className="text-xs text-amber-200" role="status">
          {said}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
        <KeyHints
          hints={[
            { ids: ["list-up", "list-down"], label: "move" },
            { ids: ["list-open"], label: picking ? "follow this date" : "open" },
          ]}
        />
        <span>Tab: filters · Esc closes</span>
      </div>
    </>
  );
}
