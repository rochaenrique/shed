import { describe, expect, it } from "vitest";
import { occurrencesOn } from "./events";
import { emptyPlan } from "./examples";
import { commit, createTree } from "./history";
import type { PlanInput } from "./schema";
import { applyPieces, blankPlan, toPieces } from "./sync";

// the desktop (`main`) can hold an event across days: a version with one has to arrive here, not be dropped
describe("a version with an event across days", () => {
  const start = emptyPlan("2026-12-07");
  const flight: PlanInput = {
    ...start,
    events: [{ id: "fl", title: "Flight", category: "travel", date: "2026-12-11", start: "22:00", end: "05:00", endDay: 1 }],
    eventChanges: [{ id: "c", eventId: "fl", date: "2026-12-11", end: "06:00", endDay: 1, free: "02:00", freeDay: 1 }],
  };
  const before = { tree: createTree(start, 1), log: [] };
  const after = { tree: commit(before.tree, flight, { now: 2 }), log: [] };

  it("moves the phone's plan forward, whole", () => {
    const { file, incoming } = applyPieces(before, toPieces(after, "pc", "PC", 3), "phone", "apply");
    expect(incoming.nodes).toBe(1);
    expect(file.tree.head).toBe(after.tree.head);
    const got = file.tree.nodes[file.tree.head].inputs;
    expect([got.events, got.eventChanges]).toEqual([flight.events, flight.eventChanges]);
    expect(occurrencesOn(got, "2026-12-12").map((o) => [o.title, o.start, o.end])).toEqual([["Flight", 0, 6 * 60]]);
  });

  it("arrives on a device that had nothing", () => {
    const { file } = applyPieces(blankPlan(after.tree.planId), toPieces(after, "pc", "PC", 3), "phone", "apply");
    expect(Object.keys(file.tree.nodes)).toHaveLength(2);
    expect(file.tree.head).toBe(after.tree.head);
  });
});
