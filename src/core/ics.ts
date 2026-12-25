import { addDays, dateRange, todayISO, type ISODate } from "./dates";
import { isTail, occurrencesOn, toClock } from "./events";
import { viewLog, type LogEntry } from "./log";
import type { Schedule } from "./schedule";
import { taskLabel } from "./projects";
import type { PlanInput } from "./schema";

/**
 * Calendar export (TODO 13, R4.5): an .ics file for a dedicated calendar, so
 * the phone's calendar shows the plan. One way only; no API, no OAuth.
 *
 * - Events: one VEVENT per occurrence (after one-off changes and holidays).
 * - Planned blocks: the accepted plan where there is one (that's what the user
 *   agreed to), else the current schedule.
 * - Markers: all-day events; reminders become alarms on them.
 * - Stable UIDs (`work|date|n`, `event|date`, `marker`), so importing a newer
 *   file into the same calendar updates instead of duplicating, where the
 *   calendar app supports it.
 * - Times are floating (no time zone): the calendar reads them in its own zone.
 *
 * Some calendar apps (Google Calendar among them, reportedly) ignore alarms in
 * imported files; set a default notification on the dedicated calendar too.
 */
export interface IcsOptions {
  events: boolean;
  blocks: boolean;
  markers: boolean;
  /** minutes before each planned block and event; null = no alarm */
  alarmMinutes: number | null;
  /** only from this date on (default: the plan start) */
  from?: ISODate;
  /** only up to this date (default: the plan end; a rolling end: the next three months, `icsUntil`) */
  to?: ISODate;
  /** fixed timestamp for DTSTAMP (tests) */
  now?: Date;
}

export const DEFAULT_ICS: IcsOptions = { events: true, blocks: true, markers: true, alarmMinutes: 10 };

/** A rolling end is two years out: its export goes this many days past today. */
export const ROLLING_ICS_DAYS = 91;

/** The last day exported: three months on for a rolling end, else the plan's. */
export function icsUntil(input: PlanInput, today: ISODate): ISODate {
  const near = addDays(today > input.horizon.start ? today : input.horizon.start, ROLLING_ICS_DAYS);
  return input.horizon.rolling && near < input.horizon.end ? near : input.horizon.end;
}

export function planToIcs(input: PlanInput, sched: Schedule | null, log: LogEntry[], opts: IcsOptions = DEFAULT_ICS): string {
  const from = opts.from ?? input.horizon.start;
  const to = opts.to ?? icsUntil(input, todayISO(opts.now));
  // days lived in another zone (TODO 30): their times are written with TZID
  const zoneOf = new Map((sched?.days ?? []).flatMap((d) => (d.tz ? [[d.date, d.tz] as const] : [])));
  const at = (date: ISODate, minutes: number, key: "DTSTART" | "DTEND") => {
    const tz = zoneOf.get(date);
    return tz ? `${key};TZID=${tz}:${local(date, minutes)}` : `${key}:${local(date, minutes)}`;
  };
  const stamp = stampOf(opts.now ?? new Date());
  const out: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//shed//time allocation planner//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(`shed · ${input.name}`)}`];
  const alarm = (minutes: number | null, text: string) =>
    minutes === null ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(text)}`, `TRIGGER:-PT${minutes}M`, "END:VALARM"];

  if (opts.events)
    for (const date of dateRange(from, to))
      for (const e of occurrencesOn(input, date)) {
        // an event across days is one, from its first day to its last; one already going on the first day exported too
        if (isTail(e) && date !== from) continue;
        const starts = e.span?.date ?? date;
        out.push(
          "BEGIN:VEVENT",
          `UID:${uid("event", e.eventId, starts)}`,
          `DTSTAMP:${stamp}`,
          at(starts, e.span?.start ?? e.start, "DTSTART"),
          at(e.span?.endDate ?? date, e.span?.end ?? e.end, "DTEND"),
          `SUMMARY:${esc(e.title)}`,
          ...(e.category ? [`CATEGORIES:${esc(e.category)}`] : []),
          ...alarm(opts.alarmMinutes, e.title),
          "END:VEVENT",
        );
      }

  if (opts.blocks) {
    // named with their project, "IRM · Prep Thu 3 Dec" (TODO 26)
    const names = new Map((sched?.buckets ?? []).map((b) => [b.id, b.label]));
    for (const w of input.work) if (!names.has(w.id)) names.set(w.id, taskLabel(input.work, w.id));
    const accepted = viewLog(log).accepted;
    // accepted blocks for the days the accepted plan covers, the schedule for the rest
    const blocks: { workId: string; date: ISODate; start: number; hours: number }[] = [];
    const acceptedDays = new Set<string>();
    for (const a of accepted?.alloc ?? []) {
      if (a.date < from || a.date > to || !a.start) continue;
      acceptedDays.add(a.date);
      blocks.push({ workId: a.workId, date: a.date, start: Number(a.start.slice(0, 2)) * 60 + Number(a.start.slice(3)), hours: a.hours });
    }
    for (const d of sched?.days ?? []) {
      if (d.date < from || d.date > to || acceptedDays.has(d.date)) continue;
      for (const s of d.sessions) blocks.push({ workId: sched!.buckets[s.bucketIndex].id, date: d.date, start: Math.round(s.start * 60), hours: s.duration });
    }
    const n = new Map<string, number>();
    for (const b of blocks.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.start - y.start))) {
      const k = `${b.workId}|${b.date}`;
      const i = n.get(k) ?? 0;
      n.set(k, i + 1);
      const name = names.get(b.workId) ?? b.workId;
      out.push(
        "BEGIN:VEVENT",
        `UID:${uid("block", b.workId, b.date, String(i))}`,
        `DTSTAMP:${stamp}`,
        at(b.date, b.start, "DTSTART"),
        at(b.date, b.start + Math.round(b.hours * 60), "DTEND"),
        `SUMMARY:${esc(name)}`,
        "CATEGORIES:shed",
        "TRANSP:OPAQUE",
        ...alarm(opts.alarmMinutes, name),
        "END:VEVENT",
      );
    }
  }

  if (opts.markers)
    for (const m of input.markers) {
      // (markers are few and set by hand: all of them, however far)
      if (m.date < from) continue;
      const offsets = input.reminders.filter((r) => r.on === m.id).flatMap((r) => r.offsets);
      out.push(
        "BEGIN:VEVENT",
        `UID:${uid("marker", m.id)}`,
        `DTSTAMP:${stamp}`,
        ...(m.time ? [`DTSTART:${local(m.date, toMin(m.time))}`, `DTEND:${local(m.date, toMin(m.time) + 30)}`] : [`DTSTART;VALUE=DATE:${m.date.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${addDays(m.date, 1).replaceAll("-", "")}`]),
        `SUMMARY:${esc(m.kind === "other" ? m.title : `${m.kind}: ${m.title}`)}`,
        "TRANSP:TRANSPARENT",
        // reminders become alarms: days before, at 09:00 for all-day markers
        ...offsets.flatMap((d) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(m.title)}`, `TRIGGER:${m.time ? `-P${d}D` : d === 0 ? "PT9H" : `-P${d - 1}DT15H`}`, "END:VALARM"]),
        "END:VEVENT",
      );
    }

  out.push("END:VCALENDAR");
  return out.map(fold).join("\r\n") + "\r\n";
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** 20261207T093000 (floating local time); 24:00 becomes the next day's 00:00 */
function local(date: ISODate, minutes: number): string {
  const d = minutes >= 24 * 60 ? addDays(date, 1) : date;
  return `${d.replaceAll("-", "")}T${toClock(minutes % (24 * 60)).replace(":", "")}00`;
}

function stampOf(t: Date): string {
  return t.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const uid = (...parts: string[]) => `${parts.map((p) => p.replace(/[^\w.-]/g, "_")).join("-")}@shed`;

/** RFC 5545 text escaping */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 octets are folded (continuation lines start with a space). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += n;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}
