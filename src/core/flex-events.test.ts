import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { occurrencesOn, toClock } from "./events";
import { eventsToText, parseEventsText, parseWeekdays } from "./events-text";
import { emptyPlan } from "./examples";
import type { PlanInput } from "./schema";

const THU = "2026-12-03";

// Thursday: tutoring at uni 13:00-15:00, then a 1h commute home; lunch preferred at 14:00, may move 3h later
function plan(): PlanInput {
  const p = emptyPlan("2026-11-30");
  p.horizon.end = "2026-12-13";
  p.events = [
    { id: "tut", title: "Tutoring", category: "class", weekdays: [3], start: "13:00", end: "15:00", place: "uni", after: 60 },
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "14:00", end: "14:45", flex: { earlier: 0, later: 180 } },
    { id: "gym", title: "Gym", category: "sport", weekdays: [3], start: "18:00", end: "19:00", flex: { earlier: 30, later: 30 } },
  ];
  return p;
}
const at = (p: PlanInput, date: string) => occurrencesOn(p, date).map((o) => `${o.title} ${toClock(o.start)}-${toClock(o.end)}${o.shift ? ` (${o.shift > 0 ? "+" : ""}${o.shift}m)` : ""}`);

describe("flexible events", () => {
  it("lunch waits for the tutoring and the commute: 16:00", () => {
    expect(at(plan(), THU)).toEqual(["Tutoring 13:00-15:00", "Lunch 16:00-16:45 (+120m)", "Gym 18:00-19:00"]);
  });

  it("stays at its preferred time when it is free", () => {
    expect(at(plan(), "2026-12-02")).toEqual(["Lunch 14:00-14:45"]);
  });

  it("moves the least it can, earlier or later, around a fixed event", () => {
    const p = plan();
    p.events.push({ id: "call", title: "Call", category: "", date: THU, start: "17:45", end: "18:45" });
    // 18:00 and 18:15… are taken until 18:45; 17:30 would overlap too; the closest free start is 18:45 (+45m) — beyond ±30m, so the gym stays
    expect(at(p, THU)).toContain("Gym 18:00-19:00");
    p.events = p.events.map((e) => (e.id === "call" ? { ...e, start: "18:00", end: "18:20" } : e));
    expect(at(p, THU)).toContain("Gym 18:30-19:30 (+30m)");
  });

  it("a one-off time fixes it for that day", () => {
    const p = plan();
    p.eventChanges = [{ id: "c", eventId: "lunch", date: THU, start: "13:30", end: "14:00" }];
    expect(at(p, THU)).toContain("Lunch 13:30-14:00");
  });

  it("is an option in the events text", () => {
    const text = eventsToText(plan().events, plan().horizon);
    expect(text).toContain("Lunch, flex +3h");
    expect(text).toContain("Gym, flex ±30m");
    const r = parseEventsText("Thu 18:00-19:00 sport: Gym, flex -15m +1h", [], () => "x");
    expect(r.ok && r.value[0].flex).toEqual({ earlier: 15, later: 60 });
  });
});

describe("weekday ranges", () => {
  it("reads ranges that cover the whole week or wrap around it", () => {
    expect(parseWeekdays("Mon-Sun")).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(parseWeekdays("Mon-Fri")).toEqual([0, 1, 2, 3, 4]);
    expect(parseWeekdays("Fri-Mon")).toEqual([0, 4, 5, 6]);
    expect(parseWeekdays("Wed-Wed")).toEqual([2]);
  });
});

describe("a routine that can't move far enough", () => {
  it("stays at its time, says what it overlaps, and the plan warns once with its days", () => {
    const p = plan();
    p.events = p.events.map((e) => (e.id === "lunch" ? { ...e, flex: { earlier: 0, later: 60 } } : e));
    const lunch = occurrencesOn(p, THU).find((o) => o.title === "Lunch")!;
    expect(lunch).toMatchObject({ start: 14 * 60, stuck: "Tutoring" });
    expect(occurrencesOn(p, "2026-12-02").find((o) => o.title === "Lunch")?.stuck).toBeUndefined();
    const c = compile({ ...p, actuals: [] });
    expect(c.warnings.filter((w) => w.startsWith("Lunch"))).toEqual([
      "Lunch can't move clear of Tutoring on Thu Dec 3, Thu Dec 10 (it may move 60m later), so it overlaps. Let it move further, or fix its time on those days.",
    ]);
  });
});
