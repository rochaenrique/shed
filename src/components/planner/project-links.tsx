"use client";

import { CalendarClock, Flag, GraduationCap } from "lucide-react";
import { formatShort } from "@/core/dates";
import type { Exam, ProjectLinks } from "@/core/project-link";
import { countdownText, examText } from "@/logic/labels";

/**
 * What belongs to a project besides its tasks (core/project-link.ts): its next exam on top with the countdown,
 * then its events, markers and reminders, soonest first. A line with a date opens that day when `onShowDay` is given.
 */
export function ProjectLinksLines({ links, exam, today, depth = 1, onShowDay }: { links: ProjectLinks; exam: Exam | null; today: string; depth?: number; onShowDay?: (date: string) => void }) {
  const row = "flex items-center gap-1.5 py-0.5 pr-1 text-left text-xs text-muted-foreground";
  const go = (date: string | null) => (onShowDay && date ? () => onShowDay(date) : undefined);
  const line = (key: string, icon: React.ReactNode, title: string, date: string | null, note?: string) => {
    const body = (
      <>
        {icon}
        <span className="min-w-0 flex-1 truncate">
          {title}
          {note ? <span className="ml-1 opacity-70">{note}</span> : null}
        </span>
        {date && (
          <span className="shrink-0 tabular-nums">
            {formatShort(date)} · {countdownText(date, today)}
          </span>
        )}
      </>
    );
    const open = go(date);
    return open ? (
      <button key={key} type="button" onClick={open} style={{ paddingLeft: depth * 16 + 4 }} className={`${row} w-full rounded-md hover:bg-muted/40 hover:text-foreground`} title="Show this day">
        {body}
      </button>
    ) : (
      <div key={key} style={{ paddingLeft: depth * 16 + 4 }} className={row}>
        {body}
      </div>
    );
  };
  return (
    <div data-testid="project-links" aria-label="Events, markers and reminders of this project">
      {exam && (
        <div style={{ paddingLeft: depth * 16 + 4 }} className="flex items-center gap-1.5 py-0.5 pr-1 text-xs font-medium text-foreground" title="The project's next exam">
          <GraduationCap className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{examText(exam, today)}</span>
        </div>
      )}
      {links.events.map(({ event: e, date }) => line(`e${e.id}`, <CalendarClock className="size-3.5 shrink-0" />, e.title, date, e.category || undefined))}
      {links.markers.map((m) => line(`m${m.id}`, <Flag className="size-3.5 shrink-0" />, m.title, m.date, m.kind !== "other" ? m.kind : undefined))}
      {links.reminders.map(({ reminder: r, target }) => line(`r${r.id}`, <Flag className="size-3.5 shrink-0 opacity-60" />, `Reminder: ${target.title}`, target.date, r.offsets.map((o) => `${o}d`).join(", ")))}
    </div>
  );
}
