import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { addCycle, addToCycleDay, cycleCard, cyclesIn, lengthenCycle, moveInCycle, nameCycle, placeInCycle, putInCycle, removeCycle, removeFromCycle, startCycleOn } from "./cycles";

/** A cycle of four days from Monday 7 Dec, with rides on days 1 and 2. */
function plan() {
  const d = emptyPlan("2026-12-07");
  d.horizon = { start: "2099-12-07", end: "2100-01-31" };
  addCycle(d, d, "a");
  addToCycleDay(d, ["a"], 1, "b");
  return d;
}
const only = (d: ReturnType<typeof plan>) => cyclesIn(d.events)[0];

describe("cycles", () => {
  it("a new one starts with the plan when that is to come; its card says what is on each day and when it's next", () => {
    const d = plan();
    expect(only(d)).toMatchObject({ name: "Cycle", length: 4, start: "2099-12-07", ids: ["a", "b"] });
    const card = cycleCard(only(d), "2099-12-08");
    expect(card.lastUsed).toBe(2);
    expect(card.days.map((x) => [x.events.map((e) => e.id).join(), x.next, x.nextDay])).toEqual([
      ["a", "Dec 11", "Fri 11"],
      ["b", "Dec 8", "Tue 8"],
      ["", "Dec 9", "Wed 9"],
      ["", "Dec 10", "Thu 10"],
    ]);
    expect(card.nextTurn).toBe("Dec 11");
    expect(placeInCycle(d.events, "b", "2099-12-09")).toEqual({ day: 2, of: 4, name: "Cycle", next: "Dec 12" });
    expect(placeInCycle(d.events, "gone", "2099-12-09")).toBeNull();
  });

  it("is renamed, moved, made longer; never shorter than what is on it", () => {
    const d = plan();
    nameCycle(d, ["a", "b"], "Bike");
    startCycleOn(d, ["a", "b"], "2099-12-10");
    lengthenCycle(d, ["a", "b"], 1);
    expect(only(d)).toMatchObject({ name: "Bike", start: "2099-12-10", length: 4 });
    lengthenCycle(d, ["a", "b"], 3);
    moveInCycle(d, "b", 1);
    moveInCycle(d, "b", 1);
    expect(only(d).days.map((x) => x.map((e) => e.id))).toEqual([["a"], [], ["b"]]);
  });

  it("goes with its events and their changes", () => {
    const d = plan();
    d.eventChanges = [{ id: "c", eventId: "b", date: "2099-12-08", cancel: true }];
    removeFromCycle(d, "b");
    expect([d.events.map((e) => e.id), d.eventChanges]).toEqual([["a"], []]);
    removeCycle(d, ["a"]);
    expect(d.events).toEqual([]);
  });

  it("a weekly event becomes its day 1", () => {
    const d = plan();
    d.events = [{ id: "run", title: "Run", category: "", weekdays: [1], start: "07:00", end: "08:00" }];
    putInCycle(d, d, "run");
    expect(d.events[0]).toMatchObject({ everyDays: 4, anchor: "2099-12-07", cycle: { name: "Run", day: 0 } });
    expect(d.events[0].weekdays).toBeUndefined();
  });
});
