import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { addRange, belongsField, changeRange, changeRoutine, copyToRoutine, DEFAULT_ROUTINE, defaultSettings, deleteRoutine, followDefaultWeek, freeRoutineName, giveToRoutine, leaveOut, nameDefaultRoutine, pauseIn, removeRange, reorderRoutine, routineNamed, routineQuestions, routineRows, routineSettings, routineUpdate, routineView, SHARED, sharedHere, staysHere } from "./routines";

/** Lunch every day, a class only on Default's days, and two other routines, one with a range. */
function plan(): PlanInput {
  const d = emptyPlan("2026-12-07");
  d.horizon = { start: "2026-12-07", end: "2027-01-31" };
  d.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
  d.events = [
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "13:00", end: "14:00" },
    { id: "class", title: "SO", category: "class", weekdays: [0], start: "09:00", end: "11:00", routine: DEFAULT_ROUTINE },
  ];
  d.routines = [
    { id: "trip", name: "Trip", place: "Rome" },
    { id: "home", name: "Family" },
  ];
  d.ranges = [{ id: "r", routine: "trip", from: "2026-12-14", to: "2026-12-20" }];
  return d;
}
/** An `update` that edits `d` in place. */
const into = (d: PlanInput) => (m: (d: PlanInput) => unknown) => void m(d);

describe("the list of routines", () => {
  it("Default first, without a colour; each with its ranges", () => {
    const d = plan();
    expect(routineRows(d).map((r) => [r.name, r.isDefault, r.color, r.ranges])).toEqual([
      ["Default", true, undefined, 0],
      ["Trip", false, "#38bdf8", 1],
      ["Family", false, "#f472b6", 0],
    ]);
    reorderRoutine(d, 0, 1);
    expect(d.routines!.map((r) => r.id)).toEqual(["home", "trip"]);
  });

  it("names: taken in any case, the next free one, and Default's own", () => {
    const d = plan();
    expect([routineNamed(d, "trip"), routineNamed(d, "default"), routineNamed(d, "Gym")]).toEqual([true, true, false]);
    d.routines!.push({ id: "x", name: "routine 1" });
    expect(freeRoutineName(d)).toBe("Routine 2");
    nameDefaultRoutine(d, "Usual");
    expect(d.defaultRoutineName).toBe("Usual");
    nameDefaultRoutine(d, "DEFAULT");
    expect("defaultRoutineName" in d).toBe(false);
  });

  it("a routine deleted takes its ranges and its own events", () => {
    const d = plan();
    giveToRoutine(d, "lunch", "trip");
    deleteRoutine(d, "trip");
    expect([d.routines!.map((r) => r.id), d.ranges, d.events.map((e) => e.id)]).toEqual([["home"], undefined, ["class"]]);
  });
});

describe("a routine's week", () => {
  it("shows its own and the shared events; edits on it stay its own", () => {
    const d = plan();
    expect(routineView(d, "trip").events.map((e) => e.id)).toEqual(["lunch"]);
    expect(routineView(d, DEFAULT_ROUTINE).events.map((e) => e.id)).toEqual(["lunch", "class"]);
    const update = routineUpdate(into(d), "trip");
    update((x) => void (x.events[0].title = "Pranzo"));
    // nothing of the week changed: it still follows Default's
    expect(d.routines![0].week).toBeUndefined();
    update((x) => void ((x.capacity.weekday[0] = 2), x.events.push({ id: "museum", title: "Museum", category: "", weekdays: [2], start: "10:00", end: "12:00" })));
    expect(d.routines![0].week!.weekday[0]).toBe(2);
    expect(d.capacity.weekday[0]).toBe(6);
    expect(d.events.find((e) => e.id === "museum")!.routine).toBe("trip");
  });
});

describe("which routine an event belongs to", () => {
  it("every routine's, or one's; left out of one; copied to another", () => {
    const d = plan();
    const trip = { inputs: d, current: "trip" };
    expect(belongsField(trip, "lunch")).toMatchObject({ value: SHARED, canSkip: true, copyTo: [{ id: DEFAULT_ROUTINE }, { id: "trip" }, { id: "home" }] });
    expect(belongsField(trip, "gone")).toBeNull();
    expect([sharedHere(trip, "lunch"), sharedHere(trip, "class"), sharedHere({ inputs: d, current: DEFAULT_ROUTINE }, "lunch"), sharedHere(undefined, "lunch")]).toEqual([true, false, false, false]);
    expect([staysHere(trip, "lunch", "trip"), staysHere(trip, "lunch", "home"), staysHere(trip, "lunch", SHARED)]).toEqual([true, false, true]);
    leaveOut(d, "trip", "lunch");
    leaveOut(d, "trip", "lunch");
    expect(d.routines![0].pauses).toEqual(["lunch"]);
    expect(staysHere(trip, "lunch", SHARED)).toBe(false);
    // a stray space in the category or in what is paused changes nothing: the plan leaves it out, and so does the grid
    d.events[0].category = "Meal ";
    d.routines![0].pauses = [" meal"];
    expect([routineView(d, "trip").events.map((e) => e.id), staysHere(trip, "lunch", SHARED)]).toEqual([[], false]);
    expect(routineSettings(d, "trip").categories).toEqual([{ name: "Meal ", paused: true }]);
    copyToRoutine(d, d, "class", "home", "new");
    expect(d.events.at(-1)).toEqual({ id: "new", title: "SO", category: "class", weekdays: [0], start: "09:00", end: "11:00", routine: "home" });
    giveToRoutine(d, "class", SHARED);
    expect("routine" in d.events[1]).toBe(false);
  });
});

describe("a routine's settings", () => {
  it("what it pauses, and what is left out one by one", () => {
    const d = plan();
    leaveOut(d, "trip", "lunch");
    pauseIn(d, "trip", "Meal", true);
    expect(routineSettings(d, "trip")).toMatchObject({ skipped: [{ id: "lunch" }], categories: [{ name: "meal", paused: true }], ranges: [{ id: "r" }] });
    pauseIn(d, "trip", "meal", false);
    pauseIn(d, "trip", "LUNCH", false);
    expect("pauses" in d.routines![0]).toBe(false);
    expect(defaultSettings(d)).toEqual({ events: [{ id: "lunch", title: "Lunch", only: false }, { id: "class", title: "SO", only: true }], others: "Trip, Family" });
  });

  it("an emptied field is gone; its own week is a copy of Default's", () => {
    const d = plan();
    changeRoutine(d, "trip", { place: undefined, tz: "Europe/Rome" });
    expect(d.routines![0]).toEqual({ id: "trip", name: "Trip", tz: "Europe/Rome" });
    followDefaultWeek(d, d, "trip", false);
    d.capacity.weekday[0] = 1;
    expect(d.routines![0].week!.weekday[0]).toBe(6);
    followDefaultWeek(d, d, "trip", true);
    expect("week" in d.routines![0]).toBe(false);
  });

  it("ranges: three days to start with; removed with what was decided about them; asked about while they overlap", () => {
    const d = plan();
    d.horizon = { start: "2099-12-07", end: "2100-01-31" };
    d.ranges = [];
    addRange(d, d, "a", "trip");
    addRange(d, d, "b", "home");
    expect(d.ranges[0]).toEqual({ id: "a", routine: "trip", from: "2099-12-07", to: "2099-12-09" });
    changeRange(d, "b", { from: "2099-12-06", to: "2099-12-08", label: "x" });
    expect(routineQuestions(d).overlaps.map((o) => [o.from, o.to])).toEqual([["2099-12-07", "2099-12-08"]]);
    d.overlaps = [{ a: "a", b: "b", pick: "first" }];
    expect(routineQuestions(d).overlaps).toEqual([]);
    removeRange(d, "a");
    expect([d.ranges!.map((g) => g.id), d.overlaps]).toEqual([["b"], []]);
  });

  it("a trip asks for a packing task the day before", () => {
    expect(routineQuestions(plan()).packing).toMatchObject([{ name: "Pack for Rome", due: "2026-12-13" }]);
  });
});
