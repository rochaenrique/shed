"use client";

import type { ReactNode } from "react";
import { generatedWork } from "@/core/generate";
import { shownTag, splitGenName } from "@/core/gen-name";
import { todayISO } from "@/core/dates";
import { PATH_SEP, pathText, projectPath } from "@/core/task-path";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { cn } from "@/lib/utils";

/**
 * How a task is shown anywhere in the app: its color, its project (a chip),
 * its name, and for a generated one (a repeat's occurrence, a task an event
 * makes) the date it is for (↻ chip). A part of a generated group (a repeat's
 * "Session") takes its group's name and date: "TSO · Session ↻ W50".
 */
export interface TaskInfo {
  id: string;
  /** the name without the ↻ date */
  base: string;
  /** the ↻ date it's for, when generated */
  tag?: string;
  color: string;
  /** where it is, as the chip says it: its project, then the groups down to its own (`SO › Section 5 › Problems`, the middle cut when long) */
  project?: string;
  /** the same path, whole, in the chip's tooltip */
  path?: string[];
  /** it has notes or a link ("notes and a link") */
  more?: string;
}

/** A lookup of tasks as shown, generated ones included. Build it once per render. */
export function taskInfoLookup(inputs: PlanInput, sched?: Schedule | null): (id: string, fallbackName?: string) => TaskInfo {
  const all = [...inputs.work, ...generatedWork(inputs)];
  const byId = new Map<string, Work>(all.map((w) => [w.id, w]));
  const buckets = new Map((sched?.buckets ?? []).map((b) => [b.id, b]));
  return (id, fallbackName) => {
    const w = byId.get(id);
    const b = buckets.get(id);
    const name = w?.name ?? b?.name ?? fallbackName ?? id;
    const path = projectPath(all, id, byId);
    const project = path[0];
    const own = splitGenName(name);
    let base = own?.base ?? name;
    let tag = own?.tag;
    // a part of a generated group: the group gives the date (and its name, unless it's the project)
    if (!own)
      for (let x = w?.parent ? byId.get(w.parent) : undefined; x; x = x.parent ? byId.get(x.parent) : undefined) {
        const g = splitGenName(x.name);
        if (!g) continue;
        tag = g.tag;
        if (g.base !== project) base = `${g.base} · ${base}`;
        break;
      }
    // a project chip that only repeats the name ("Shave" in project Shave) says nothing
    const chip = project && !(path.length === 1 && project.toLowerCase() === base.toLowerCase()) ? pathText(path) : undefined;
    const more = [w?.notes && "notes", w?.link && "a link"].filter(Boolean).join(" and ");
    return { id, base, tag, color: b?.color ?? w?.color ?? "#888888", ...(chip && { project: chip, path }), ...(more && { more }) };
  };
}

/** A quiet mark on a task with more to it: notes or a link. */
export function MoreMark({ what }: { what: string }) {
  return (
    <span className="shrink-0 text-[10px] leading-none tracking-tighter text-muted-foreground/70" title={`Has ${what}`} aria-label={`Has ${what}`} role="img">
      •••
    </span>
  );
}

/** The ↻ date chip of a generated task. */
export function GenTag({ tag, title = "Made again each time: this one is for this date" }: { tag?: string; title?: string }) {
  // a week shows as how far from this one ("next week"); the tag itself in the tooltip
  const shown = tag ? shownTag(tag, todayISO()) : tag;
  return (
    <span title={shown !== tag ? `${title} (${tag})` : title} className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-500/10 px-1 text-[11px] font-normal text-sky-300">
      <span aria-hidden>↻</span>
      {shown && <span className="tabular-nums">{shown}</span>}
    </span>
  );
}

/**
 * The project chip in front of a task's name: its project, or with `path` the whole way there (`SO › Section 5 › Problems`,
 * core/task-path.ts), cut in the middle when long, the full path in the tooltip.
 */
export function ProjectChip({ name, path }: { name?: string; path?: string[] }) {
  const full = path?.length ? path.join(PATH_SEP) : (name ?? "");
  return (
    <span className="max-w-full shrink-0 truncate rounded bg-muted px-1 py-px text-[10px] font-medium text-muted-foreground" title={full}>
      {path?.length ? pathText(path) : full}
    </span>
  );
}

/**
 * A task's name as shown everywhere: dot, project, name, ↻ date. With
 * `onOpen` the name opens the task panel. `chip` replaces the ↻ date chip
 * (the agenda's opens where it came from).
 */
export function TaskName({
  info,
  onOpen,
  className,
  dot = true,
  done,
  struck,
  chip,
  after,
}: {
  info: TaskInfo;
  onOpen?: () => void;
  className?: string;
  dot?: boolean;
  /** finished: muted */
  done?: boolean;
  /** skipped: struck through */
  struck?: boolean;
  chip?: ReactNode;
  /** marks after the name (set time, overlaps…) */
  after?: ReactNode;
}) {
  const name = (
    <>
      {info.project && <ProjectChip name={info.project} path={info.path} />}
      <span className={cn("min-w-0 break-words", struck && "line-through")}>{info.base}</span>
    </>
  );
  return (
    // wraps rather than squeezing the name: what comes after it moves down a line when the row is narrow
    <span className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5", done && "text-muted-foreground", className)}>
      {dot && <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: info.color }} />}
      {onOpen ? (
        <button type="button" onClick={onOpen} title="Open the task" className="flex min-w-0 items-center gap-1.5 text-left underline-offset-2 hover:underline">
          {name}
        </button>
      ) : (
        <span className="flex min-w-0 items-center gap-1.5">{name}</span>
      )}
      {info.more && <MoreMark what={info.more} />}
      {chip ?? (info.tag !== undefined && <GenTag tag={info.tag} />)}
      {after}
    </span>
  );
}
