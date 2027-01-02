import { addDays, dateRange, formatShort, inRange, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { happensOn, occurrencesOn, toMinutes } from "@/core/events";
import { icsInPlan, type IcsFound } from "@/core/ics-in";
import { readIcs, type IcsProblem } from "@/core/ics-read";
import { placeOf } from "@/core/places";
import { setProjectLink } from "@/core/project-link";
import { hasRoutines, routineOn } from "@/core/routines";
import type { CalendarEvent, CapacityException, EventChange, Marker, PlanInput } from "@/core/schema";

/**
 * Another calendar's events into the plan, from its .ics file (core/ics-read.ts, core/ics-in.ts): what was found, as
 * rows to pick from, and the picked ones added as one edit. A thing keeps the id its calendar gave it, so the same file
 * read again updates what came from it and leaves what you set in shed (category, project, what it generates).
 */

/** What a row becomes. */
export type ImportAs = "event" | "marker" | "off";
export type ImportGroup = "weekly" | "once" | "days" | "cancelled" | "past" | "shed";
export interface CalendarRow {
  id: string;
  title: string;
  when: string;
  where?: string;
  category?: string;
  /** dates of it inside the plan */
  times: number;
  group: ImportGroup;
  /** `same`: the plan has one like it, not from this calendar; `there`: it came from it, and nothing changed */
  state: "new" | "changed" | "there" | "same" | "gone";
  note?: string;
  include: boolean;
  as: ImportAs;
  /** what it can become, when there is a choice */
  choice?: ImportAs[];
  found: IcsFound;
}
export interface CalendarImport {
  name?: string;
  rows: CalendarRow[];
  problems: IcsProblem[];
  /** the zones it writes times in, besides yours: what its times can be read for (a timetable of where you are going) */
  zones: string[];
}
/** For every event that is new. */
export interface ImportOptions {
  /** null: the calendar's own, where it says one */
  category: string | null;
  project: string | null;
  /** a place that isn't one of the plan's goes after the title: "Algebra (B12)" */
  rooms: boolean;
}
export const IMPORT_DEFAULTS: ImportOptions = { category: null, project: null, rooms: true };

export const IMPORT_GROUPS: { id: ImportGroup; label: string }[] = [
  { id: "weekly", label: "Repeating" },
  { id: "once", label: "On one date" },
  { id: "days", label: "Whole days" },
  { id: "cancelled", label: "Cancelled there: picked ones are removed here" },
  { id: "past", label: "Over, or outside the plan's dates" },
  { id: "shed", label: "Blocks shed planned itself" },
];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const isLink = (s: string) => /^\w+:\/\//.test(s.trim());
/** "Algebra (B12)": with its place, when the plan doesn't have that place. */
function withRoom(title: string, where: string | undefined, inputs: PlanInput) {
  if (!where || isLink(where) || placeOf(inputs, where) || norm(title).includes(norm(where))) return title;
  return `${title} (${where.length > 40 ? `${where.slice(0, 39).trimEnd()}…` : where})`;
}

/** The file's events as rows; nothing is added yet. Throws what is wrong with a file that is no calendar. `zone`: the one you live in, or will. */
export function readCalendar(text: string, inputs: PlanInput, today: ISODate, zone: string | null): CalendarImport {
  const file = readIcs(text);
  const zoneOn = (date: ISODate) => inputs.capacity.exceptions.find((x) => x.tz && inRange(date, x.from, x.to))?.tz ?? (hasRoutines(inputs) ? routineOn(inputs, date).tz : undefined);
  const { found, problems } = icsInPlan(file, { horizon: inputs.horizon, zone, zoneOn });
  const rows: CalendarRow[] = [];
  for (const f of found) {
    const row = rowOf(f, inputs, today);
    if (row) rows.push(row);
    else problems.push({ what: f.title, why: "cancelled in the calendar" });
  }
  return { ...(file.name && { name: file.name }), rows, problems, zones: [...new Set([file.zone, ...file.events.map((e) => e.start.zone)].filter((z): z is string => !!z && z !== "UTC"))] };
}

/** The zone to read it for: yours, unless what came from it before was read for one of the calendar's own. */
export function zoneFor(text: string, inputs: PlanInput, today: ISODate, here: string | null): string | null {
  const there = (r: CalendarImport) => r.rows.filter((x) => x.state === "there").length;
  const mine = readCalendar(text, inputs, today, here);
  if (!mine.rows.some((r) => r.state === "changed")) return here;
  let best: [string | null, number] = [here, there(mine)];
  for (const z of mine.zones) {
    const n = there(readCalendar(text, inputs, today, z));
    if (n > best[1]) best = [z, n];
  }
  return best[0];
}

function rowOf(f: IcsFound, inputs: PlanInput, today: ISODate): CalendarRow | null {
  const { horizon } = inputs;
  const own = ownedBy(f, inputs);
  const had = own.events.length + own.markers.length + own.days.length > 0;
  const base = { id: f.key, title: f.title, when: whenText(f, today), ...(f.where && { where: f.where }), ...(f.category && { category: f.category }), times: timesIn(f, inputs), found: f };
  const whole = f.kind === "day";
  const as: ImportAs = whole ? (own.days.length ? "off" : "marker") : f.kind === "moment" ? "marker" : "event";
  if (f.cancelled) return had ? { ...base, as, group: "cancelled", state: "gone", include: true } : null;

  const choice: ImportAs[] | undefined = whole ? ["marker", "off"] : undefined;
  const group: ImportGroup = f.kind === "weekly" ? "weekly" : whole ? "days" : "once";
  if (f.shed && shedHas(f.shed, inputs)) return { ...base, as, group: f.shed.kind === "block" ? "shed" : group, state: "there", include: false, note: f.shed.kind === "block" ? "one of this plan's tasks" : "it came from this plan" };
  if (f.shed?.kind === "block") return { ...base, as, group: "shed", state: "new", include: false };

  const out = f.last !== undefined && f.last < today ? "over" : f.last !== undefined && f.last < horizon.start ? "before the plan's start" : f.first > horizon.end ? "after the plan's end" : "";
  const at = out ? "past" : group;
  if (had) {
    const was = changedFrom(f, as, own, inputs, today);
    return was === null ? { ...base, as, group: at, state: "there", include: false, note: "already there" } : { ...base, as, choice, group: at, state: "changed", include: !out, note: was };
  }
  if (out) return { ...base, as, choice, group: at, state: "new", include: false, note: out };
  if (planHas(f, inputs, today)) return { ...base, as, choice, group: at, state: "same", include: false, note: "the plan has one like it" };
  if (f.free && f.kind !== "day") return { ...base, as, choice, group: at, state: "new", include: false, note: "you're free during it, says the calendar" };
  return { ...base, as, choice, group: at, state: "new", include: true };
}

const shedHas = (s: NonNullable<IcsFound["shed"]>, inputs: PlanInput) => (s.kind === "block" ? inputs.work : s.kind === "event" ? inputs.events : inputs.markers).some((x: { id: string }) => x.id === s.id);

interface Owned {
  events: CalendarEvent[];
  markers: Marker[];
  days: CapacityException[];
}
/** What the plan already has from this thing of the calendar. */
function ownedBy(f: IcsFound, d: PlanInput): Owned {
  const keys = [f.key, ...(f.instead ?? [])];
  const mine = (x: { id: string }) => x.id.startsWith("ics-") && keys.some((k) => x.id === k || x.id.startsWith(`${k}-`));
  return { events: d.events.filter(mine), markers: d.markers.filter(mine), days: d.capacity.exceptions.filter(mine) };
}

/** What a row puts in the plan, before your options. */
function piecesOf(f: IcsFound, as: ImportAs): { events: CalendarEvent[]; markers: Marker[]; days: CapacityException[] } {
  const until = (d: { from: ISODate; to: ISODate }) => (d.to > d.from ? `${f.title} (until ${formatShort(d.to)})` : f.title);
  return {
    events: f.events,
    markers: [...f.moments.map((m): Marker => ({ id: m.id, date: m.date, time: m.time, title: f.title, kind: "other" })), ...(as === "off" ? [] : f.days.map((d): Marker => ({ id: d.id, date: d.from, title: until(d), kind: "other" })))],
    days: as === "off" ? f.days.map((d): CapacityException => ({ id: d.id, from: d.from, to: d.to, op: "set", value: 0, label: f.title })) : [],
  };
}

const TIMED = ["date", "endDay", "start", "end", "weekdays", "everyDays", "anchor", "from", "to"] as const;
const timing = (e: CalendarEvent) => JSON.stringify(TIMED.map((k) => e[k] ?? null));
/** A date that came from the calendar and is no longer in it. What is over stays: it happened. */
const stale = (date: ISODate | undefined, today: ISODate) => date === undefined || date >= today;
/** The change came from the calendar: yours have ids of their own. */
const fromCalendar = (c: EventChange) => c.id === `${c.eventId}-${c.date}`;
/** The calendar's changes of the dates you didn't change yourself. */
const changesFor = (f: IcsFound, d: PlanInput) => f.changes.filter((c) => !d.eventChanges.some((x) => x.eventId === c.eventId && x.date === c.date && !fromCalendar(x)));
const sameTitle = (had: string, f: IcsFound, title: string, inputs: PlanInput) => had === title || had === withRoom(title, f.where, inputs);

/** What is different from the last time it was read, as it was; null: nothing. */
function changedFrom(f: IcsFound, as: ImportAs, own: Owned, inputs: PlanInput, today: ISODate): string | null {
  const want = piecesOf(f, as);
  const old = new Map(own.events.map((e) => [e.id, e]));
  const retimed = want.events.map((e) => old.get(e.id)).find((e, i) => e && timing(e) !== timing(want.events[i]));
  if (retimed) return `was ${eventText(retimed, today)}`;
  const named = want.events.map((e) => old.get(e.id)).find((e, i) => e && !sameTitle(e.title, f, want.events[i].title, inputs));
  if (named) return `was “${named.title}”`;
  for (const m of want.markers) {
    const was = own.markers.find((x) => x.id === m.id);
    if (was && (was.date !== m.date || was.time !== m.time)) return `was ${formatShort(was.date)}${was.time ? ` ${was.time}` : ""}`;
    if (was && !sameTitle(was.title, f, m.title, inputs)) return `was “${was.title}”`;
  }
  for (const x of want.days) {
    const was = own.days.find((y) => y.id === x.id);
    if (was && (was.from !== x.from || was.to !== x.to)) return `was ${span(was.from, was.to)}`;
  }
  const ids = new Set([...want.events, ...want.markers, ...want.days].map((x) => x.id));
  const had = [...own.events, ...own.markers, ...own.days];
  const added = [...ids].filter((id) => !had.some((x) => x.id === id)).length;
  const gone = [...own.events.filter((e) => stale(e.date, today)), ...own.markers.filter((m) => stale(m.date, today)), ...own.days.filter((x) => stale(x.from, today))].filter((x) => !ids.has(x.id)).length;
  if (added || gone) return [added && `${added} more`, gone && `${gone} no longer there`].filter(Boolean).join(", ");
  const key = (c: EventChange) => JSON.stringify([c.id, c.cancel, c.day, c.start, c.end, f.changedWhere[c.id] ? "" : c.title]);
  const before = new Set(inputs.eventChanges.filter((c) => ids.has(c.eventId) && fromCalendar(c)).map(key));
  const now = changesFor(f, inputs);
  const other = now.filter((c) => !before.has(key(c))).length + [...before].filter((k) => !now.some((c) => key(c) === k)).length;
  return other ? `${other} ${other === 1 ? "date" : "dates"} changed` : null;
}

/** The plan has the same at the same time already, by another way: its next dates all have one. */
function planHas(f: IcsFound, inputs: PlanInput, today: ISODate): boolean {
  const same = (t: string) => norm(t) === norm(f.title) || norm(t) === norm(withRoom(f.title, f.where, inputs));
  if (f.days.length || f.moments.length)
    return [...f.days, ...f.moments].every((d) => {
      const date = "from" in d ? d.from : d.date;
      return inputs.markers.some((m) => m.date === date && same(m.title)) || inputs.capacity.exceptions.some((x) => x.from === date && same(x.label ?? ""));
    });
  const start = [today, inputs.horizon.start, f.first].sort().at(-1)!;
  return f.events.every((e) => {
    const cancelled = new Set(f.changes.filter((c) => c.eventId === e.id).map((c) => c.date));
    const dates: ISODate[] = [];
    for (let d = start; d <= inputs.horizon.end && dates.length < 3; d = addDays(d, 1)) if (happensOn(e, d, inputs.horizon) && !cancelled.has(d)) dates.push(d);
    return dates.length > 0 && dates.every((d) => occurrencesOn(inputs, d).some((o) => same(o.title) && o.start === toMinutes(e.start) && (o.span?.end ?? o.end) === toMinutes(e.end)));
  });
}

/** How many dates it takes in the plan. */
function timesIn(f: IcsFound, inputs: PlanInput): number {
  const { start, end } = inputs.horizon;
  const main = f.events.filter((e) => !e.id.endsWith("-n"));
  if (f.kind !== "weekly") return main.length + f.days.length + f.moments.length;
  const all = dateRange(start, end).filter((d) => main.some((e) => happensOn(e, d, inputs.horizon))).length;
  return all - f.changes.filter((c) => c.cancel && main.some((e) => e.id === c.eventId) && inRange(c.date, start, end)).length;
}

// ---- in words ----

/** "Oct 5", with the year when it isn't this one. */
const dayText = (d: ISODate, today: ISODate) => (d.slice(0, 4) === today.slice(0, 4) ? formatShort(d) : `${formatShort(d)}, ${d.slice(0, 4)}`);
const span = (from: ISODate, to: ISODate) => (from === to ? formatShort(from) : `${formatShort(from)} – ${formatShort(to)}`);
const hours = (e: CalendarEvent) => `${e.start}–${e.end}${e.endDay ? ` +${e.endDay} ${e.endDay === 1 ? "day" : "days"}` : ""}`;
const dated = (d: ISODate, today: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${dayText(d, today)}`;
const daysText = (days: number[]) => (days.length === 7 ? "Every day" : days.join() === "0,1,2,3,4" ? "Mon–Fri" : days.map((d) => WEEKDAY_SHORT[d]).join(", "));
function eventText(e: CalendarEvent, today: ISODate): string {
  if (e.date) return `${dated(e.date, today)} ${hours(e)}`;
  const n = e.everyDays;
  return n ? (n % 7 ? `Every ${n} days ${hours(e)}` : `${WEEKDAY_SHORT[weekdayIndex(e.anchor ?? e.from!)]} ${hours(e)}, every ${n / 7} weeks`) : `${daysText(e.weekdays ?? [])} ${hours(e)}`;
}

function whenText(f: IcsFound, today: ISODate): string {
  const more = (n: number) => (n > 1 ? `, and ${n - 1} more${f.every ? ` (${f.every})` : ""}` : f.every ? ` (${f.every})` : "");
  if (f.kind === "moment") return `${dated(f.moments[0].date, today)} ${f.moments[0].time}${more(f.moments.length)}`;
  if (f.kind === "day") return `${f.days[0].from === f.days[0].to ? dated(f.days[0].from, today) : `${dayText(f.days[0].from, today)} – ${dayText(f.days[0].to, today)}`}${more(f.days.length)}`;
  // what is two events for the plan, before and after midnight, is one
  const whole = f.events
    .filter((e) => !e.id.endsWith("-n"))
    .map((e) => ({ ...e, end: f.events.find((n) => n.id === `${e.id}-n`)?.end ?? e.end }));
  const [e] = whole;
  if (f.kind === "dates") return `${eventText(e, today)}${more(whole.length)}`;
  const same = whole.filter((x) => x.start === e.start && x.end === e.end);
  const other = whole.find((x) => x.start !== e.start || x.end !== e.end);
  const each =
    e.everyDays && e.everyDays % 7 === 0
      ? `${daysText([...new Set(same.map((x) => weekdayIndex(x.anchor!)))].sort())} ${hours(e)}, every ${e.everyDays / 7} weeks`
      : eventText(e, today);
  const cancelled = new Set(f.changes.filter((c) => c.cancel).map((c) => c.date)).size;
  const moved = f.changes.filter((c) => !c.cancel).length;
  return [
    each,
    other && `${hours(other)} from ${dayText(other.from!, today)}`,
    f.last ? `${dayText(f.first, today)} – ${dayText(f.last, today)}` : `from ${dayText(f.first, today)}`,
    cancelled > 0 && `${cancelled} cancelled`,
    moved > 0 && `${moved} changed`,
  ]
    .filter(Boolean)
    .join(", ");
}

// ---- what is picked, and adding it ----

/** Ticks or unticks a row; what changes nothing can't be ticked. */
export const pickRow = (rows: CalendarRow[], ids: string[], include: boolean) => rows.map((r) => (ids.includes(r.id) && r.state !== "there" ? { ...r, include } : r));
export const rowsAs = (rows: CalendarRow[], ids: string[], as: ImportAs) => rows.map((r) => (ids.includes(r.id) && r.choice?.includes(as) ? { ...r, as } : r));
/** Rooms of the picked events that aren't places of the plan. */
export const roomsIn = (rows: CalendarRow[], inputs: PlanInput) => [...new Set(rows.filter((r) => r.include && r.state !== "gone" && withRoom(r.title, r.where, inputs) !== r.title).map((r) => r.where!))];

/** "Add 5 events and 2 markers, update 1": what pressing the button does. */
export function importText(rows: CalendarRow[]): string {
  const picked = rows.filter((r) => r.include);
  const n = (k: number, one: string) => `${k} ${k === 1 ? one : `${one}s`}`;
  const fresh = picked.filter((r) => r.state === "new" || r.state === "same");
  const of = (as: ImportAs) => fresh.filter((r) => r.as === as).length;
  const add = [of("event") && n(of("event"), "event"), of("marker") && n(of("marker"), "marker"), of("off") && n(of("off"), "day off").replace("day offs", "days off")].filter(Boolean) as string[];
  const [updated, gone] = [picked.filter((r) => r.state === "changed").length, picked.filter((r) => r.state === "gone").length];
  const text = [add.length && `add ${add.length > 1 ? `${add.slice(0, -1).join(", ")} and ${add.at(-1)}` : add[0]}`, updated && `update ${updated}`, gone && `remove ${gone}`].filter(Boolean).join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "Nothing picked";
}

/** Adds what is picked, updates what came from the same calendar before, and removes what it cancelled. */
export function addCalendar(d: PlanInput, rows: CalendarRow[], opts: ImportOptions, today: ISODate): void {
  for (const r of rows) {
    if (!r.include || r.state === "there") continue;
    const f = r.found;
    const own = ownedBy(f, d);
    const want = r.state === "gone" ? { events: [], markers: [], days: [] } : piecesOf(f, r.as);
    const ids = new Set([...want.events, ...want.markers, ...want.days].map((x) => x.id));
    // one that is a marker now and was a day off, or the other way, leaves its old form
    const asNow = new Set(want.markers.map((m) => m.id));
    const drop = (x: { id: string }, date: ISODate | undefined) => !ids.has(x.id) && (r.state === "gone" || stale(date, today));
    const gone = new Set(own.events.filter((e) => drop(e, e.date)).map((e) => e.id));
    d.events = d.events.filter((e) => !gone.has(e.id));
    d.eventChanges = d.eventChanges.filter((c) => !gone.has(c.eventId) && !(ids.has(c.eventId) && fromCalendar(c)));
    d.markers = d.markers.filter((m) => !own.markers.includes(m) || (ids.has(m.id) ? asNow.has(m.id) : !drop(m, m.date)));
    d.capacity.exceptions = d.capacity.exceptions.filter((x) => !own.days.includes(x) || (ids.has(x.id) ? !asNow.has(x.id) : !drop(x, x.from)));

    // another of its events that is there already: what you set on it goes for a new part too
    const like = own.events[0];
    const place = placeOf(d, f.where);
    const category = opts.category ?? (f.category && (d.events.find((e) => norm(e.category) === norm(f.category!))?.category ?? f.category)) ?? "";
    const name = (title: string) => (opts.rooms ? withRoom(title, f.where, d) : title);
    for (const e of want.events) {
      const had = d.events.find((x) => x.id === e.id);
      if (had) {
        // only what the calendar says: when it is, and its name if that changed
        if (!sameTitle(had.title, f, e.title, d)) had.title = name(e.title);
        for (const k of TIMED) delete had[k as "date"];
        Object.assign(had, Object.fromEntries(TIMED.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])));
      } else {
        d.events.push({ ...e, title: name(e.title), category: like ? like.category : category, ...(like ? like.place && { place: like.place } : place && { place }) });
        if (like?.projectId || opts.project) setProjectLink(d, { kind: "event", id: e.id }, like ? (like.projectId ?? null) : opts.project);
      }
    }
    if (r.state !== "gone")
      for (const c of changesFor(f, d)) {
        const where = f.changedWhere[c.id];
        const there = placeOf(d, where);
        d.eventChanges.push({ ...c, ...(there && { place: there }), ...(!there && where && opts.rooms && !c.cancel && { title: withRoom(c.title ?? f.title, where, d) }) });
      }
    for (const m of want.markers) {
      const had = d.markers.find((x) => x.id === m.id);
      if (had) {
        had.date = m.date;
        if (m.time) had.time = m.time;
        else delete had.time;
        if (!sameTitle(had.title, f, m.title, d)) had.title = name(m.title);
      } else {
        d.markers.push({ ...m, title: name(m.title) });
        if (opts.project) setProjectLink(d, { kind: "marker", id: m.id }, opts.project);
      }
    }
    for (const x of want.days) {
      const had = d.capacity.exceptions.find((y) => y.id === x.id);
      if (had) Object.assign(had, { from: x.from, to: x.to });
      else d.capacity.exceptions.push({ ...x });
    }
  }
}
