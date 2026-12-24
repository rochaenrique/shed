import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { addDaysRule, addEventsRule, changeDoes, editKnownChange, editRule, fromOn, readKnownChanges, readWindows, removeKnownChange, removeRule, ruleLine, setTypedChanges, toOn, typedChanges } from "./capacity-changes";

it("known changes typed as text leave the painted days as they are", () => {
  const d = emptyPlan("2026-12-07");
  d.capacity.exceptions = [
    { id: "paint-1", from: "2026-12-08", to: "2026-12-08", op: "set", value: 1, label: "" },
    { id: "trip", from: "2026-12-10", to: "2026-12-11", op: "set", value: 0, label: "Trip" },
  ];
  expect(typedChanges(d).map((e) => e.id)).toEqual(["trip"]);
  const r = readKnownChanges("2026-12-24 -2h Dinner", typedChanges(d));
  if (!r.ok) throw new Error(r.errors.join());
  setTypedChanges(d, r.value);
  expect(d.capacity.exceptions.map((e) => e.label || e.id)).toEqual(["Dinner", "paint-1"]);
  const id = d.capacity.exceptions[0].id;
  editKnownChange(d, id, changeDoes("windows"));
  expect(d.capacity.exceptions[0]).toMatchObject({ op: "windows", windows: ["09:00-12:00"], label: "Dinner" });
  removeKnownChange(d, id);
  expect(typedChanges(d)).toEqual([]);
});

it("windows that can't be read are left out; dates keep their order", () => {
  expect(readWindows("10:00 - 11:00, 9-10, 23:00-21:00,21:00-23:00")).toEqual(["10:00-11:00", "21:00-23:00"]);
  const x = { from: "2026-12-10", to: "2026-12-12" };
  expect([fromOn(x, "2026-12-14"), toOn(x, "2026-12-11"), toOn(x, "2026-12-09")]).toEqual([
    { from: "2026-12-14", to: "2026-12-14" },
    { from: "2026-12-10", to: "2026-12-11" },
    { from: "2026-12-09", to: "2026-12-09" },
  ]);
});

it("approximate rules in one line", () => {
  const d = emptyPlan("2026-12-07");
  addEventsRule(d);
  addDaysRule(d);
  expect(d.capacity.stats.map(ruleLine)).toEqual([{ name: "Dinners", cost: "2 × 2h" }, { name: "80% full days", cost: "rest 3h" }]);
  editRule(d, d.capacity.stats[0].id, { label: "" });
  expect(ruleLine(d.capacity.stats[0]).name).toBe("2 × 2h");
  removeRule(d, d.capacity.stats[0].id);
  expect(d.capacity.stats.map((r) => r.kind)).toEqual(["fraction"]);
});
