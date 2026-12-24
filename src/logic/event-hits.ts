import { formatShort, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { inDays, type Hit } from "@/core/event-query";
import { rangeLabel, toClock } from "@/core/events";

/** What a search of events and markers found (core/event-query.ts), as its rows say it. */

/** The row's day, time and what's worth saying about it. */
export function hitMeta(h: Hit, today: ISODate): string {
  const time = h.start === undefined ? "" : h.end === undefined ? toClock(h.start) : rangeLabel(h.start, h.end);
  return [`${WEEKDAY_SHORT[weekdayIndex(h.date)]} ${formatShort(h.date)}${h.date.slice(0, 4) !== today.slice(0, 4) ? ` ${h.date.slice(0, 4)}` : ""}`, time, h.category, h.project?.name, inDays(h.date, today), h.note]
    .filter(Boolean)
    .join(" · ");
}
