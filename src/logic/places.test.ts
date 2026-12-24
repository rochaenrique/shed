import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { addPlace, addPlaceNamed, makeHome, placeField, placesText, readPlaces, removePlace, renamePlace, setCommuteWork, setPlaces, setTravel, travelRows } from "./places";

/** Home and uni, an hour apart, with half an hour of work on the way there. */
function plan() {
  const d = emptyPlan("2026-12-07");
  addPlace(d);
  addPlaceNamed(d, " uni ");
  setTravel(d, "home", "uni", 60);
  setCommuteWork(d, "home", "uni", 30);
  d.events = [{ id: "class", title: "SO", category: "", weekdays: [0], start: "09:00", end: "10:00", place: "uni" }];
  return d;
}

it("the first place is home; a trip is the same both ways, the work on it isn't", () => {
  const d = plan();
  expect(d.places).toEqual([{ name: "home", home: true }, { name: "uni" }]);
  expect(travelRows(d)).toEqual([{ a: "home", b: "uni", minutes: 60, ways: [{ from: "home", to: "uni", work: 30 }, { from: "uni", to: "home", work: 0 }] }]);
  setTravel(d, "uni", "home", 45);
  expect(d.travel).toEqual([{ a: "uni", b: "home", minutes: 45 }]);
  setTravel(d, "home", "uni", null);
  setCommuteWork(d, "home", "uni", 4);
  expect(["travel" in d, "commuteWork" in d]).toEqual([false, false]);
  expect(travelRows(d)).toEqual([{ a: "home", b: "uni", minutes: undefined, ways: [] }]);
});

it("a new name goes everywhere; a place deleted takes its trips, the last one all of it", () => {
  const d = plan();
  renamePlace(d, "uni", "campus");
  expect([d.travel![0].b, d.commuteWork![0].to, d.events[0].place]).toEqual(["campus", "campus", "campus"]);
  makeHome(d, "campus");
  expect(d.places!.map((p) => !!p.home)).toEqual([false, true]);
  removePlace(d, "campus");
  expect([d.places!.map((p) => p.name), d.travel, d.commuteWork]).toEqual([["home"], [], undefined]);
  removePlace(d, "home");
  expect(["places" in d, "travel" in d]).toEqual([false, false]);
});

it("an event's place: one of the plan's, or a word that isn't one yet, or its project's", () => {
  const d = plan();
  d.series = [{ id: "s", project: "SO", place: "uni", rules: [] }];
  expect(placeField(d, "uni", undefined)).toEqual({ usual: undefined, known: true, place: "uni" });
  expect(placeField(d, "gym", "SO")).toEqual({ usual: "uni", known: false, place: undefined });
  expect(placeField(d, undefined, "SO")).toMatchObject({ usual: "uni", known: true });
});

it("as text and back", () => {
  const d = plan();
  const r = readPlaces(placesText(d));
  if (!r.ok) throw new Error(r.errors.join());
  const e = emptyPlan("2026-12-07");
  setPlaces(e, r.value);
  expect(placesText(e)).toBe(placesText(d));
  setPlaces(e, { places: [], travel: [], commuteWork: [] });
  expect("places" in e).toBe(false);
});
