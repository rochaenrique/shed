/**
 * The plan's named stretches of days, and the words for a trip, read the same everywhere a date is written from one
 * (the date fields and the plan text through date-ref.ts, the searches through date-span.ts, quick add):
 *
 *   the trip, my trip, el viaje           the next stretch away from home that isn't over
 *   the Lisbon trip, the trip to Lisbon   the one with that name (its label, routine or place)
 *   I return, when I return, the return   the marker that says you're back, when there is one, else its last day
 *
 * "After" a stretch counts from its last day, "before" from its first. An event, a marker or a task that is really
 * called "Trip" comes first (date-ref.ts, `readTrip`).
 */
import type { ISODate } from "./dates";
import type { Marker, PlanInput } from "./schema";

export type TripPlan = Partial<Pick<PlanInput, "routines" | "ranges" | "holidays" | "places" | "markers">> & { capacity?: Pick<PlanInput["capacity"], "exceptions">; /** the dated changes, where only they are at hand (the tasks' text) */ exceptions?: PlanInput["capacity"]["exceptions"] };

export interface Period {
  /** of the range, the holiday or the dated change */
  id: string;
  names: string[];
  label: string;
  from: ISODate;
  to: ISODate;
  /** away from home: "the trip", and what "once I return" comes back from */
  away: boolean;
}

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const TRIP = /\b(trip|travel|away|viaje|viaxe|vacation|holidays?)\b/i;
const AWAY = /\b(trip|travel|away|viaje)\b/i;

/** The plan's named stretches of days: routine ranges, holidays, and dated changes with a label. */
export function periods(plan: TripPlan): Period[] {
  const out: Period[] = [];
  const home = norm(plan.places?.find((p) => p.home)?.name ?? "");
  for (const r of plan.ranges ?? []) {
    const routine = plan.routines?.find((x) => x.id === r.routine);
    if (!routine) continue;
    const away = !!(r.arrive || r.leave || routine.tz || (routine.place && norm(routine.place) !== home) || TRIP.test(`${routine.name} ${r.label ?? ""}`));
    const names = [routine.name, r.label, routine.place].filter((x): x is string => !!x && norm(x) !== home);
    out.push({ id: r.id, names, label: r.label || routine.name, from: r.from, to: r.to, away });
  }
  for (const h of plan.holidays ?? []) if (h.label) out.push({ id: h.id, names: [h.label], label: h.label, from: h.from, to: h.to, away: AWAY.test(h.label) });
  for (const x of plan.exceptions ?? plan.capacity?.exceptions ?? []) if (x.label) out.push({ id: x.id, names: [x.label], label: x.label, from: x.from, to: x.to, away: AWAY.test(x.label) });
  return out;
}

/** Of several: the next one not over yet, else the latest. */
function soonest(list: Period[], today: ISODate): Period | undefined {
  const ahead = list.filter((p) => p.to >= today).sort((a, b) => (a.to < b.to ? -1 : 1));
  return ahead[0] ?? [...list].sort((a, b) => (a.to < b.to ? 1 : -1))[0];
}

/** The stretch with this name; `how`: only the whole name, or also a start of it (three letters or more). */
export function periodNamed(plan: TripPlan, name: string, today: ISODate, how: "whole" | "start" = "start"): Period | undefined {
  const n = norm(name).replace(/^(the|my) /, "");
  if (!n) return undefined;
  const all = periods(plan);
  const exact = all.filter((p) => p.names.some((x) => norm(x) === n));
  if (exact.length) return soonest(exact, today);
  if (how === "whole" || n.length < 3) return undefined;
  return soonest(all.filter((p) => p.names.some((x) => norm(x).startsWith(n))), today);
}

/** The trips still to come or on now, the next first; one inside another (a weekend by the sea during it) is part of it. */
function tripsAhead(plan: TripPlan, today: ISODate): Period[] {
  const away = periods(plan).filter((p) => p.away);
  const inside = (p: Period, i: number) => away.some((q, j) => i !== j && q.from <= p.from && q.to >= p.to && (q.from < p.from || q.to > p.to || j < i));
  return away.filter((p, i) => p.to >= today && !inside(p, i)).sort((a, b) => (a.from < b.from ? -1 : 1));
}

/** "The trip": the next one from today, or the one on now. */
export const theTrip = (plan: TripPlan, today: ISODate): Period | undefined => tripsAhead(plan, today)[0];

const BACK = /\b(return|back home|regreso|vuelta)\b/i;

/**
 * The return: of the trip called `from`, or the first one from today on. A trip's marker for it ("Return home") is the
 * first such marker from its start on and before the next trip; a trip without one ends on its last day.
 */
export function theReturn(plan: TripPlan, today: ISODate, from?: string): { marker: Marker } | { period: Period } | undefined {
  const markers = (plan.markers ?? []).filter((m) => BACK.test(m.title)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const trips = tripsAhead(plan, today);
  const markerOf = (p: Period) => {
    const next = trips.find((q) => q.from > p.to);
    return markers.find((m) => m.date >= p.from && (!next || m.date < next.from));
  };
  if (from) {
    const p = periodNamed(plan, from, today);
    const m = p && markerOf(p);
    return m ? { marker: m } : p && { period: p };
  }
  const ends = trips.map((p) => ({ p, m: markerOf(p) }));
  const all = [
    ...markers.filter((m) => m.date >= today).map((marker) => ({ at: marker.date, it: { marker } })),
    ...ends.filter((e) => !e.m).map((e) => ({ at: e.p.to, it: { period: e.p } })),
  ];
  return all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))[0]?.it;
}

const RETURN = /^(?:(?:when|once|cuando) )?(?:(?:(?:i|we) )?(?:return|returns|get back|am back|'?m back|come back|vuelv[oa]|regres[oe])|(?:i|we)['’]?(?:m|re) back|(?:the|my|our|la|mi) (?:return|vuelta)|(?:el|mi) regreso)(?: home)?(?: (?:from|de) (.+))?$/;
const TRIP_WORD = /^(?:(?:the|my|our|el|mi) )?(?:next )?(?:trip|viaje)$/;
const NAMED_TRIP = /^(?:(?:the|my|our) )?(?:(?:trip|viaje) (?:to|a) (.+)|(.+) trip)$/;

/** What a phrase for a trip says: the trip itself, or coming back from it; `of`: which, by its name. Null: not one. */
export function tripPhrase(text: string): { what: "trip" | "return"; of?: string } | null {
  const k = norm(text);
  if (TRIP_WORD.test(k)) return { what: "trip" };
  const back = k.match(RETURN);
  // "the Lisbon trip" after it is Lisbon's
  if (back) return { what: "return", ...(back[1] && !TRIP_WORD.test(back[1]) && { of: back[1].match(NAMED_TRIP)?.slice(1).find(Boolean) ?? back[1] }) };
  const named = k.match(NAMED_TRIP);
  return named ? { what: "trip", of: named[1] ?? named[2] } : null;
}

/**
 * A stretch as it is written and read back: its name when nothing else has it (`taken`: names of the plan's events,
 * markers and tasks), else "period <name>", with the day it starts when several have the name.
 */
export function periodText(plan: TripPlan, p: Period, taken: (name: string) => boolean): string {
  const same = periods(plan).filter((x) => x.names.some((n) => norm(n) === norm(p.label)));
  // one that reads as a comment in the plan's text, or that two have from the same day
  if (/(^|\s)#(?=\s|$)/.test(p.label) || same.filter((x) => x.from === p.from).length > 1) return `period@${p.id}`;
  // "Trip" alone would read as the next one, whichever that is by then
  const said = tripPhrase(p.label);
  const plain = same.length === 1 && !taken(p.label) && !/^(?:period|marker|event|task)\b/i.test(p.label) && !(said && (said.what === "return" || !said.of));
  return plain ? p.label : `period ${p.label}${same.length > 1 ? ` from ${p.from}` : ""}`;
}

/** `periodText` read back: "period Lisbon", "period Trip from 2026-12-20", "period@id". Null: not written like that. */
export function readPeriodText(plan: TripPlan, text: string, today: ISODate): Period | null | undefined {
  const t = text.trim();
  const id = t.match(/^period@(.+)$/i);
  if (id) return periods(plan).find((p) => p.id.toLowerCase() === id[1].toLowerCase());
  const m = t.match(/^period\s+(.+?)(?:\s+from\s+(\d{4}-\d{2}-\d{2}))?$/i);
  if (!m) return null;
  return m[2] ? periods(plan).find((p) => p.from === m[2] && p.names.some((n) => norm(n) === norm(m[1]))) : periodNamed(plan, m[1], today, "whole");
}
