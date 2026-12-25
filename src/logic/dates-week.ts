import { addDays, type ISODate } from "@/core/dates";
import { dayRule } from "@/core/color-rules";
import { changeNote, isTail, layDay, occurrenceLabel, startLabel, toClock, workingLabel, type Occurrence } from "@/core/events";
import type { CalendarEvent, ColorRule, Marker, PlanInput } from "@/core/schema";
import { occurrenceColor } from "./calendar";
import { eventShown } from "./routine-filter";

/** One real week of the Calendar at clock times (dates-week.tsx draws it): the routine as it falls on those dates. */

const MORNING = 6 * 60;

interface Laid {
  eventId: string;
  title: string;
  /** minutes since midnight */
  start: number;
  end: number;
  /** its time, what it follows, what was changed, and what it overlaps */
  about: string;
}
/** An event's own part of its block. */
export interface DatesEvent {
  color: string;
  /** when it starts: "22:00", "until 05:00" */
  at: string;
  /** what a search can find it by, besides its title */
  words: (string | null | undefined)[];
  cancelled: boolean;
  /** it only marks a time */
  marker: boolean;
  /** a routine: flexible, or one that follows others (a shower after a ride) */
  flex: boolean;
  /** a routine that sits over a fixed event, which has to stay readable */
  over: boolean;
  /** "↳ " it follows an event, "~ " it follows others but none that day */
  follows: string;
  /** not at its usual time */
  shifted: boolean;
  /** nowhere to go: it overlaps something */
  stuck: boolean;
  /** changed this day: "moved", "replaced" */
  change?: string;
  /** "working 30m": you work during it */
  working: string | null;
}
/** An event, or a commute between two places. */
export type DatesBlock = Laid & ({ event: DatesEvent; commute?: undefined } | { commute: { from: string; to: string }; event?: undefined });
export interface DatesDay {
  date: ISODate;
  inPlan: boolean;
  holiday?: PlanInput["holidays"][number];
  markers: Marker[];
  /** its colour rule, when one matches something on it */
  tint?: ColorRule;
  /** an event across days ends in the small hours (a night flight landing at 05:00) */
  smallHours: boolean;
  blocks: DatesBlock[];
}

export function datesWeek(inputs: PlanInput, week: ISODate, hidden: ReadonlySet<string>): DatesDay[] {
  const evOf = new Map(inputs.events.map((e) => [e.id, e]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(week, i);
    const d = layDay(inputs, date);
    const markers = inputs.markers.filter((m) => m.date === date);
    return {
      date,
      inPlan: date >= inputs.horizon.start && date <= inputs.horizon.end,
      holiday: inputs.holidays.find((h) => date >= h.from && date <= h.to),
      markers,
      tint: dayRule(inputs.colorRules, [...d.all.filter((o) => !o.cancelled).map((o) => ({ ...o, kind: evOf.get(o.eventId)?.kind })), ...markers]),
      smallHours: d.all.some((o) => isTail(o) && o.start < MORNING),
      blocks: [...d.all, ...d.commutes].filter((o) => o.commute || (evOf.get(o.eventId) ? eventShown(hidden, evOf.get(o.eventId)!, inputs.work) : true)).map((o) => blockOf(inputs, evOf, d.all, o)),
    };
  });
}

type LaidOut = Occurrence & { cancelled?: "change" | "holiday" };
const isFlex = (e: CalendarEvent | undefined) => !!e?.flex || !!e?.follows;

function blockOf(inputs: PlanInput, evOf: Map<string, CalendarEvent>, all: LaidOut[], o: LaidOut): DatesBlock {
  const { eventId, title, start, end } = o;
  if (o.commute) return { eventId, title, start, end, about: `${title} ${toClock(start)}–${toClock(end)}`, commute: { from: o.commute.from, to: o.commute.to } };
  const ev = evOf.get(eventId);
  const project = ev?.project ?? null;
  const note = changeNote(inputs.events, o);
  const working = workingLabel(o);
  const flex = isFlex(ev);
  return {
    eventId,
    title,
    start,
    end,
    about: `${title} ${occurrenceLabel(o)}${o.followsTitle ? ` · after ${o.followsTitle}` : ""}${o.shift ? ` (usually ${toClock(start - o.shift)})` : ""}${o.away ? ` · not at ${o.away}` : ""}${o.stuck ? ` · overlaps ${o.stuck}` : ""}${note ? ` · ${note.detail}` : ""}${working ? ` · ${working}` : ""}`,
    event: {
      color: occurrenceColor(inputs, { title, category: o.category, kind: ev?.kind, project }),
      at: startLabel(o),
      words: [o.category, ev?.kind, ev?.place, project],
      cancelled: !!o.cancelled,
      marker: !!ev?.marker,
      flex,
      // like the Routine grid: a routine moves aside only when it sits over a fixed event, so that one stays readable
      over: flex && all.some((x) => x !== o && !x.cancelled && !isFlex(evOf.get(x.eventId)) && x.start < end && x.end > start),
      follows: o.followsTitle ? "↳ " : ev?.follows ? "~ " : "",
      shifted: !!o.shift,
      stuck: !!o.stuck,
      ...(note && { change: note.tag }),
      working,
    },
  };
}
