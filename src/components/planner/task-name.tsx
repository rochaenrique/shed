"use client";

import type { ReactNode } from "react";
import { todayISO } from "@/core/dates";
import { cn } from "@/lib/utils";
import { PATH_SEP, pathText, shownTag } from "@/logic/labels";
import type { TaskInfo } from "@/logic/task-info";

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
