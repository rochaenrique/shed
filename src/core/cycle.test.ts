import { describe, expect, it } from "vitest";
import { dayRule, parseColorRulesText, colorRulesToText } from "./color-rules";
import { addCycleEvent, cycleDate, cyclesOf, makeCycle, moveCycleEvent, newCycle, renameCycle, setCycleLength, setCycleStart } from "./cycle";
import { layDay, occurrencesOn } from "./events";
import { eventChangesToText, eventsToText, parseEventChangesText, parseEventsText } from "./events-text";
import { emptyPlan } from "./examples";
import { planToIcs } from "./ics";
import { parsePlanText, planToText } from "./plan-text";
import { labelOnly } from "./relabel";
import { PlanInputSchema, type PlanInput } from "./schema";

let n = 0;
const newId = () => `id${++n}`;
const DAYS = ["07", "08", "09", "10", "11", "12", "13", "14", "15", "16"].map((d) => `2026-12-${d}`);

/** Bike 2 days (1h30 then 1h), rest 2, from Mon Dec 7. */
function bike(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon = { start: "2026-12-07", end: "2026-12-20" };
  p.events = [
    { id: "b1", title: "Bike", category: "bike", everyDays: 4, anchor: "2026-12-07", cycle: { name: "Training", day: 0 }, start: "17:00", end: "18:30" },
    { id: "b2", title: "Bike", category: "bike", everyDays: 4, anchor: "2026-12-08", cycle: { name: "Training", day: 1 }, start: "17:00", end: "18:00" },
  ];
  return p;
}
const lengths = (p: PlanInput) => DAYS.map((d) => occurrencesOn(p, d).reduce((m, o) => m + o.end - o.start, 0));

describe("cycles", () => {
  it("goes round: two days of bike, two of rest", () => {
    expect(lengths(bike())).toEqual([90, 60, 0, 0, 90, 60, 0, 0, 90, 60]);
    expect(PlanInputSchema.safeParse(bike()).success).toBe(true);
    const [c] = cyclesOf(bike().events);
    expect(c).toMatchObject({ name: "Training", length: 4, start: "2026-12-07", ids: ["b1", "b2"] });
    expect(c.days.map((d) => d.map((e) => e.id))).toEqual([["b1"], ["b2"], [], []]);
    expect(cycleDate(c, 1, "2026-12-09")).toBe("2026-12-12");
    expect(cycleDate(c, 1, "2026-12-08")).toBe("2026-12-08");
    expect(cycleDate(c, 0, "2026-12-01")).toBe("2026-12-07");
  });

  it("takes one-off changes, holidays and date ranges as any event does", () => {
    const p = bike();
    p.eventChanges = [
      { id: "c1", eventId: "b1", date: "2026-12-11", cancel: true },
      { id: "c2", eventId: "b2", date: "2026-12-12", day: "2026-12-13" },
    ];
    p.holidays = [{ id: "h", from: "2026-12-15", to: "2026-12-15", categories: ["bike"], label: "Away" }];
    p.events[0].to = "2026-12-14";
    expect(lengths(p)).toEqual([90, 60, 0, 0, 0, 0, 60, 0, 0, 60]);
    // a routine's cycle happens only on its days, and keeps counting from its own start
    const r = bike();
    r.routines = [{ id: "r", name: "Holidays" }];
    r.ranges = [{ id: "g", routine: "r", from: "2026-12-10", to: "2026-12-13" }];
    r.events = r.events.map((e) => ({ ...e, routine: "r" }));
    expect(lengths(r)).toEqual([0, 0, 0, 0, 90, 60, 0, 0, 0, 0]);
    expect(layDay(r, "2026-12-11").all).toHaveLength(1);
  });

  it("edits by cycle keep each event's id", () => {
    const p = bike();
    const ids = ["b1", "b2"];
    expect(setCycleLength(p, ids, 1)).toBe(false);
    expect(setCycleLength(p, ids, 5)).toBe(true);
    setCycleStart(p, ids, "2026-12-09");
    expect(lengths(p)).toEqual([0, 0, 90, 60, 0, 0, 0, 90, 60, 0]);
    expect(moveCycleEvent(p, "b2", 1)).toBe(true);
    expect(p.events[1]).toMatchObject({ id: "b2", anchor: "2026-12-11", cycle: { day: 2 } });
    expect(moveCycleEvent(p, "b1", -1)).toBe(false);
    renameCycle(p, ids, "A, B");
    expect(p.events[0].cycle!.name).toBe("A  B");
    const added = addCycleEvent(p, ids, 4, () => "x");
    expect(p.events.find((e) => e.id === added)).toMatchObject({ anchor: "2026-12-13", everyDays: 5, cycle: { day: 4 } });
  });

  it("makes new ones with their own names, and turns a weekly event into one", () => {
    const p = bike();
    newCycle(p, "2026-12-07", () => "a");
    newCycle(p, "2026-12-07", () => "b");
    expect(cyclesOf(p.events).map((c) => c.name)).toEqual(["Training", "Cycle", "Cycle 2"]);
    p.events.push({ id: "g", title: "Gym", category: "", weekdays: [0], start: "10:00", end: "11:00" });
    expect(makeCycle(p, "g", "2026-12-08")).toBe(true);
    expect(p.events.at(-1)).toMatchObject({ everyDays: 4, anchor: "2026-12-08", cycle: { name: "Gym", day: 0 } });
    expect(p.events.at(-1)!.weekdays).toBeUndefined();
    expect(makeCycle(p, "g", "2026-12-08")).toBe(false);
  });

  it("round-trips through the text, keeping ids when lines move", () => {
    const p = bike();
    // the same title at the same time on both days
    p.events[1].end = "18:30";
    const text = eventsToText(p.events, p.horizon);
    expect(text).toContain("every 4 days 17:00-18:30 bike: Bike, from 2026-12-08, cycle Training day 2");
    const back = parseEventsText(text.split("\n").reverse().join("\n"), p.events, newId);
    expect(back.ok && back.value.map((e) => e.id)).toEqual(["b2", "b1"]);
    expect(back.ok && back.value[0].cycle).toEqual({ name: "Training", day: 1 });
    // a new time keeps the id too
    const edited = parseEventsText(text.replace("18:30, from", "18:30, from").replace("17:00-18:30 bike: Bike, from 2026-12-08", "16:00-17:00 bike: Bike, from 2026-12-08"), p.events, newId);
    expect(edited.ok && edited.value.map((e) => e.id)).toEqual(["b1", "b2"]);
    expect(parseEventsText("every 4 days 17:00-18:00 Bike, cycle T day 5, from 2026-12-07", [], newId).ok).toBe(false);
    expect(parseEventsText("every 4 days 17:00-18:00 Bike, cycle T day 1", [], newId).ok).toBe(false);
    // a change to one of them is told apart by its date
    const changes = [{ id: "c", eventId: "b2", date: "2026-12-12", cancel: true }];
    const ch = eventChangesToText(changes, p.events);
    const parsed = parseEventChangesText(ch, [], p.events, () => "c");
    expect(parsed).toEqual({ ok: true, value: changes });
  });

  it("goes to the calendar export date by date", () => {
    const p = bike();
    const ics = planToIcs(p, null, [], { events: true, blocks: false, markers: false, alarmMinutes: null, from: "2026-12-07", to: "2026-12-12", now: new Date("2026-12-07T00:00:00Z") });
    expect([...ics.matchAll(/UID:(\S+)/g)].map((m) => m[1])).toEqual(["event-b1-2026-12-07@shed", "event-b2-2026-12-08@shed", "event-b1-2026-12-11@shed", "event-b2-2026-12-12@shed"]);
  });
});

describe("colour rules", () => {
  const rules = [
    { id: "r1", by: "kind" as const, match: "Exam", color: "#f87171" },
    { id: "r2", by: "title" as const, match: "bike", color: "#123456" },
  ];

  it("colours a day by the first rule in the list that matches anything on it", () => {
    expect(dayRule(rules, [{ title: "Bike", category: "bike" }, { title: "Final", kind: "exam" }])?.id).toBe("r1");
    expect(dayRule(rules, [{ title: "Night bike" }])?.id).toBe("r2");
    expect(dayRule(rules, [{ title: "Lunch", category: "meal" }])).toBeUndefined();
    expect(dayRule(undefined, [])).toBeUndefined();
  });

  it("round-trips through the plan's text", () => {
    const p = { ...bike(), colorRules: rules };
    expect(colorRulesToText(rules)).toBe("kind Exam: red\ntitle bike: #123456");
    const text = planToText(p);
    const back = parsePlanText(text, { base: p, palette: ["#fff"], newId });
    expect(back.ok && back.value.colorRules).toEqual(rules);
    expect(back.ok && back.value.events.map((e) => e.id)).toEqual(["b1", "b2"]);
    expect(back.ok && planToText(back.value)).toBe(text);
    expect(parseColorRulesText("kind exam red", [], newId).ok).toBe(false);
  });

  it("changing them doesn't plan again", () => {
    const p = bike();
    expect(labelOnly(p, { ...p, colorRules: rules })).toEqual([]);
  });
});
