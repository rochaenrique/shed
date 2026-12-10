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
type Where = Pick<PlanInput, "places" | "travel">;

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

/** Minutes between two places (either direction); 0 for the same place; undefined when not set. */
export function travelMinutes(input: Where, a: string, b: string): number | undefined {
  if (norm(a) === norm(b)) return 0;
  return (input.travel ?? []).find((t) => (norm(t.a) === norm(a) && norm(t.b) === norm(b)) || (norm(t.a) === norm(b) && norm(t.b) === norm(a)))?.minutes;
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
export function elsewhere(input: Where, commutes: { start: number; end: number; commute?: { from: string; to: string } }[], taskPlaces: string[] | undefined): [number, number][] {
  const home = homePlace(input);
  const mine = new Set((taskPlaces ?? []).map((p) => placeOf(input, p)).filter((p): p is string => !!p).map(norm));
  if (!home || mine.size === 0) return [];
  const out: [number, number][] = [];
  const away = (place: string) => !mine.has(norm(place)) && norm(place) !== norm(home);
  let at = home;
  let since = 0;
  for (const c of [...commutes].filter((x) => x.commute).sort((a, b) => a.start - b.start)) {
    if (away(at) && c.start > since) out.push([since, c.start]);
    // on the way: not at its place either
    if (c.end > c.start && !(mine.has(norm(c.commute!.from)) && mine.has(norm(c.commute!.to)))) out.push([c.start, c.end]);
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
}

export interface Commute {
  start: number;
  end: number;
  from: string;
  to: string;
  /** not enough time between the two: the commute overlaps what's before or after it */
  conflict?: { gap: number; minutes: number };
}

/**
 * The day's commutes for things at places, in time order. Unlocated things
 * don't change where you are. Unknown travel times count as 0 and are
 * listed in `unknown` (pairs "a|b").
 */
export function commutesFor(input: Where, items: Located[]): { commutes: Commute[]; unknown: string[] } {
  const home = homePlace(input);
  const commutes: Commute[] = [];
  const unknown: string[] = [];
  if (!home) return { commutes, unknown };
  const list = [...items].sort((a, b) => a.start - b.start);
  let cur = home;
  let prevEnd: number | null = null;
  const go = (to: string): number => {
    const m = travelMinutes(input, cur, to);
    if (m === undefined) {
      const k = [cur, to].sort().join("|");
      if (!unknown.includes(k)) unknown.push(k);
      return 0;
    }
    return m;
  };
  for (const it of list) {
    if (norm(it.place) === norm(cur)) {
      prevEnd = Math.max(prevEnd ?? it.end, it.end);
      continue;
    }
    const m = go(it.place);
    if (m > 0) {
      if (norm(cur) === norm(home) || prevEnd === null) {
        // leaving home: arrive just in time
        const start = it.start - m;
        const gap = prevEnd === null ? Infinity : it.start - prevEnd;
        commutes.push({ start: Math.max(0, start), end: it.start, from: cur, to: it.place, ...(gap < m && { conflict: { gap: Math.max(0, gap), minutes: m } }) });
      } else {
        // leaving somewhere else: right away
        const gap = it.start - prevEnd;
        commutes.push({ start: prevEnd, end: prevEnd + m, from: cur, to: it.place, ...(gap < m && { conflict: { gap: Math.max(0, gap), minutes: m } }) });
      }
    }
    cur = it.place;
    prevEnd = it.end;
  }
  if (norm(cur) !== norm(home) && prevEnd !== null) {
    const m = go(home);
    if (m > 0) commutes.push({ start: prevEnd, end: Math.min(24 * 60, prevEnd + m), from: cur, to: home });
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

export function placesToText(input: Where): string {
  const lines = (input.places ?? []).map((p) => `${p.name}${p.home ? " (home)" : ""}`);
  for (const t of input.travel ?? []) lines.push(`${t.a} - ${t.b}: ${formatHours(t.minutes / 60)}`);
  return lines.join("\n");
}

export function parsePlacesText(text: string): ParseResult<Required<Where>> {
  const errors: string[] = [];
  const places: NonNullable<PlanInput["places"]> = [];
  const travel: NonNullable<PlanInput["travel"]> = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const tm = t.match(/^(.+?)\s+(?:-|–|<->|↔|to)\s+(.+?)\s*:\s*(\S+)$/);
    if (tm) {
      const h = parseHours(tm[3]);
      if (h === null || h > 24) return void errors.push(`${at}: can't read "${tm[3]}" as a travel time, e.g. 45m or 1h.`);
      travel.push({ a: tm[1].trim(), b: tm[2].trim(), minutes: Math.round(h * 60) });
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
  return errors.length ? { ok: false, errors } : { ok: true, value: { places, travel } };
}
