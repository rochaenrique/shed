import { describe, expect, it } from "vitest";
import { compile, compileCapacity } from "./compile";
import { layDay, occurrencesOn } from "./events";
import { emptyPlan, EXAMPLES } from "./examples";
import { parsePlanText, planToText } from "./plan-text";
import { actualsToLog } from "./log";
import { weeklyReview } from "./review";
import { packingSuggestions, rangeOverlaps, routineErrors, routineOn } from "./routines";
import { parseRoutinesText, routinesToText } from "./routines-text";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();

// Dec 7 (Mon) – Dec 20 (Sun) 2026; the typical week is 6h a day
function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon = { start: "2026-12-07", end: "2026-12-20" };
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  delete p.capacity.weekGrid;
  p.events = [
    { id: "bike", title: "Ride", category: "bike", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "07:00", end: "08:00" },
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "13:00", end: "14:00" },
  ];
  p.routines = [
    { id: "trip", name: "Trip", week: { weekday: [3, 3, 3, 3, 3, 3, 3] }, tz: "America/Sao_Paulo", place: "Sao Paulo", pauses: ["bike"] },
    { id: "fam", name: "Family", week: { weekday: [1, 1, 1, 1, 1, 1, 1] } },
  ];
  p.ranges = [{ id: "r-trip", routine: "trip", from: "2026-12-10", to: "2026-12-16" }];
  return p;
}
const hoursOn = (p: PlanInput) => new Map(compileCapacity(p).map((d) => [d.date, d.concrete]));

describe("routines per date range", () => {
  it("a plan without routines compiles exactly as before, and parses without new fields", () => {
    for (const ex of EXAMPLES) {
      const p = PlanInputSchema.parse(ex.make("2026-12-07"));
      expect("routines" in p || "ranges" in p || "overlaps" in p).toBe(false);
      const days = compileCapacity(p);
      expect(days.every((d) => d.routine === undefined && d.place === undefined)).toBe(true);
    }
  });

  it("picks the routine per date: its week, zone and place; Default outside its range", () => {
    const p = plan();
    const h = hoursOn(p);
    // Default: 6h minus the ride and lunch (no grid: the day's hours include events)
    expect(h.get("2026-12-09")).toBe(4);
    // the trip: 3h minus lunch; the ride is paused, as a holiday would
    expect(h.get("2026-12-10")).toBe(2);
    const d = compileCapacity(p).find((x) => x.date === "2026-12-10")!;
    expect(d.tz).toBe("America/Sao_Paulo");
    expect(d.place).toBe("Sao Paulo");
    expect(d.routine).toEqual({ id: "trip", name: "Trip" });
    expect(compileCapacity(p).find((x) => x.date === "2026-12-17")!.routine?.id).toBe("default");
    const ride = occurrencesOn(p, "2026-12-10", true).find((o) => o.eventId === "bike");
    expect(ride?.cancelled).toBe("holiday");
  });

  it("dated changes still apply on top of a routine's day", () => {
    const p = plan();
    p.capacity.exceptions = [{ id: "x", from: "2026-12-11", to: "2026-12-11", op: "set", value: 1.5, label: "" }];
    expect(hoursOn(p).get("2026-12-11")).toBe(1.5);
    p.eventChanges = [{ id: "c", eventId: "lunch", date: "2026-12-12", cancel: true }];
    expect(hoursOn(p).get("2026-12-12")).toBe(3);
  });

  it("a range inside another wins on its days, and takes the zone and pauses of the one around it", () => {
    const p = plan();
    p.ranges!.push({ id: "r-fam", routine: "fam", from: "2026-12-12", to: "2026-12-13" });
    expect(routineOn(p, "2026-12-12").name).toBe("Family");
    expect(routineOn(p, "2026-12-14").name).toBe("Trip");
    const fam = compileCapacity(p).find((x) => x.date === "2026-12-12")!;
    expect(fam.tz).toBe("America/Sao_Paulo");
    expect(occurrencesOn(p, "2026-12-12").some((o) => o.eventId === "bike")).toBe(false);
    expect(rangeOverlaps(p)).toEqual([]);
    expect(routineErrors(p)).toEqual([]);
  });

  it("a partial overlap is an error until the user picks first, second or neither; meanwhile Default", async () => {
    const p = plan();
    p.ranges!.push({ id: "r-fam", routine: "fam", from: "2026-12-15", to: "2026-12-18" });
    expect(rangeOverlaps(p)).toMatchObject([{ first: { id: "r-trip" }, second: { id: "r-fam" }, from: "2026-12-15", to: "2026-12-16", pick: null }]);
    expect(routineOn(p, "2026-12-15")).toMatchObject({ id: "default", unresolved: [{ id: "r-trip" }, { id: "r-fam" }] });
    // the days only one range covers follow it
    expect(routineOn(p, "2026-12-14").id).toBe("trip");
    expect(routineOn(p, "2026-12-17").id).toBe("fam");
    const s = await schedule(p, solver);
    expect(s.issues.some((i) => i.severity === "error" && /Trip.*and Family.*overlap on Dec 15 – Dec 16/.test(i.message))).toBe(true);

    p.overlaps = [{ a: "r-trip", b: "r-fam", pick: "first" }];
    expect(routineOn(p, "2026-12-15").id).toBe("trip");
    expect(routineErrors(p)).toEqual([]);
    p.overlaps = [{ a: "r-trip", b: "r-fam", pick: "second" }];
    expect(routineOn(p, "2026-12-16").id).toBe("fam");
    p.overlaps = [{ a: "r-trip", b: "r-fam", pick: "neither" }];
    expect(routineOn(p, "2026-12-16").id).toBe("");
    // neither: an empty routine, no work window
    expect(hoursOn(p).get("2026-12-16")).toBe(0);
    expect(compile({ ...p, actuals: [] }).errors).toBeUndefined();
  });

  it("a range inside both overlapping ones decides its days by itself", () => {
    const p = plan();
    p.routines!.push({ id: "x", name: "X" });
    p.ranges!.push({ id: "r-fam", routine: "fam", from: "2026-12-15", to: "2026-12-18" }, { id: "r-x", routine: "x", from: "2026-12-15", to: "2026-12-16" });
    expect(rangeOverlaps(p)).toEqual([]);
    expect(routineOn(p, "2026-12-16").id).toBe("x");
    // without a week of its own: the Default week
    expect(routineOn(p, "2026-12-16").week.weekday).toEqual([6, 6, 6, 6, 6, 6, 6]);
  });

  it("a routine's events happen only on its days; every N days counts from its range's start", () => {
    const p = plan();
    p.events.push({ id: "gym", title: "Gym", category: "gym", everyDays: 2, routine: "trip", start: "18:00", end: "19:00" });
    const gymDays = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-17"].filter((d) => layDay(p, d).all.some((o) => o.eventId === "gym"));
    expect(gymDays).toEqual(["2026-12-10", "2026-12-12"]);
    // an anchor of its own
    p.events[2].anchor = "2026-12-11";
    expect(layDay(p, "2026-12-11").all.some((o) => o.eventId === "gym")).toBe(true);
    expect(layDay(p, "2026-12-10").all.some((o) => o.eventId === "gym")).toBe(false);
    // plan-wide, every 3 days from the plan's start
    p.events.push({ id: "w", title: "Wash", category: "", everyDays: 3, start: "20:00", end: "20:30" });
    expect(["2026-12-07", "2026-12-08", "2026-12-10"].map((d) => layDay(p, d).all.some((o) => o.eventId === "w"))).toEqual([true, false, true]);
    expect(PlanInputSchema.safeParse(p).success).toBe(true);
  });

  it("pauses name events by id too", () => {
    const p = plan();
    p.routines![0].pauses = ["lunch"];
    expect(occurrencesOn(p, "2026-12-11", true).find((o) => o.eventId === "lunch")?.cancelled).toBe("holiday");
    expect(occurrencesOn(p, "2026-12-11", true).find((o) => o.eventId === "bike")?.cancelled).toBeUndefined();
  });

  it("a trip's travel days: free time from arriving, until leaving", () => {
    const p = plan();
    p.routines![0].week = { weekday: [0, 0, 0, 0, 0, 0, 0], weekGrid: Array(7).fill("0".repeat(16) + "1".repeat(30) + "00") };
    p.ranges![0] = { ...p.ranges![0], arrive: "17:00", leave: "12:00" };
    const days = new Map(compileCapacity(p).map((d) => [d.date, d]));
    // 08:00–23:00 minus lunch; the first day only from 17:00, the last until 12:00
    expect(days.get("2026-12-11")!.concrete).toBe(14);
    expect(days.get("2026-12-10")!.windows).toEqual([[17 * 60, 23 * 60]]);
    expect(days.get("2026-12-16")!.windows).toEqual([[8 * 60, 12 * 60]]);
  });

  it("offers a packing task the day before a trip, until there is one or it's turned down", () => {
    const p = plan();
    expect(packingSuggestions(p)).toMatchObject([{ name: "Pack for Sao Paulo", due: "2026-12-09" }]);
    p.work.push({ id: "pk", name: "Pack for Sao Paulo", color: "#fff", demand: { kind: "fixed", hours: 1 }, deadline: "2026-12-09" });
    expect(packingSuggestions(p)).toEqual([]);
    p.work = [];
    p.ranges![0].noPacking = true;
    expect(packingSuggestions(p)).toEqual([]);
  });
});

describe("routines in the plan's text", () => {
  const text = (p: PlanInput) => planToText(p);
  const opts = (base?: PlanInput) => ({ palette: ["#60a5fa"], newId: (() => { let n = 0; return () => `n${n++}`; })(), ...(base && { base }) });

  it("prints a # routines section and reads it back the same", () => {
    const p = plan();
    p.routines![1].week = { weekday: [0, 0, 0, 0, 0, 0, 0], weekGrid: [...Array(5).fill("0".repeat(18) + "1".repeat(8) + "0".repeat(22)), ...Array(2).fill("0".repeat(48))] };
    p.routines![1].week.weekday = [4, 4, 4, 4, 4, 0, 0];
    p.ranges!.push({ id: "r-fam", routine: "fam", from: "2026-12-15", to: "2026-12-18", label: "Grandma", arrive: "10:00", noPacking: true });
    p.overlaps = [{ a: "r-trip", b: "r-fam", pick: "second" }];
    p.events.push({ id: "gym", title: "Gym", category: "gym", everyDays: 2, routine: "trip", start: "18:00", end: "19:00", flex: { earlier: 120, later: 120 } });
    const t = text(p);
    expect(t).toContain(`# routines
Trip
  at: Sao Paulo
  tz: America/Sao_Paulo
  pauses: bike
  daily 3h
  every 2 days 18:00-19:00 gym: Gym, flex ±2h
  from 2026-12-10 to 2026-12-16
Family
  Mon-Fri 09:00-13:00
  Sat, Sun off
  from 2026-12-15 10:00 to 2026-12-18, Grandma, no packing
overlap Trip & Family: Family`);
    expect(t).not.toMatch(/# events[\s\S]*Gym/);
    const back = parsePlanText(t, opts(p));
    if (!back.ok) throw new Error(back.errors.join("\n"));
    expect(text(back.value)).toBe(t);
    expect(back.value.routines).toEqual(p.routines);
    expect(back.value.ranges).toEqual(p.ranges);
    expect(back.value.overlaps).toEqual(p.overlaps);
    expect(back.value.events.find((e) => e.title === "Gym")).toEqual(p.events[2]);
    // without a base: new ids, the same plan
    const fresh = parsePlanText(t, opts());
    if (!fresh.ok) throw new Error(fresh.errors.join("\n"));
    expect(text(fresh.value)).toBe(t);
  });

  it("pauses an event by its title, and names ranges by their dates when a routine has several", () => {
    const p = plan();
    p.routines![0].pauses = ["bike", "lunch"];
    p.ranges!.push({ id: "r2", routine: "trip", from: "2026-12-18", to: "2026-12-19" }, { id: "r3", routine: "fam", from: "2026-12-16", to: "2026-12-18" });
    p.overlaps = [
      { a: "r-trip", b: "r3", pick: "neither" },
      { a: "r3", b: "r2", pick: "first" },
    ];
    const t = routinesToText(p);
    expect(t).toContain(`pauses: bike, "Lunch"`);
    expect(t).toContain("overlap Trip 2026-12-10..2026-12-16 & Family: neither");
    expect(t).toContain("overlap Family & Trip 2026-12-18..2026-12-19: Family");
    const back = parseRoutinesText(t, p, p.horizon, p.events, () => "new");
    if (!back.ok) throw new Error(back.errors.join("\n"));
    expect(back.value.overlaps).toEqual(p.overlaps);
    expect(back.value.routines[0].pauses).toEqual(["bike", "lunch"]);
  });

  it("reports what it can't read", () => {
    const p = plan();
    const r = parseRoutinesText("  daily 3h\nTrip\n  tz: Nowhere/Land\n  from 2026-12-10 to 2026-12-01\nTrip\noverlap Trip & Nope: Trip", p, p.horizon, p.events, () => "new");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join("\n")).toMatch(/Line 1: start with the routine's name/);
    expect(r.errors.join("\n")).toMatch(/Line 3: "Nowhere\/Land" isn't a time zone/);
    expect(r.errors.join("\n")).toMatch(/Line 4: .* not a valid date range/);
    expect(r.errors.join("\n")).toMatch(/Line 5: there are two routines called "Trip"/);
    expect(r.errors.join("\n")).toMatch(/Line 6: /);
  });

  it("every examples' text is unchanged (no # routines without routines)", () => {
    for (const ex of EXAMPLES) expect(planToText(PlanInputSchema.parse(ex.make("2026-12-07")))).not.toContain("# routines");
  });
});

describe("routine edits on the calendar", () => {
  const ids = () => {
    let n = 0;
    return () => `e${n++}`;
  };
  it("a range nests or overlaps as made; the same dates replace; Default trims; removing drops its choices", async () => {
    const { applyEdit } = await import("./schedule-edits");
    const p = plan();
    const id = ids();
    applyEdit(p, { kind: "follow-routine", from: "2026-12-12", to: "2026-12-13", routine: "fam" }, id);
    expect(p.ranges!.map((r) => [r.routine, r.from, r.to])).toEqual([
      ["trip", "2026-12-10", "2026-12-16"],
      ["fam", "2026-12-12", "2026-12-13"],
    ]);
    applyEdit(p, { kind: "follow-routine", from: "2026-12-12", to: "2026-12-13", routine: "new", newName: "Grandma" }, id);
    expect(p.routines!.map((r) => r.name)).toEqual(["Trip", "Family", "Grandma"]);
    expect(p.ranges!.map((r) => routineOn(p, r.from).name)).toEqual(["Trip", "Grandma"]);
    applyEdit(p, { kind: "follow-routine", from: "2026-12-15", to: "2026-12-18", routine: "fam" }, id);
    const late = p.ranges!.find((r) => r.from === "2026-12-15")!;
    applyEdit(p, { kind: "overlap", a: "r-trip", b: late.id, pick: "second" }, id);
    expect(routineOn(p, "2026-12-16").name).toBe("Family");
    applyEdit(p, { kind: "remove-range", id: late.id }, id);
    expect(p.overlaps).toBeUndefined();
    applyEdit(p, { kind: "follow-routine", from: "2026-12-09", to: "2026-12-12", routine: "default" }, id);
    expect(p.ranges!.map((r) => [r.from, r.to])).toEqual([
      ["2026-12-13", "2026-12-16"],
      ["2026-12-13", "2026-12-13"],
    ]);
  });

  it("Review gives the week by routine: days, planned and done (D3)", async () => {
    const p = PlanInputSchema.parse(plan());
    p.work = [{ id: "w", name: "Essay", color: "#888", demand: { kind: "fixed", hours: 40 }, priority: 1 } as PlanInput["work"][number]];
    const s = await schedule(p, solver);
    const log = actualsToLog([{ workId: "w", date: "2026-12-11", hours: 2 }]);
    const r = weeklyReview(p, s, log, "2026-12-07", "2026-12-12");
    expect(r.routines.map((x) => [x.name, x.days])).toEqual([["Default", 3], ["Trip", 4]]);
    expect(r.routines[1].actual).toBe(2);
    expect(r.routines[1].planned).toBeGreaterThan(0);
    expect(r.routines[1].planned / 4).toBeLessThan(r.routines[0].planned / 3);
  });

  it("a routine's place is home for its days: commutes start there; a place the plan doesn't list has none", () => {
    const p = PlanInputSchema.parse(plan());
    p.places = [{ name: "home", home: true }, { name: "uni" }, { name: "flat" }];
    p.travel = [{ a: "home", b: "uni", minutes: 30 }, { a: "flat", b: "uni", minutes: 10 }];
    p.events.push({ id: "cls", title: "Class", category: "class", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "10:00", end: "12:00", place: "uni" });
    p.routines!.push({ id: "fl", name: "Flat", place: "flat" });
    p.ranges!.push({ id: "r-fl", routine: "fl", from: "2026-12-17", to: "2026-12-18" });
    const trip = (d: string) => layDay(p, d).commutes.map((c) => `${c.commute!.from}>${c.commute!.to} ${c.end - c.start}`);
    expect(trip("2026-12-08")).toEqual(["home>uni 30", "uni>home 30"]);
    expect(trip("2026-12-17")).toEqual(["flat>uni 10", "uni>flat 10"]);
    // Sao Paulo isn't one of the plan's places: you're away, no commutes
    expect(trip("2026-12-12")).toEqual([]);
  });

  it("where: a task only gets days you're there; none left is a warning", async () => {
    const p = PlanInputSchema.parse(plan());
    p.work = [
      { id: "bike", name: "Clean the bike", color: "#888888", demand: { kind: "fixed", hours: 6 }, where: ["home"] },
      { id: "read", name: "Read", color: "#888888", demand: { kind: "fixed", hours: 3 }, where: ["Trip"], deadline: "2026-12-09" },
    ] as PlanInput["work"];
    const c = compile({ ...p, actuals: [] });
    const days = (id: string) => c.buckets.find((b) => b.bucket.id === id)!.days.map((d) => c.days[d].date);
    expect(days("bike").some((d) => d >= "2026-12-10" && d <= "2026-12-16")).toBe(false);
    expect(days("bike")).toContain("2026-12-09");
    expect(days("read")).toEqual([]);
    expect(c.warnings.join(" ")).toMatch(/Read: no day in its window is Trip/);
    const text = planToText(p);
    expect(text).toContain("where: home");
    const back = parsePlanText(text, { palette: ["#888888"], newId: () => "n" });
    expect(back.ok && back.value.work.find((w) => w.name === "Clean the bike")?.where).toEqual(["home"]);
  });
});
