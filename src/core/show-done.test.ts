import { describe, expect, it } from "vitest";
import { doneHidden } from "./show-done";
import type { Work } from "./schema";

const w = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
// Thesis > [Read, Write > [Draft, Edit]], Admin > [Taxes]
const work: Work[] = [w("Thesis"), w("Read", "Thesis"), w("Write", "Thesis"), w("Draft", "Write"), w("Edit", "Write"), w("Admin"), w("Taxes", "Admin")];
const hidden = (...done: string[]) => [...doneHidden(work, (id) => done.includes(id))].sort();

describe("what 'show done' off leaves out", () => {
  it("nothing when nothing is done", () => {
    expect(hidden()).toEqual([]);
  });

  it("a done task, and a group only when it is done (all its parts are) with everything in it", () => {
    expect(hidden("Read")).toEqual(["Read"]);
    expect(hidden("Draft")).toEqual(["Draft"]); // Write still has Edit to do: it stays
    // the caller says a group is done when all its parts are (doneGroups): then the group and its parts go
    expect(hidden("Draft", "Edit", "Write")).toEqual(["Draft", "Edit", "Write"]);
  });

  it("a done project takes all it holds, even a part the log hasn't marked", () => {
    expect(hidden("Admin")).toEqual(["Admin", "Taxes"]);
  });
});
