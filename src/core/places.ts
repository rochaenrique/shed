import type { PlanInput } from "./schema";
import { formatHours, parseHours, type ParseResult } from "./text-format";

/**
 * Places and travel (TODO: places and travel times). Events say where they
 * happen (`place`: one of the plan's places, or their project's usual place);
 * the plan knows travel times between places. Each day starts and ends at
 * home; between things at different places shed adds the commute itself:
 * arriving just in time when leaving home, leaving right away otherwise, and
 * nothing between two things at the same place.
 */
type Where = Pick<PlanInput, "places" | "travel"> & Partial<Pick<PlanInput, "commuteWork">>;

const norm = (s: string) => s.trim().toLowerCase();

/** The place named `raw` (case and spaces ignored), as the plan spells it; undefined if it isn't one. */
export function placeOf(input: Where, raw: string | undefined): string | undefined {
  if (!raw || !input.places?.length) return undefined;
  const k = norm(raw);
  return input.places.find((p) => norm(p.name) === k)?.name;
}

/** A project's usual place (on its series), where its events are when they don't say. */
export function projectPlace(input: Where & Partial<Pick<PlanInput, "series">>, project: string): string | undefined {
  return placeOf(input, (input.series ?? []).find((s) => norm(s.project) === norm(project))?.place);
}

/** Where an event is: its own place, else its project's usual place (on the project's series). */
export function eventPlace(input: Where & Pick<PlanInput, "series">, e: { place?: string; project?: string }): string | undefined {
  const own = placeOf(input, e.place);
  if (own || e.place) return own;
  return e.project ? projectPlace(input, e.project) : undefined;
}

/** Where days start and end: the place marked home, else one called "home". */
export function homePlace(input: Where): string | undefined {
  const ps = input.places ?? [];
  return (ps.find((p) => p.home) ?? ps.find((p) => norm(p.name) === "home"))?.name;
}

const homed = new WeakMap<object, Map<string, unknown>>();
/**
 * The plan as lived on a day whose routine is somewhere (routines.ts `place`): that place is home, so the
 * day starts and ends there. A place the plan doesn't list (a trip) has no home: no commutes that day.
 * Cached per plan and place, so a day's layout keeps one object.
 */
export function withHome<T extends Where>(input: T, place: string | undefined): T {
  if (!place) return input;
  const at = placeOf(input, place) ?? "";
  if (at && homePlace(input) === at) return input;
  let m = homed.get(input);
  if (!m) homed.set(input, (m = new Map()));
  let out = m.get(at) as T | undefined;
  if (!out) {
    out = { ...input, places: (input.places ?? []).filter((p) => at || norm(p.name) !== "home").map((p) => ({ name: p.name, ...(at && norm(p.name) === norm(at) && { home: true }) })) };
    m.set(at, out);
  }
  return out;
}

/** Minutes between two places (either direction); 0 for the same place; undefined when not set. */
export function travelMinutes(input: Where, a: string, b: string): number | undefined {
  if (norm(a) === norm(b)) return 0;
  return (input.travel ?? []).find((t) => (norm(t.a) === norm(a) && norm(t.b) === norm(b)) || (norm(t.a) === norm(b) && norm(t.b) === norm(a)))?.minutes;
}

/** A commute, one direction. */
export interface Route {
  from: string;
  to: string;
}

const sameRoute = (a: Route, b: Route) => norm(a.from) === norm(b.from) && norm(a.to) === norm(b.to);

/** Minutes of work the plan gives a commute in this direction (`commuteWork`); 0 when none. */
export function commuteWorkMinutes(input: Where, from: string, to: string): number {
  return (input.commuteWork ?? []).find((c) => sameRoute(c, { from, to }))?.minutes ?? 0;
}

/** Is a task allowed on this commute (`Work.commutes`)? */
export function onRoute(routes: Route[] | undefined, from: string, to: string): boolean {
  return !!routes?.some((r) => sameRoute(r, { from, to }));
}

/**
 * Routes as people write them: a pair listed both ways reads "uni - home", one way "uni -> home".
 * The inverse of `parseRoutes`.
 */
export function routesText(routes: Route[]): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  routes.forEach((r, i) => {
    if (seen.has(i)) return;
    const back = routes.findIndex((x, j) => j > i && !seen.has(j) && sameRoute(x, { from: r.to, to: r.from }));
    if (back >= 0) {
      seen.add(back);
      out.push(`${r.from} - ${r.to}`);
    } else out.push(`${r.from} -> ${r.to}`);
  });
  return out;
}

const orList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/**
 * Where a task can be done, said once a commute is on for it: a commute adds to its places and
 * never limits them ("Anywhere, and on the way uni → home"). Null when no commute is on.
 */
export function whereText(places: string[] | undefined, commutes: Route[] | undefined): string | null {
  if (!commutes?.length) return null;
  const ways = routesText(commutes).map((r) => {
    const both = r.match(/^(.+) - (.+)$/);
    return both ? `between ${both[1]} and ${both[2]}` : r.replace(" -> ", " → ");
  });
  return `${places?.length ? `At ${orList(places)}` : "Anywhere"}, and on the way ${orList(ways)}.`;
}

/** "uni - home" (both ways), "uni -> home" / "uni → home" (one way); null when it isn't a route. */
export function parseRoute(raw: string): Route[] | null {
  const m = raw.trim().match(/^(.+?)\s+(-|–|<->|↔|->|→)\s+(.+)$/);
  if (!m) return null;
  const [from, to] = [m[1].trim(), m[3].trim()];
  if (!from || !to || norm(from) === norm(to)) return null;
  return m[2] === "->" || m[2] === "→" ? [{ from, to }] : [{ from, to }, { from: to, to: from }];
}

/**
 * When a task at `taskPlaces` can't be worked on, from the day's commutes
 * (minutes since midnight): while you're at another place than its own, and
 * on the way. The day starts and ends at home, and you're where the last
 * commute took you until the next one. Being at home never rules a task
 * out (one at uni may still be planned at home, as before); a task at home
 * stays out of the time you're away (no homework in the gap between two
 * classes).
 */
export function elsewhere(input: Where, commutes: { start: number; end: number; commute?: { from: string; to: string }; span?: { part: number } }[], taskPlaces: string[] | undefined, routes?: Route[]): [number, number][] {
  const home = homePlace(input);
  const mine = new Set((taskPlaces ?? []).map((p) => placeOf(input, p)).filter((p): p is string => !!p).map(norm));
  if (!home || mine.size === 0) return [];
  const out: [number, number][] = [];
  const away = (place: string) => !mine.has(norm(place)) && norm(place) !== norm(home);
  const trips = [...commutes].filter((x) => x.commute).sort((a, b) => a.start - b.start);
  // home, unless the day began elsewhere (an event across days)
  let at = (commutes.some((x) => x.span && x.span.part > 0) && trips[0]?.commute!.from) || home;
  let since = 0;
  for (const c of trips) {
    if (away(at) && c.start > since) out.push([since, c.start]);
    // on the way: not at its place either
    // (unless it's a commute the task may be done on)
    const ok = (mine.has(norm(c.commute!.from)) && mine.has(norm(c.commute!.to))) || onRoute(routes, c.commute!.from, c.commute!.to);
    if (c.end > c.start && !ok) out.push([c.start, c.end]);
    at = c.commute!.to;
    since = c.end;
  }
  if (away(at) && since < 24 * 60) out.push([since, 24 * 60]);
  return out;
}

/** Something on the day's timeline with a place (its span includes its buffers). */
export interface Located {
  start: number;
  end: number;
  place: string;
  title: string;
  /** part of an event across days: you were already there when the day began / are still there when it ends */
  fromBefore?: boolean;
  goesOn?: boolean;
  /** the event it is, for its commutes to say so; none for a task at a set time */
  eventId?: string;
  /** its trips, as chosen for that day (EventChange.setOff, leave, homeAfter) */
  trip?: Trip;
}

/** Minutes since midnight: when you set off for it, until when you stay there, and home after it even with more away later. */
export interface Trip {
  setOff?: number;
  leave?: number;
  home?: boolean;
}

export interface Commute {
  start: number;
  end: number;
  from: string;
  to: string;
  /** the event it goes to, and the one it leaves (none when it's from home) */
  toEvent?: string;
  fromEvent?: string;
  /** not enough time between the two: the commute overlaps what's before or after it */
  conflict?: { gap: number; minutes: number };
}

/**
 * The day's commutes for things at places, in time order. Unlocated things
 * don't change where you are. Unknown travel times count as 0 and are
 * listed in `unknown` (pairs "a|b"). A thing's `trip` sets off for it earlier,
 * stays there until later, or goes home after it; one that can't be (leaving
 * before it ends, setting off after just in time) counts as not said.
 */
export function commutesFor(input: Where, items: Located[]): { commutes: Commute[]; unknown: string[] } {
  const home = homePlace(input);
  const commutes: Commute[] = [];
  const unknown: string[] = [];
  if (!home) return { commutes, unknown };
  const list = [...items].sort((a, b) => a.start - b.start);
  let cur = home;
  let prevEnd: number | null = null;
  // the event that keeps you where you are until `prevEnd`
  let from: string | undefined;
  const until = (it: Located) => Math.max(it.end, it.trip?.leave ?? 0);
  const ends = (to?: string) => ({ ...(from !== undefined && { fromEvent: from }), ...(to !== undefined && { toEvent: to }) });
  const go = (to: string): number => {
    const m = travelMinutes(input, cur, to);
    if (m === undefined) {
      const k = [cur, to].sort().join("|");
      if (!unknown.includes(k)) unknown.push(k);
      return 0;
    }
    return m;
  };
  // home after it, with more away later: only once nothing else keeps you there
  let homeNext = false;
  const goHome = () => {
    homeNext = false;
    if (norm(cur) === norm(home) || prevEnd === null) return;
    const m = go(home);
    if (m > 0) commutes.push({ start: prevEnd, end: Math.min(24 * 60, prevEnd + m), from: cur, to: home, ...ends() });
    cur = home;
    prevEnd += m;
    from = undefined;
  };
  for (const it of list) {
    if (it.fromBefore && prevEnd === null) cur = it.place;
    if (homeNext && prevEnd !== null && it.start >= prevEnd) goHome();
    if (norm(it.place) === norm(cur)) {
      if (prevEnd === null || until(it) >= prevEnd) from = it.eventId;
      prevEnd = Math.max(prevEnd ?? 0, until(it));
      homeNext ||= !!it.trip?.home;
      continue;
    }
    const m = go(it.place);
    if (m > 0) {
      if (norm(cur) === norm(home) || prevEnd === null) {
        // leaving home: arrive just in time, or set off when that day's trip says, and be there from then
        const off = it.trip?.setOff;
        const early = off !== undefined && off < it.start - m && off >= (prevEnd ?? 0);
        const start = early ? off : it.start - m;
        const gap = prevEnd === null ? Infinity : it.start - prevEnd;
        commutes.push({ start: Math.max(0, start), end: start + m, from: cur, to: it.place, ...(it.eventId !== undefined && { toEvent: it.eventId }), ...(gap < m && { conflict: { gap: Math.max(0, gap), minutes: m } }) });
      } else {
        // leaving somewhere else: right away
        const gap = it.start - prevEnd;
        commutes.push({ start: prevEnd, end: prevEnd + m, from: cur, to: it.place, ...ends(it.eventId), ...(gap < m && { conflict: { gap: Math.max(0, gap), minutes: m } }) });
      }
    }
    cur = it.place;
    prevEnd = until(it);
    from = it.eventId;
    homeNext = !!it.trip?.home;
  }
  if (norm(cur) !== norm(home) && prevEnd !== null && !list.some((it) => it.goesOn)) {
    const m = go(home);
    if (m > 0) commutes.push({ start: prevEnd, end: Math.min(24 * 60, prevEnd + m), from: cur, to: home, ...ends() });
  }
  return { commutes, unknown };
}

/** How many overlaps there are between commutes and the day's things (to see whether a placement makes it worse). */
export function overlapsWith(commutes: Commute[], spans: [number, number][]): number {
  let n = 0;
  for (const c of commutes) {
    if (c.conflict) n++;
    for (const [a, b] of spans) if (c.end > a && c.start < b) n++;
  }
  return n;
}

// ───────────────────────── text ─────────────────────────
//
//   home (home)
//   uni
//   gym
//   uni - home: 1h
//   gym - home: 15m
//   uni -> home: work 30m      (work you can do on that commute, one way; "uni - home: work 30m" both ways)

export function placesToText(input: Where): string {
  const lines = (input.places ?? []).map((p) => `${p.name}${p.home ? " (home)" : ""}`);
  for (const t of input.travel ?? []) lines.push(`${t.a} - ${t.b}: ${formatHours(t.minutes / 60)}`);
  const work = [...(input.commuteWork ?? [])];
  while (work.length) {
    const c = work.shift()!;
    const back = work.findIndex((x) => sameRoute(x, { from: c.to, to: c.from }) && x.minutes === c.minutes);
    if (back >= 0) work.splice(back, 1);
    lines.push(`${c.from} ${back >= 0 ? "-" : "->"} ${c.to}: work ${formatHours(c.minutes / 60)}`);
  }
  return lines.join("\n");
}

export function parsePlacesText(text: string): ParseResult<Required<Where>> {
  const errors: string[] = [];
  const places: NonNullable<PlanInput["places"]> = [];
  const travel: NonNullable<PlanInput["travel"]> = [];
  const commuteWork: NonNullable<PlanInput["commuteWork"]> = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    // work on a commute: "uni -> home: work 30m" (one way), "uni - home: work 30m" (both)
    const wm = t.match(/^(.+?)\s*:\s*work\s+(\S+)$/i);
    if (wm) {
      const routes = parseRoute(wm[1]);
      if (!routes) return void errors.push(`${at}: expected a commute like "uni -> home: work 30m" (or "uni - home" for both ways).`);
      const h = parseHours(wm[2]);
      if (h === null || h * 60 < 5 || h > 24) return void errors.push(`${at}: can't read "${wm[2]}" as the work on that commute, e.g. 30m.`);
      for (const r of routes) {
        const k = commuteWork.findIndex((c) => sameRoute(c, r));
        if (k >= 0) commuteWork.splice(k, 1);
        commuteWork.push({ ...r, minutes: Math.round(h * 60) });
      }
      return;
    }
    // "uni - home: 1h", and "uni - home: 1h, work 30m" for work on it both ways
    const tm = t.match(/^(.+?)\s+(?:-|–|<->|↔|to)\s+(.+?)\s*:\s*([^\s,]+)(?:\s*,\s*work\s+(\S+))?$/i);
    if (tm) {
      const h = parseHours(tm[3]);
      if (h === null || h > 24) return void errors.push(`${at}: can't read "${tm[3]}" as a travel time, e.g. 45m or 1h.`);
      const [a, b] = [tm[1].trim(), tm[2].trim()];
      travel.push({ a, b, minutes: Math.round(h * 60) });
      if (tm[4]) {
        const w = parseHours(tm[4]);
        if (w === null || w * 60 < 5 || w > 24) return void errors.push(`${at}: can't read "${tm[4]}" as the work on that commute, e.g. 30m.`);
        for (const r of [{ from: a, to: b }, { from: b, to: a }]) {
          const k = commuteWork.findIndex((c) => sameRoute(c, r));
          if (k >= 0) commuteWork.splice(k, 1);
          commuteWork.push({ ...r, minutes: Math.round(w * 60) });
        }
      }
      return;
    }
    const pm = t.match(/^([^:(]+?)\s*(\((home)\))?\s*(:.*)?$/i);
    if (!pm) return void errors.push(`${at}: expected a place ("uni", "home (home)") or a travel time ("uni - home: 1h").`);
    if (pm[4]) return void errors.push(`${at}: places have no rooms any more; write just "${pm[1].trim()}".`);
    const name = pm[1].trim();
    if (places.some((p) => norm(p.name) === norm(name))) return void errors.push(`${at}: "${name}" is there twice.`);
    places.push({ name, ...(pm[3] && { home: true }) });
  });
  for (const t of travel)
    for (const end of [t.a, t.b]) if (!places.some((p) => norm(p.name) === norm(end))) errors.push(`"${end}" in a travel time isn't one of the places.`);
  for (const c of commuteWork)
    for (const end of [c.from, c.to]) if (!places.some((p) => norm(p.name) === norm(end))) errors.push(`"${end}" in a commute's work isn't one of the places.`);
  return errors.length ? { ok: false, errors } : { ok: true, value: { places, travel, commuteWork } };
}
