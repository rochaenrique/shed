import { describe, expect, it } from "vitest";
import { compile, compileCapacity } from "./compile";
import { layDay, toClock } from "./events";
import { emptyPlan } from "./examples";
import { migrate } from "./migrate";
import { elsewhere, eventPlace, parsePlacesText, placeOf, placesToText, whereText } from "./places";
import type { PlanInput } from "./schema";

const THU = "2026-12-03";

// home, uni 1h away, the gym 15m from home and 30m from uni
function plan(): PlanInput {
  const p = emptyPlan("2026-11-30");
  p.horizon.end = "2026-12-13";
  p.places = [{ name: "home", home: true }, { name: "uni" }, { name: "gym" }];
  p.travel = [
    { a: "uni", b: "home", minutes: 60 },
    { a: "gym", b: "home", minutes: 15 },
    { a: "gym", b: "uni", minutes: 30 },
  ];
  p.events = [
    { id: "tut", title: "Tutoring", category: "class", weekdays: [3], start: "13:00", end: "15:00", place: "uni" },
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "14:00", end: "14:45", place: "home", flex: { earlier: 0, later: 180 } },
  ];
  return p;
}
const timeline = (p: PlanInput, date: string) => {
  const d = layDay(p, date);
  return [...d.all.filter((o) => !o.cancelled), ...d.commutes].sort((a, b) => a.start - b.start).map((o) => `${toClock(o.start)}-${toClock(o.end)} ${o.title}`);
};

describe("places and commutes", () => {
  it("knows a place by its name; an event without one is at its project's usual place", () => {
    expect(placeOf(plan(), "Uni")).toBe("uni");
    expect(placeOf(plan(), "IWM32")).toBeUndefined();
    const p = plan();
    p.series = [{ id: "s", project: "SO", place: "uni", rules: [] }];
    expect(eventPlace(p, { project: "SO" })).toBe("uni");
    expect(eventPlace(p, { project: "SO", place: "gym" })).toBe("gym");
    // a value that isn't a place doesn't fall back to the project's
    expect(eventPlace(p, { project: "SO", place: "IWM32" })).toBeUndefined();
    p.events = [{ id: "so", title: "SO", category: "class", project: "SO", weekdays: [3], start: "09:00", end: "11:00" }];
    expect(timeline(p, THU).slice(0, 2)).toEqual(["08:00-09:00 Commute home → uni", "09:00-11:00 SO"]);
  });

  it("old plans: a room listed under a place becomes that place, and rooms go", () => {
    const old = { ...plan(), places: [{ name: "home", home: true }, { name: "uni", rooms: ["IWM32"] }], events: [{ id: "e", title: "SO", category: "", weekdays: [1], start: "09:00", end: "10:00", place: "IWM32" }] };
    const m = migrate(old) as PlanInput;
    expect(m.places).toEqual([{ name: "home", home: true }, { name: "uni" }]);
    expect(m.events[0].place).toBe("uni");
  });

  it("tutoring at uni 13-15: the commute there before, home after; lunch at home waits: 16:00", () => {
    expect(timeline(plan(), THU)).toEqual(["12:00-13:00 Commute home → uni", "13:00-15:00 Tutoring", "15:00-16:00 Commute uni → home", "16:00-16:45 Lunch"]);
  });

  it("no commute between two things at the same place, nor on a day at home", () => {
    const p = plan();
    p.events.push({ id: "so", title: "SO", category: "class", weekdays: [3], start: "09:00", end: "11:00", place: "uni" });
    expect(timeline(p, THU)).toEqual(["08:00-09:00 Commute home → uni", "09:00-11:00 SO", "13:00-15:00 Tutoring", "15:00-16:00 Commute uni → home", "16:00-16:45 Lunch"]);
    expect(timeline(p, "2026-12-02")).toEqual(["14:00-14:45 Lunch"]);
  });

  it("commutes take time out of work like events", () => {
    const p = plan();
    p.capacity.weekday = [12, 12, 12, 12, 12, 12, 12];
    // Thursday: 12h - tutoring 2h - two commutes 2h - lunch 45m
    expect(compileCapacity(p).find((d) => d.date === THU)!.concrete).toBeCloseTo(7.25);
  });

  it("a holiday takes the commutes with the class", () => {
    const p = plan();
    p.holidays = [{ id: "h", from: THU, to: THU, categories: ["class"], label: "" }];
    expect(timeline(p, THU)).toEqual(["14:00-14:45 Lunch"]);
  });

  it("a routine at the gym goes where the trip there and back fits, after earlier routines", () => {
    const p = plan();
    p.events.push({ id: "gym", title: "Gym", category: "sport", weekdays: [3], start: "15:00", end: "16:00", place: "gym", flex: { earlier: 60, later: 180 } });
    // routines go in order of their usual time: lunch (14:00) gets home at 16:00 first, then the gym fits with its trips
    expect(timeline(p, THU)).toEqual([
      "12:00-13:00 Commute home → uni",
      "13:00-15:00 Tutoring",
      "15:00-16:00 Commute uni → home",
      "16:00-16:45 Lunch",
      "16:45-17:00 Commute home → gym",
      "17:00-18:00 Gym",
      "18:00-18:15 Commute gym → home",
    ]);
  });

  it("lunch at home never adds a trip home just for itself: between classes it's where you are", () => {
    const p = plan();
    // back at uni at 17:00: lunch would need going home and back, so it's at uni, at the first free time
    p.events.push({ id: "lab", title: "Lab", category: "class", weekdays: [3], start: "17:00", end: "19:00", place: "uni" });
    const d = layDay(p, THU);
    expect(d.all.find((o) => o.title === "Lunch")).toMatchObject({ start: 15 * 60, away: "home" });
    expect(d.all.find((o) => o.title === "Lunch")?.stuck).toBeUndefined();
    expect(timeline(p, THU)).toEqual(["12:00-13:00 Commute home → uni", "13:00-15:00 Tutoring", "15:00-15:45 Lunch", "17:00-19:00 Lab", "19:00-20:00 Commute uni → home"]);
  });

  it("dinner at home waits for the trip back from an evening class", () => {
    const p = plan();
    p.events.push({ id: "sd", title: "SD", category: "class", weekdays: [1], start: "19:00", end: "21:00", place: "uni" });
    p.events.push({ id: "din", title: "Dinner", category: "meal", weekdays: [1], start: "20:00", end: "20:45", place: "home", flex: { earlier: 0, later: 180 } });
    expect(timeline(p, "2026-12-01")).toEqual(["14:00-14:45 Lunch", "18:00-19:00 Commute home → uni", "19:00-21:00 SD", "21:00-22:00 Commute uni → home", "22:00-22:45 Dinner"]);
  });

  it("warns when there isn't time to get there, and when a travel time is missing", () => {
    const p = plan();
    p.events.push({ id: "g", title: "Gym class", category: "sport", weekdays: [3], start: "15:15", end: "16:00", place: "gym" });
    p.places!.push({ name: "library" });
    p.events.push({ id: "lib", title: "Library", category: "", weekdays: [4], start: "10:00", end: "12:00", place: "library" });
    const w = compile({ ...p, actuals: [] }).warnings;
    expect(w.find((x) => x.startsWith("Not enough time"))).toMatch(/uni → gym takes 30m, but on Thu Dec 3 \(15m gap\)/);
    expect(w).toContain("No travel time between home and library: set one in Places (counted as no time for now).");
  });

  it("reads and prints the places section", () => {
    const text = placesToText(plan());
    expect(text).toBe("home (home)\nuni\ngym\nuni - home: 1h\ngym - home: 15m\ngym - uni: 30m");
    const r = parsePlacesText(text);
    expect(r.ok && r.value).toEqual({ places: plan().places, travel: plan().travel, commuteWork: [] });
    const bad = parsePlacesText("home (home)\nhome - beach: 2h");
    expect(!bad.ok && bad.errors[0]).toMatch(/"beach" in a travel time isn't one of the places/);
    const rooms = parsePlacesText("uni: IWM32");
    expect(!rooms.ok && rooms.errors[0]).toMatch(/no rooms any more/);
  });
});

describe("elsewhere: a task at a place stays out of the time you're somewhere else", () => {
  const where = { places: [{ name: "home", home: true }, { name: "uni" }], travel: [{ a: "home", b: "uni", minutes: 60 }] };
  const day = [
    { start: 600, end: 660, commute: { from: "home", to: "uni" } },
    { start: 1140, end: 1200, commute: { from: "uni", to: "home" } },
  ];
  it("a task at home: not while at uni or on the way", () => {
    expect(elsewhere(where, day, ["home"])).toEqual([[600, 660], [660, 1140], [1140, 1200]]);
  });
  it("a task at uni or without a place: as before", () => {
    expect(elsewhere(where, day, ["uni"])).toEqual([[600, 660], [1140, 1200]]);
    expect(elsewhere(where, day, undefined)).toEqual([]);
  });
});

describe("whereText: a commute adds to where a task can be done", () => {
  const one = [{ from: "uni", to: "home" }];
  const both = [...one, { from: "home", to: "uni" }];
  it("says nothing without a commute", () => {
    expect(whereText(["home"], undefined)).toBe(null);
    expect(whereText(undefined, [])).toBe(null);
  });
  it("anywhere, or its places, and the way", () => {
    expect(whereText(undefined, one)).toBe("Anywhere, and on the way uni → home.");
    expect(whereText(undefined, both)).toBe("Anywhere, and on the way between uni and home.");
    expect(whereText(["home"], one)).toBe("At home, and on the way uni → home.");
    expect(whereText(["home", "uni"], one)).toBe("At home or uni, and on the way uni → home.");
    expect(whereText(["home"], [...one, { from: "gym", to: "home" }])).toBe("At home, and on the way uni → home or gym → home.");
  });
});
