import { describe, expect, it } from "vitest";
import { compileCapacity } from "./compile";
import { homeBetween, tripNamed, tripOf, tripProblem } from "./day-trips";
import { commutesOn, layDay, toClock } from "./events";
import { eventChangesToText, parseEventChangesText } from "./events-text";
import { emptyPlan } from "./examples";
import { elsewhere } from "./places";
import { schedule } from "./schedule";
import { parseScheduleCommand } from "./schedule-command";
import { applyEdit, describeEdit } from "./schedule-edits";
import { PlanInputSchema, type EventChange, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const THU = "2026-12-03";
const TODAY = "2026-12-01";

// home and uni 1h away, the gym 15m from home and 30m from uni; on Thursdays SO at uni 9-11
function plan(change?: Partial<EventChange>, more: PlanInput["events"] = []): PlanInput {
  const p = emptyPlan("2026-11-30");
  p.horizon.end = "2026-12-13";
  p.places = [{ name: "home", home: true }, { name: "uni" }, { name: "gym" }];
  p.travel = [
    { a: "uni", b: "home", minutes: 60 },
    { a: "gym", b: "home", minutes: 15 },
    { a: "gym", b: "uni", minutes: 30 },
  ];
  p.events = [{ id: "so", title: "SO", category: "class", weekdays: [3], start: "09:00", end: "11:00", place: "uni" }, ...more];
  if (change) p.eventChanges = [{ id: "c", eventId: "so", date: THU, ...change }];
  return p;
}
const lunch = { id: "lunch", title: "Lunch", category: "meal", weekdays: [3], start: "13:00", end: "13:45", place: "home", flex: { earlier: 60, later: 120 } };
const late = (start = "17:00", end = "19:00", place = "uni") => ({ id: "irm", title: "IRM", category: "class", weekdays: [3], start, end, place });
const timeline = (p: PlanInput, date = THU) => {
  const d = layDay(p, date);
  return [...d.all.filter((o) => !o.cancelled), ...d.commutes].sort((a, b) => a.start - b.start).map((o) => `${toClock(o.start)}-${toClock(o.end)} ${o.title}${o.away ? " (not at home)" : ""}`);
};
const trips = (p: PlanInput) => commutesOn(p, THU).map((c) => tripOf(p, THU, c));
const ok = (r: ReturnType<typeof parseScheduleCommand>) => (r.ok ? r.edits : r.error);

describe("one day's trips", () => {
  it("leaves at the time said, not when the class ends; the days after are as usual", () => {
    const p = plan({ leave: "18:00" });
    expect(timeline(p)).toEqual(["08:00-09:00 Commute home → uni", "09:00-11:00 SO", "18:00-19:00 Commute uni → home"]);
    expect(timeline(p, "2026-12-10")).toEqual(["08:00-09:00 Commute home → uni", "09:00-11:00 SO", "11:00-12:00 Commute uni → home"]);
  });

  it("the stay takes no time by itself: the day has the same hours, and lunch goes where you are", () => {
    const week = (p: PlanInput) => ((p.capacity.weekday = [12, 12, 12, 12, 12, 12, 12]), p);
    const hours = (p: PlanInput) => compileCapacity(week(p)).find((d) => d.date === THU)!.concrete;
    expect(hours(plan({ leave: "18:00" }))).toBeCloseTo(hours(plan()));
    expect(timeline(plan({ leave: "18:00" }, [lunch]))).toEqual(["08:00-09:00 Commute home → uni", "09:00-11:00 SO", "13:00-13:45 Lunch (not at home)", "18:00-19:00 Commute uni → home"]);
  });

  it("while you stay, work for uni can go there and work for home can't", () => {
    const at = (place: string) => elsewhere(plan({ leave: "18:00" }), commutesOn(plan({ leave: "18:00" }), THU), [place]).map(([a, b]) => `${toClock(a)}-${toClock(b)}`);
    expect(at("home")).toEqual(["08:00-09:00", "09:00-18:00", "18:00-19:00"]);
    // (on the way it's at neither)
    expect(at("uni")).toEqual(["08:00-09:00", "18:00-19:00"]);
  });

  it("the plan uses it: work that needs uni goes after the class, before you leave", async () => {
    const work = [{ id: "lab", name: "Lab report", color: "#888", demand: { kind: "fixed" as const, hours: 3 }, start: THU, deadline: THU, places: ["uni"] }];
    const solve = async (change?: Partial<EventChange>) => {
      const p = PlanInputSchema.parse({ ...plan(change), work, capacity: { ...plan().capacity, weekday: [0, 0, 0, 8, 0, 0, 0], weekGrid: Array.from({ length: 7 }, (_, d) => (d === 3 ? "0".repeat(18) + "1".repeat(22) + "0".repeat(8) : "0".repeat(48))) } });
      const s = await schedule(p, createNodeSolver());
      return s.days.find((d) => d.date === THU)!.sessions.map((x) => [x.start, x.start + x.duration]);
    };
    const at = await solve({ leave: "18:00" });
    expect(at.reduce((n, [a, b]) => n + b - a, 0)).toBeCloseTo(3);
    expect(at.every(([a, b]) => a >= 11 && b <= 18)).toBe(true);
  });

  it("sets off earlier and is there from then on", () => {
    const p = plan({ setOff: "07:00" });
    expect(timeline(p)[0]).toBe("07:00-08:00 Commute home → uni");
    expect(elsewhere(p, commutesOn(p, THU), ["home"])[1].map(toClock)).toEqual(["08:00", "11:00"]);
  });

  it("goes home between two classes when told to, and lunch is at home then", () => {
    expect(timeline(plan(undefined, [late(), lunch]))).toEqual(["08:00-09:00 Commute home → uni", "09:00-11:00 SO", "13:00-13:45 Lunch (not at home)", "17:00-19:00 IRM", "19:00-20:00 Commute uni → home"]);
    expect(timeline(plan({ homeAfter: true }, [late(), lunch]))).toEqual([
      "08:00-09:00 Commute home → uni",
      "09:00-11:00 SO",
      "11:00-12:00 Commute uni → home",
      "13:00-13:45 Lunch",
      "16:00-17:00 Commute home → uni",
      "17:00-19:00 IRM",
      "19:00-20:00 Commute uni → home",
    ]);
  });

  it("stays, then goes home in between", () => {
    expect(timeline(plan({ leave: "12:30", homeAfter: true }, [late()]))).toContain("12:30-13:30 Commute uni → home");
  });

  it("what can't be changes nothing: leaving before it ends, setting off too late", () => {
    expect(timeline(plan({ leave: "10:00", setOff: "08:30" }))).toEqual(timeline(plan()));
  });

  it("a cancelled class takes its trips with it", () => {
    expect(timeline(plan({ cancel: true, leave: "18:00" }))).toEqual([]);
  });

  it("each commute knows the choice about it, and its usual time", () => {
    expect(trips(plan({ leave: "18:00" }))).toMatchObject([
      { field: "setOff", eventId: "so", title: "SO", at: 8 * 60, usual: 8 * 60 },
      { field: "leave", eventId: "so", title: "SO", at: 18 * 60, usual: 11 * 60, minutes: 60 },
    ]);
    // to the gym after class: still about when you leave uni
    expect(trips(plan(undefined, [late("15:00", "16:00", "gym")]))[1]).toMatchObject({ field: "leave", eventId: "so", to: "gym", next: "IRM", at: 11 * 60 });
  });

  it("says why a time can't be", () => {
    const p = plan(undefined, [late("15:00", "16:00", "gym")]);
    const [out, on] = trips(p);
    expect(tripProblem(p, THU, out!, 9 * 60)).toMatch(/after 08:00 gets you there late/);
    expect(tripProblem(p, THU, on!, 10 * 60)).toMatch(/until 11:00/);
    expect(tripProblem(p, THU, on!, 14 * 60 + 45)).toMatch(/IRM late/);
    expect(tripProblem(p, THU, on!, 14 * 60 + 30)).toBeNull();
    const two = plan(undefined, [{ ...lunch, start: "06:30", end: "07:15", flex: undefined }]);
    expect(tripProblem(two, THU, trips(two)[0]!, 7 * 60)).toMatch(/at home until later/);
    expect(tripProblem(two, THU, trips(two)[0]!, 7 * 60 + 15)).toBeNull();
  });

  it("offers home in between only when there's time for it, and says when it's on", () => {
    expect(homeBetween(plan(undefined, [late()]), THU)).toEqual([{ eventId: "so", on: false, home: "home", from: 12 * 60, to: 16 * 60 }]);
    expect(homeBetween(plan(undefined, [late("13:15", "14:00")]), THU)).toEqual([]);
    expect(homeBetween(plan(), THU)).toEqual([]);
    expect(homeBetween(plan({ homeAfter: true }, [late()]), THU)).toMatchObject([{ eventId: "so", on: true }]);
  });

  it("an edit sets and clears them, keeping what else the day has", () => {
    const p = plan({ place: "gym" });
    let n = 0;
    const edit = (e: Parameters<typeof applyEdit>[1]) => applyEdit(p, e, () => `n${n++}`);
    edit({ kind: "trip", eventId: "so", date: THU, leave: "18:00" });
    expect(p.eventChanges[0]).toMatchObject({ place: "gym", leave: "18:00" });
    edit({ kind: "trip", eventId: "so", date: THU, leave: null });
    expect(PlanInputSchema.parse(p).eventChanges[0]).toEqual({ id: "c", eventId: "so", date: THU, place: "gym" });
    const q = plan();
    applyEdit(q, { kind: "trip", eventId: "so", date: THU, home: true }, () => "x");
    applyEdit(q, { kind: "trip", eventId: "so", date: THU, home: false }, () => "x");
    expect(q.eventChanges).toEqual([]);
    expect(describeEdit(q, { kind: "trip", eventId: "so", date: THU, leave: "18:00" })).toBe("Leave at 18:00 after SO on Thu Dec 3");
  });

  it("as text, both ways, beside any other change", () => {
    const p = plan();
    for (const line of ["2026-12-03 SO: leave at 18:00", "2026-12-03 SO: set off at 07:00 · leave at 18:00 · home after", "2026-12-03 SO: 10:00-12:00 · in gym · set off at 07:00 · work from 11:00"]) {
      const r = parseEventChangesText(line, [], p.events, () => "x");
      expect(r.ok && eventChangesToText(r.value, p.events)).toBe(line);
    }
    const bad = parseEventChangesText("2026-12-03 SO: leave at late", [], p.events, () => "x");
    expect(bad.ok ? "" : bad.errors[0]).toMatch(/needs a time/);
  });

  it("typed: leave uni at 18:00 Thu, leave home at 7 Thu, set off at 7:00 Thu", () => {
    const p = plan();
    expect(ok(parseScheduleCommand("leave uni at 18:00 Thu", p, TODAY))).toEqual([{ kind: "trip", eventId: "so", date: THU, leave: "18:00" }]);
    expect(ok(parseScheduleCommand("leave at 18 on Thu", p, TODAY))).toEqual([{ kind: "trip", eventId: "so", date: THU, leave: "18:00" }]);
    expect(ok(parseScheduleCommand("leave home at 7 Thu", p, TODAY))).toEqual([{ kind: "trip", eventId: "so", date: THU, setOff: "07:00" }]);
    expect(ok(parseScheduleCommand("set off at 7:00 Thu", p, TODAY))).toEqual([{ kind: "trip", eventId: "so", date: THU, setOff: "07:00" }]);
    // its usual time takes the choice back
    expect(ok(parseScheduleCommand("leave uni at 11:00 Thu", plan({ leave: "18:00" }), TODAY))).toEqual([{ kind: "trip", eventId: "so", date: THU, leave: null }]);
    expect(ok(parseScheduleCommand("leave uni at 18:00", p, TODAY))).toMatch(/don't leave uni/);
    expect(ok(parseScheduleCommand("leave mars at 18:00 Thu", p, TODAY))).toMatch(/no place called “mars”/);
    expect(ok(parseScheduleCommand("leave uni at 10:00 Thu", p, TODAY))).toMatch(/until 11:00/);
    expect(tripNamed(p, "2026-12-02", undefined)).toBe("No trip that day.");
  });
});
