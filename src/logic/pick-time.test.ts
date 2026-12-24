import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { pickOccurrence, pickOnce, timesToPick } from "./pick-time";

const TODAY = "2026-12-09";
const plan = (): PlanInput => ({
  ...emptyPlan("2026-12-07"),
  places: [{ name: "Clinic" }, { name: "Hospital" }],
  work: [
    { id: "dentist", name: "Dentist", color: "#888", demand: { kind: "fixed", hours: 1 }, setTime: {}, places: ["Clinic", "Hospital"], deadline: "2026-12-11" },
    { id: "session", name: "Session", color: "#888", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 }, pickDay: { ahead: 3 }, start: "2026-12-07" },
  ],
});

it("asks for one-off tasks, with the places still open, and for occurrences", () => {
  const asks = timesToPick(plan(), TODAY)!;
  expect(asks.once).toMatchObject([{ workId: "dentist", from: TODAY, to: "2026-12-11", places: ["Clinic", "Hospital"] }]);
  expect(asks.repeating[0]).toMatchObject({ workId: "session@2026-12-07", hours: 1 });
  expect(timesToPick({ ...plan(), work: [plan().work[0]] }, TODAY, () => true)).toBeNull();
});

it("sets the time; today is planned again from now", () => {
  const d = plan();
  pickOccurrence(d, timesToPick(d, TODAY)!.repeating[0], "2026-12-10", "17:00");
  expect(d.locks[0]).toMatchObject({ workId: "session@2026-12-07", date: "2026-12-10" });
  expect(d.replanFrom).toBeUndefined();
  pickOnce(d, "dentist", TODAY, "17:00", "Clinic", TODAY);
  expect(d.work[0]).toMatchObject({ setTime: { date: TODAY, start: "17:00" }, places: ["Clinic"] });
  expect(d.replanFrom).toBe(TODAY);
});
