import { addDays, daysBetweenInclusive, formatShort, inRange, isDate, todayISO, weekdayIndex, type ISODate } from "./dates";
import { refDate, resolveDateRefs } from "./date-ref";
import { parseClockTime, parseWeekdays } from "./events-text";
import type { ChecklistItem, Marker, PlanInput, Reminder, Work } from "./schema";
import { idTag, readName, splitIdTag, writeName } from "./text-ids";
import { projectTag, splitTag, type FindProject } from "./project-tag";
import { formatHours, parseHours, type ParseResult } from "./text-format";

/**
 * Markers, reminders and the daily checklist (TODO R4.1, P3): things to see
 * and tick off, never planned as work. Only the checklist touches capacity
 * (its minutes come off each day it applies).
 *
 * Markers, one per line:            2026-12-12 deadline: Prac Ágiles due
 *                                   2026-12-15 14:00 exam: Calculus II
 * Reminders (a marker or a task):   Prac Ágiles due: 14d, 2d, 0d
 * Checklist:                        Contar calorías 5m daily
 *                                   Aligner 2m Mon-Fri, 2026-12-01..2026-12-20
 */

const KINDS = ["deadline", "holiday", "exam", "other"] as const;

// ───────────── markers ─────────────

/** A title that starts like a kind or a time says "other:" first, or it would be read as one. */
const READS_AS_MORE = /^(?:(?:deadline|holiday|exam|other)\s*:|\d{1,2}:\d{2}\s)/i;

/** `work`: the plan's, to write each marker's project (`#SO`, project-tag.ts); without it the link isn't written. */
export function markersToText(markers: Marker[], work?: Work[]): string {
  // a date that follows a marker names it: one it can't name (no title, two of one) is found by its id
  const count = countBy(markers.map((m) => sameTitle(m.title)));
  const byId = (m: Marker) => !m.title.trim() || /(^|\s)#(?=\s|$)/.test(m.title) || count.get(sameTitle(m.title))! > 1;
  const title = (m: Marker) => writeName(m.title, (t) => t.includes("#") || !!splitIdTag(t).id) + projectTag(work, m.projectId) + (byId(m) ? idTag(m.id) : "");
  return [...markers]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((m) => `${m.date}${m.time ? ` ${m.time}` : ""} ${m.kind !== "other" || READS_AS_MORE.test(m.title) ? `${m.kind}: ` : ""}${title(m)}`)
    .join("\n");
}

/** Ids are kept by title, so reordering or redating keeps links and reminders. */
export function parseMarkersText(text: string, existing: Marker[], newId: () => string, find?: FindProject): ParseResult<Marker[]> {
  const errors: string[] = [];
  const out: Marker[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const m = t.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?\s+(.+)$/);
    if (!m || !isDate(m[1])) return void errors.push(`${at}: expected "2026-12-12 deadline: Prac due" (kind and time optional).`);
    const time = m[2] ? parseClockTime(m[2]) : undefined;
    if (time === null) return void errors.push(`${at}: can't read "${m[2]}" as a time.`);
    const k = m[3].match(/^(deadline|holiday|exam|other)\s*:\s*(.+)$/i);
    const kind = (k ? k[1].toLowerCase() : "other") as Marker["kind"];
    const tagged = splitIdTag((k ? k[2] : m[3]).trim());
    const { title: raw, projectId } = splitTag(tagged.text, find);
    const title = readName(raw);
    // two of one name are told apart by their ids
    if (out.some((x) => (tagged.id ? x.id === tagged.id : x.title === title))) return void errors.push(tagged.id ? `${at}: the id "${tagged.id}" is used twice.` : `${at}: another marker is called "${title}".`);
    const prev = existing.find((x) => x.title === title);
    out.push({ id: tagged.id ?? prev?.id ?? newId(), date: m[1], title, kind, ...(time && { time }), ...(projectId && { projectId }) });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

// ───────────── reminders ─────────────

/** The date a reminder counts back from: a marker's date or a task's deadline. */
export function reminderTarget(input: Pick<PlanInput, "markers" | "work">, on: string): { title: string; date: ISODate } | null {
  const m = input.markers.find((x) => x.id === on);
  if (m) return { title: m.title, date: m.date };
  const w = input.work.find((x) => x.id === on);
  const d = w && deadlineOf(input, w);
  return w && d ? { title: w.name, date: d } : null;
}

const offsetText = (d: number) => (d === 0 ? "0d" : d % 7 === 0 ? `${d / 7}w` : `${d}d`);

export function remindersToText(reminders: Reminder[], input: Pick<PlanInput, "markers" | "work">): string {
  return reminders.map((r) => `${refName(input, r.on)}: ${[...r.offsets].sort((a, b) => b - a).map(offsetText).join(", ")}${projectTag(input.work, r.projectId)}`).join("\n");
}

const sameTitle = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();
const countBy = (xs: string[]) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());

/** What a reminder is on, by name; by id ("marker@…", "task@…") when the name is empty or another thing's too. */
function refName(input: Pick<PlanInput, "markers" | "work">, id: string): string {
  const m = input.markers.find((x) => x.id === id);
  const w = m ? undefined : input.work.find((x) => x.id === id);
  const name = m?.title ?? w?.name;
  if (name === undefined) return id;
  const first = input.markers.find((x) => x.title === name) ?? input.work.find((x) => x.name === name);
  return name && name === name.trim() && first === (m ?? w) ? name : `${m ? "marker" : "task"}@${id}`;
}

export function parseRemindersText(text: string, existing: Reminder[], input: Pick<PlanInput, "markers" | "work">, newId: () => string, find?: FindProject): ParseResult<Reminder[]> {
  const errors: string[] = [];
  const out: Reminder[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const m = t.match(/^(.+):\s*(.+)$/);
    if (!m) return void errors.push(`${at}: expected "Prac Ágiles due: 14d, 2d, 0d".`);
    const name = m[1].trim();
    const byId = name.match(/^(marker|task)@(\S+)$/);
    const target = (byId && (byId[1] === "marker" ? input.markers : input.work).find((x) => x.id === byId[2])?.id) ?? input.markers.find((x) => x.title === name)?.id ?? input.work.find((x) => x.name === name)?.id;
    if (!target) return void errors.push(`${at}: no marker or task called "${name}".`);
    const offsets: number[] = [];
    // "14d, 2d #SO": the project the reminder belongs to
    const { title: when, projectId } = splitTag(m[2].trim(), find);
    for (const raw of when.split(/\s*,\s*/)) {
      const o = raw.trim().toLowerCase().match(/^(\d+)\s*(d|days?|w|weeks?)?$|^(same day|on the day)$/);
      if (!o) return void errors.push(`${at}: "${raw}" should look like 14d, 2w or 0d.`);
      offsets.push(o[3] ? 0 : Number(o[1]) * (o[2]?.startsWith("w") ? 7 : 1));
    }
    // two reminders of one thing are two: each takes one of the old ids
    const prev = existing.find((x) => x.on === target && !out.some((o) => o.id === x.id));
    out.push({ id: prev?.id ?? newId(), on: target, offsets: [...new Set(offsets)].sort((a, b) => b - a), ...(projectId && { projectId }) });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

export interface Nudge {
  /** stable id for ticking: `${reminderId}@${offset}` */
  ref: string;
  /** the day it shows up */
  date: ISODate;
  /** the marker or deadline it points at */
  target: { title: string; date: ISODate };
  daysBefore: number;
  text: string;
}

/**
 * Nudges for `date`: the ones due that day, plus earlier ones not ticked yet
 * whose target hasn't passed (they stay in Today until ticked).
 */
export function nudgesFor(input: Pick<PlanInput, "markers" | "work" | "reminders">, date: ISODate, ticked: (ref: string, date: ISODate) => boolean): Nudge[] {
  const out: Nudge[] = [];
  for (const r of input.reminders) {
    const target = reminderTarget(input, r.on);
    if (!target) continue;
    for (const off of r.offsets) {
      const day = addDays(target.date, -off);
      const ref = `${r.id}@${off}`;
      if (day > date || target.date < date || ticked(ref, day)) continue;
      // an older nudge is superseded by a newer one for the same target
      if (r.offsets.some((o) => o < off && addDays(target.date, -o) <= date)) continue;
      // counted from the day shown, so a nudge left unticked stays right
      const left = daysBetweenInclusive(date, target.date) - 1;
      out.push({ ref, date: day, target, daysBefore: off, text: left === 0 ? `${target.title} is today` : `${target.title} in ${left === 1 ? "1 day" : `${left} days`} (${formatShort(target.date)})` });
    }
  }
  return out.sort((a, b) => (a.target.date < b.target.date ? -1 : 1));
}

// ───────────── checklist ─────────────

export function checklistOn(list: ChecklistItem[], date: ISODate): ChecklistItem[] {
  return list.filter((c) => c.weekdays.includes(weekdayIndex(date)) && inRange(date, c.from ?? "0000-01-01", c.to ?? "9999-12-31"));
}

export function checklistMinutes(list: ChecklistItem[], date: ISODate): number {
  return checklistOn(list, date).reduce((s, c) => s + c.minutes, 0);
}

function weekdaysText(ds: number[]): string {
  const s = [...ds].sort().join(",");
  if (s === "0,1,2,3,4,5,6") return "daily";
  if (s === "0,1,2,3,4") return "Mon-Fri";
  return ds.map((d) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]).join(" ");
}

export function checklistToText(list: ChecklistItem[]): string {
  return list.map((c) => `${c.title} ${formatHours(c.minutes / 60)} ${weekdaysText(c.weekdays)}${c.from || c.to ? `, ${c.from ?? ""}..${c.to ?? ""}` : ""}`).join("\n");
}

export function parseChecklistText(text: string, existing: ChecklistItem[], newId: () => string): ParseResult<ChecklistItem[]> {
  const errors: string[] = [];
  const out: ChecklistItem[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const [head, range] = t.split(/\s*,\s*(?=\d{4}-|\.\.)/);
    const m = head.match(/^(.+?)\s+(\d+(?:h\d*|m|min)?)\s+(.+)$/i);
    if (!m) return void errors.push(`${at}: expected "Aligner 2m daily" (title, minutes, days).`);
    const h = parseHours(m[2]);
    if (h === null || h * 60 > 240) return void errors.push(`${at}: can't read "${m[2]}" as minutes (up to 4h).`);
    const wd = parseWeekdays(m[3].replace(/\s+/g, ", "));
    if (!wd) return void errors.push(`${at}: "${m[3]}" should be days like daily, Mon-Fri or Mon Wed.`);
    const c: ChecklistItem = { id: existing.find((x) => x.title === m[1].trim())?.id ?? newId(), title: m[1].trim(), minutes: Math.round(h * 60), weekdays: wd };
    if (range) {
      const r = range.match(/^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/);
      if (!r || (r[1] && !isDate(r[1])) || (r[2] && !isDate(r[2]))) return void errors.push(`${at}: dates look like 2026-12-01..2026-12-20.`);
      if (r[1]) c.from = r[1];
      if (r[2]) c.to = r[2];
    }
    out.push(c);
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

// ───────────── deadlines that follow other dates ─────────────

/**
 * A task's own deadline: the date its reference gives (a marker, an event or another task; date-ref.ts),
 * else the date it holds. One that follows a repeating event is the next one from today, as when the plan is
 * compiled, not from the plan's start. `deadlineMarker` is the older way to write a reference to a marker.
 */
export function deadlineOf(input: Pick<PlanInput, "markers"> & Partial<Pick<PlanInput, "work" | "events" | "eventChanges" | "horizon">> & { now?: { date: string } }, w: Pick<Work, "deadline" | "deadlineMarker" | "deadlineRef">): ISODate | undefined {
  if (w.deadlineRef && input.work) {
    const d = refDate({ ...input, work: input.work }, w.deadlineRef, input.now?.date ?? todayISO());
    return "date" in d ? d.date : w.deadline;
  }
  if (w.deadlineMarker) return input.markers.find((m) => m.id === w.deadlineMarker)?.date ?? w.deadline;
  return w.deadline;
}

/** The time of day a task's deadline is at (due-time.ts), read like `deadlineOf`; undefined: the whole day. */
export function deadlineTimeOf(input: Parameters<typeof deadlineOf>[0], w: Pick<Work, "deadline" | "deadlineTime" | "deadlineMarker" | "deadlineRef" | "repeat">): string | undefined {
  if (w.repeat) return undefined;
  if (w.deadlineRef && input.work) {
    const d = refDate({ ...input, work: input.work }, w.deadlineRef, input.now?.date ?? todayISO());
    return "date" in d ? d.time : w.deadlineTime;
  }
  if (w.deadlineMarker) {
    const m = input.markers.find((x) => x.id === w.deadlineMarker);
    return m ? m.time : w.deadlineTime;
  }
  return w.deadline ? w.deadlineTime : undefined;
}

/** Copies the dates references give into deadlines and starts, so everything downstream reads plain dates. */
export function resolveMarkerDeadlines<T extends Pick<PlanInput, "markers" | "work"> & Partial<Pick<PlanInput, "events" | "eventChanges" | "horizon">>>(input: T, today: ISODate = todayISO()): T {
  return resolveDateRefs(input, today).input;
}

export const MARKER_KINDS = KINDS;
