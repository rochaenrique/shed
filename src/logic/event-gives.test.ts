import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { giveAlike, giveInOrder, giveList, giveState, givesOn, letGive } from "./event-gives";

const event = (id: string, category: string, more = {}) => ({ id, title: id, category, start: "13:00", end: "14:00", weekdays: [0, 1, 2], ...more });
const plan = (): PlanInput => ({ ...emptyPlan("2026-12-07"), events: [event("class", "class"), event("lunch", "meal"), event("once", "meal", { date: "2026-12-08", weekdays: undefined }), event("snack", "meal"), event("gym", "sport")] as PlanInput["events"] });
const ids = (d: PlanInput) => giveList(d.events).rows.map((e) => e.id);

it("lists repeating events: those that give in order, the undecided, those that never do", () => {
  const d = plan();
  expect(ids(d)).toEqual(["lunch", "snack", "gym", "class"]);
  expect(giveState(d.events, d.events[0])).toEqual({ how: "never", length: 60, same: 0 });
  letGive(d, "gym", "skip", 1.2);
  letGive(d, "snack", "shorter");
  expect(d.events[4].give).toEqual({ how: "skip", min: 1 });
  expect(ids(d)).toEqual(["gym", "snack", "lunch", "class"]);
  giveInOrder(d, "snack", -1);
  expect(ids(d).slice(0, 2)).toEqual(["snack", "gym"]);
  giveAlike(d, "snack");
  expect(d.events.find((e) => e.id === "lunch")!.give!.how).toBe("shorter");
  expect(giveState(d.events, d.events[1]).same).toBe(1);
  letGive(d, "gym", "unset");
  expect(d.events[4]).not.toHaveProperty("give");
});

it("says on which days", () => {
  expect(givesOn({ eventId: "gym", title: "Gym", how: "unset", today: 0, hours: 1, dates: ["2026-12-09"] })).toBe("Without it: Wed Dec 9");
});
