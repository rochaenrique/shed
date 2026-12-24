import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { appendGenerator, changeGenerator, clearGenerators, generatorRows, removeGenerator } from "./event-generates";

function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.events = [{ id: "fly", title: "Flight", category: "travel", date: "2026-12-12", start: "22:00", end: "05:00", endDay: 1, generates: [{ name: "Unpack", hours: 1, min: 0.5, from: 1, to: 1, edge: "end" }, { name: "Look back", hours: 1, from: 0, to: 3 }] }] as PlanInput["events"];
  return p;
}

it("a row says how many days before or after, and the day it lands on; a longer window is in words", () => {
  const [unpack, back] = generatorRows(plan().events[0]);
  // the flight ends on the 13th
  expect(unpack).toMatchObject({ tag: "0", day: { days: 1, edge: "end", side: "after", on: true }, lands: "Dec 14" });
  expect(back.day).toBeUndefined();
  expect(back.window).toEqual(expect.any(String));
});

it("rows are changed by their place, and keep the names their tasks go by", () => {
  const d = plan();
  const gens = () => d.events[0].generates;
  changeGenerator(d, "fly", 0, { days: 2, on: true });
  changeGenerator(d, "fly", 0, { side: "before" });
  changeGenerator(d, "fly", 0, { hours: 3 });
  expect(gens()![0]).toEqual({ id: "0", name: "Unpack", hours: 3, from: -2, to: -2, edge: "end" });
  // none back is 0, not -0
  changeGenerator(d, "fly", 0, { days: 0, on: false });
  expect(Object.is(gens()![0].from, 0)).toBe(true);
  appendGenerator(d, "fly");
  removeGenerator(d, "fly", 0);
  expect(gens()!.map((g) => [g.id === "1", g.name])).toEqual([[true, "Look back"], [false, "Pack"]]);
  clearGenerators(d, "fly");
  expect("generates" in d.events[0]).toBe(false);
  // the last row gone leaves nothing behind
  appendGenerator(d, "fly");
  removeGenerator(d, "fly", 0);
  expect("generates" in d.events[0]).toBe(false);
});
