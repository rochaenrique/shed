import { commuteWorkMinutes, parsePlacesText, placeOf, placesToText, travelMinutes } from "@/core/places";
import type { PlanInput } from "@/core/schema";

/** Places (core/places.ts): where things happen, how long it takes between them, and what can be done on the way. */

export type Place = NonNullable<PlanInput["places"]>[number];

/** Every two places, with how long it takes between them (undefined: not set) and, once set, the work each way takes. */
export function travelRows(inputs: PlanInput) {
  const places = inputs.places ?? [];
  return places
    .flatMap((p, i) => places.slice(i + 1).map((q) => [p.name, q.name] as const))
    .map(([a, b]) => {
      const minutes = travelMinutes(inputs, a, b);
      const ways = minutes ? ([[a, b], [b, a]] as const).map(([from, to]) => ({ from, to, work: commuteWorkMinutes(inputs, from, to) })) : [];
      return { a, b, minutes, ways };
    });
}

/** Where an event is, as its field shows it: the place, whether it's one of the plan's, and its project's usual one. */
export const placeField = (inputs: PlanInput, value: string | undefined, project: string | undefined) => ({
  usual: project ? placeOf(inputs, (inputs.series ?? []).find((s) => s.project === project)?.place) : undefined,
  known: !value || !!placeOf(inputs, value),
  place: placeOf(inputs, value),
});

// ───────────── edits ─────────────

/** Changes the places; without any, their travel times go too. */
function editPlaces(d: PlanInput, fn: (ps: Place[]) => void) {
  const ps = d.places ?? [];
  fn(ps);
  if (ps.length) d.places = ps;
  else {
    delete d.places;
    delete d.travel;
    delete d.commuteWork;
  }
}

/** Another place, to name; the first is home. */
export const addPlace = (d: PlanInput) => editPlaces(d, (ps) => void ps.push({ name: ps.length === 0 ? "home" : `place ${ps.length + 1}`, ...(ps.length === 0 && { home: true }) }));

/** A name typed on an event becomes a place (home, when it's the first). */
export const addPlaceNamed = (d: PlanInput, name: string) => void (d.places = [...(d.places ?? []), { name: name.trim(), ...(!(d.places ?? []).length && { home: true }) }]);

/** The place's new name, wherever the plan uses it. */
export const renamePlace = (d: PlanInput, from: string, to: string) =>
  editPlaces(d, (ps) => {
    const p = ps.find((x) => x.name === from);
    if (!p) return;
    p.name = to;
    for (const t of d.travel ?? []) {
      if (t.a === from) t.a = to;
      if (t.b === from) t.b = to;
    }
    for (const c of [...(d.commuteWork ?? []), ...d.work.flatMap((w) => w.commutes ?? [])]) {
      if (c.from === from) c.from = to;
      if (c.to === from) c.to = to;
    }
    for (const e of d.events) if (e.place === from) e.place = to;
  });

/** Where each day starts and ends. */
export const makeHome = (d: PlanInput, name: string) => editPlaces(d, (ps) => ps.forEach((x) => (x.home = x.name === name || undefined)));

/** The place, with its travel times and the work on its commutes. */
export const removePlace = (d: PlanInput, name: string) =>
  editPlaces(d, (ps) => {
    ps.splice(
      ps.findIndex((y) => y.name === name),
      1,
    );
    d.travel = (d.travel ?? []).filter((t) => t.a !== name && t.b !== name);
    d.commuteWork = (d.commuteWork ?? []).filter((c) => c.from !== name && c.to !== name);
    if (!d.commuteWork.length) delete d.commuteWork;
  });

/** How long it takes between two places, either way (null: not set). */
export function setTravel(d: PlanInput, a: string, b: string, minutes: number | null) {
  const list = (d.travel ?? []).filter((t) => !((t.a === a && t.b === b) || (t.a === b && t.b === a)));
  if (minutes !== null) list.push({ a, b, minutes });
  if (list.length) d.travel = list;
  else delete d.travel;
}

/** How much of the trip one way can be worked (null, or under 5 minutes: none). */
export function setCommuteWork(d: PlanInput, from: string, to: string, minutes: number | null) {
  const list = (d.commuteWork ?? []).filter((c) => !(c.from === from && c.to === to));
  if (minutes !== null && minutes >= 5) list.push({ from, to, minutes });
  if (list.length) d.commuteWork = list;
  else delete d.commuteWork;
}

// ───────────── as text ─────────────

type PlacesText = Pick<Required<PlanInput>, "places" | "travel" | "commuteWork">;
export const placesText = (v: Pick<PlanInput, "places" | "travel" | "commuteWork">) => placesToText(v);
export const readPlaces = (text: string) => parsePlacesText(text);
export function setPlaces(d: PlanInput, v: PlacesText) {
  if (v.places.length) d.places = v.places;
  else delete d.places;
  if (v.travel.length) d.travel = v.travel;
  else delete d.travel;
  if (v.commuteWork.length) d.commuteWork = v.commuteWork;
  else delete d.commuteWork;
}
