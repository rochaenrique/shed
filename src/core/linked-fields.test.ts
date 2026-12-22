import { expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { unlinkEdited } from "./linked-fields";
import type { PlanInput } from "./schema";

const plan = (): PlanInput => {
  const p = structuredClone(emptyPlan("2026-12-07")) as PlanInput;
  p.horizon.rolling = true;
  p.work.push({ id: "w", name: "W", color: "#fff", demand: { kind: "fixed", hours: 1 }, deadline: "2026-12-10", deadlineRef: { kind: "event", id: "e", days: -1 }, start: "2026-12-08", startRef: { kind: "event", id: "e", days: -3 } });
  p.events.push({ id: "e", title: "Bike", category: "", everyDays: 4, anchor: "2026-12-11", start: "09:00", end: "10:00", cycle: { name: "Bike", day: 0 } });
  return p;
};
const edit = (f: (p: PlanInput) => void) => {
  const next = plan();
  f(next);
  unlinkEdited(plan(), next);
  return next;
};

it("an edit that touches none of them keeps every link", () => {
  expect(edit((p) => void (p.work[0].name = "New"))).toEqual({ ...plan(), work: [{ ...plan().work[0], name: "New" }] });
});

it("what is set by hand no longer follows, and only that", () => {
  const a = edit((p) => void (p.work[0].deadline = "2026-12-15")).work[0];
  expect([a.deadline, a.deadlineRef, a.startRef]).toEqual(["2026-12-15", undefined, plan().work[0].startRef]);
  expect(edit((p) => void delete p.work[0].deadline).work[0].deadlineRef).toBeUndefined();
  expect(edit((p) => void (p.horizon.end = "2027-02-01")).horizon.rolling).toBeUndefined();
  expect(edit((p) => void (p.events[0].everyDays = 3)).events[0].cycle).toBeUndefined();
});
