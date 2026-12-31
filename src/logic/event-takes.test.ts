import { describe, expect, it } from "vitest";
import { compileCapacity } from "@/core/compile";
import { capacityStages } from "@/core/capacity-stages";
import { holidayExample } from "@/core/examples";
import { schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { changeEventOn } from "./event-day";
import { setEventTakes, setTakesOn, takesFromList, takesTyped } from "./event-takes";
import { eventActionRows, type PaletteCtx } from "./palette-rows";
import { bufferText, giveDayHours, headText, hoursToOffer, listView } from "./list-day";
import { startWithHours } from "./plan-files";

const THU = "2026-12-10";
const hours = (p: PlanInput, date: string) => compileCapacity(p, [date])[0].concrete;

describe("what an event takes from a List day", () => {
  it("by itself, what of it is in the work hours of the day; a set time wherever it is; or nothing", async () => {
    const p = holidayExample("2026-12-07");
    // a weekly routine, 9 to 17, with every day a List day
    p.capacity.weekday = [8, 8, 8, 8, 8, 0, 0];
    p.capacity.weekGrid = Array.from({ length: 7 }, (_, d) => (d < 5 ? "0".repeat(18) + "1".repeat(16) + "0".repeat(14) : "0".repeat(48)));
    p.slots = p.eventChanges = p.reminders = [];
    p.work = [];
    delete p.dayKinds;
    const ev = (id: string, start: string, end: string) => ({ id, title: id, category: "", start, end, date: THU });
    p.events = [ev("class", "10:00", "12:00")];
    expect(hours(p, THU)).toBe(6);
    // as many as on a Timeline day
    expect(hours({ ...p, dayKind: undefined }, THU)).toBe(6);
    p.events.push(ev("dinner", "20:00", "21:30"), ev("trip", "15:00", "20:00"));
    expect(hours(p, THU)).toBe(4);
    const says = () => compileCapacity(p, [THU])[0].events.map((o) => takesFromList(p, THU, o));
    expect(says()).toEqual([120, 120, 0]);
    // Review names them
    const { sched } = { sched: await schedule(structuredClone(p), createNodeSolver(), []) };
    const stages = capacityStages(p, sched, { from: THU, to: THU }, "2026-12-07", [], (name) => ({ name }))!;
    expect(stages.steps.find((s) => s.key === "oneOff")!.parts.map((x) => [x.name, x.hours])).toEqual([["class", -2], ["trip", -2]]);
    setEventTakes(p.events[1], "all");
    expect(hours(p, THU)).toBe(2.5);
    setEventTakes(p.events[2], "none");
    expect(hours(p, THU)).toBe(4.5);
    expect(says()).toEqual([120, 0, 90]);
    // typed hours are yours: only what an event says it takes comes off them
    p.dayKinds = [{ id: "k", from: THU, to: THU, kind: "list", hours: 5 }];
    expect(hours(p, THU)).toBe(3.5);
  });
  it("in a plan of so many hours a day nothing says when you work, so nothing by itself; every time, one day only, and one day back", () => {
    const p = holidayExample("2026-12-07");
    expect(hours(p, THU)).toBe(3);
    // the call says it takes its own half hour
    expect(hours(p, "2026-12-09")).toBe(2.5);
    setEventTakes(p.events[1], 60);
    expect([hours(p, THU), hours(p, "2026-12-17")]).toEqual([2, 2]);
    setTakesOn(p, "dinner", THU, "none");
    expect([hours(p, THU), hours(p, "2026-12-17")]).toEqual([3, 2]);
    // as every time: nothing is kept for the day
    setTakesOn(p, "dinner", THU, 60);
    expect(p.eventChanges).toEqual([]);
    setEventTakes(p.events[1], "usual");
    expect(p.events[1]).not.toHaveProperty("takes");
  });
  it("another change to that day stays", () => {
    const p = holidayExample("2026-12-07");
    p.eventChanges = [{ id: "c", eventId: "dinner", date: THU, start: "19:00", end: "21:00" }];
    setTakesOn(p, "dinner", THU, 30);
    expect(p.eventChanges).toEqual([{ id: "c", eventId: "dinner", date: THU, start: "19:00", end: "21:00", takes: 30 }]);
    setTakesOn(p, "dinner", THU, "none");
    expect(p.eventChanges[0].takes).toBe("none");
    setTakesOn(p, "dinner", THU, "usual");
    expect(p.eventChanges).toEqual([{ id: "c", eventId: "dinner", date: THU, start: "19:00", end: "21:00" }]);
  });
  it("reads what is typed: a part, all of it, nothing", () => {
    expect(["30m", "2h", "0", "x", ""].map((t) => takesTyped(t, 120))).toEqual([30, "all", "none", null, "usual"]);
  });
  it("asked on its row in Today, for that day", async () => {
    const p = holidayExample("2026-12-07");
    const c = { inputs: p, update: (m: (d: PlanInput) => PlanInput | void) => void m(p), resolve: () => {}, date: THU, today: "2026-12-07", now: 600 };
    const dinner = { eventId: "dinner", title: "Family dinner", start: 1200, end: 1320 };
    await changeEventOn({ ...c, ask: async (o) => (expect(o.fields[0].value).toBe(""), ["45m"]) }, dinner, "takes");
    expect(p.eventChanges).toMatchObject([{ eventId: "dinner", date: THU, takes: 45 }]);
    await changeEventOn({ ...c, ask: async () => null }, dinner, "takes");
    expect(p.eventChanges).toHaveLength(1);
  });
  it("has its rows in the palette, on a plan with List days only", () => {
    const p = holidayExample("2026-12-07");
    const said: string[] = [];
    const ctx = (inputs: PlanInput) => ({ inputs, today: "2026-12-07", update: (m: (d: PlanInput) => PlanInput | void) => void m(inputs), say: (t: string) => said.push(t) }) as unknown as PaletteCtx;
    const rows = (inputs: PlanInput, text: string) => eventActionRows(inputs.events[1], text, ctx(inputs), () => {});
    rows(p, "30m").find((r) => r.key === "ev-takes-every")!.onPick();
    expect(p.events[1].takes).toBe(30);
    expect(said[0]).toMatch(/takes 30m from every List day/);
    rows(p, "").find((r) => r.key === "ev-takes")!.onPick();
    expect(p.events[1].takes).toBeUndefined();
    expect(rows({ ...p, dayKind: undefined }, "").some((r) => /List day/.test(r.label))).toBe(false);
  });
});

it("typed hours: the event's part comes off once, in the offer, the headline and what is planned", async () => {
  const p = holidayExample("2026-12-07");
  delete p.dayKind;
  p.replanFrom = "2026-12-09";
  const solver = createNodeSolver();
  const plan = () => schedule(structuredClone(p), solver, [], { now: { date: "2026-12-09", minute: 10 * 60 } });
  const c = { inputs: p, sched: await plan(), log: [], today: "2026-12-09", now: 10 * 60, update: (m: (d: PlanInput) => PlanInput | void) => void m(p), resolve: () => {} };
  // (as a Timeline day it has its call at 11:00, and the time around it)
  const free = c.sched.days[2].windows.reduce((h, [a, b]) => h + Math.max(0, b - Math.max(a, 600)), 0) / 60;
  expect(hoursToOffer(c, "2026-12-09")).toBe(free + 0.5);
  giveDayHours(c, ["2026-12-09"], 2);
  const v = listView(p, await plan(), [], "2026-12-09", 600, "best")!;
  expect(headText(v)).toBe("1h30 left of about 1h30");
  expect(v.rows.reduce((h, t) => h + t.left, 0)).toBe(1.5);
  expect(bufferText(v)).toBeNull();
});

it("a new plan from one number: List days of that many hours, with no end, starting today", async () => {
  let p = holidayExample("2026-12-01");
  const update = (m: (d: PlanInput) => PlanInput | void) => void (p = m(p) ?? p);
  expect(await startWithHours({ ask: async () => null, update, today: THU })).toBe(false);
  expect(p.name).toBe("Holiday");
  expect(await startWithHours({ ask: async (o) => (expect(o.check!(["0"])).toMatch(/length/), ["2h30"]), update, today: THU })).toBe(true);
  expect(p).toMatchObject({ dayKind: "list", horizon: { start: THU, rolling: true }, work: [], events: [] });
  expect(hours(p, "2026-12-13")).toBe(2.5);
});
