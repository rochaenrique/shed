import { beforeEach, describe, expect, it } from "vitest";
import type { Work } from "@/core/schema";
import { toggleFold, toggleFoldAll } from "./fold";
import { extendSelection, selectedTask, selectedTasks, selectTask, toggleSelected } from "./selection";
import { collapsedIds, resetTreeState } from "./tree";

const w = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
// Thesis > [Read, Write > [Draft]], Admin > [Taxes], Call
const work = [w("Thesis"), w("Read", "Thesis"), w("Write", "Thesis"), w("Draft", "Write"), w("Admin"), w("Taxes", "Admin"), w("Call")];
const rows = work.map((x) => x.id);
const folded = () => [...collapsedIds("p")].sort();
const toggle = () => toggleFold("p", work, selectedTasks());

describe("folding groups by command", () => {
  beforeEach(() => (resetTreeState(), selectTask(null)));

  it("one group, and back; from a task in it, the group, which is then the selected one", () => {
    selectTask("Write");
    toggle();
    expect(folded()).toEqual(["Write"]);
    toggle();
    expect(folded()).toEqual([]);
    selectTask("Draft");
    toggle();
    expect(folded()).toEqual(["Write"]);
    expect(selectedTasks()).toEqual(["Write"]);
    toggle();
    expect(folded()).toEqual([]);
  });

  it("several at once; a mix folds first", () => {
    selectTask("Thesis");
    toggleSelected("Admin");
    toggle();
    expect(folded()).toEqual(["Admin", "Thesis"]);
    toggleFold("p", work, ["Admin"]);
    toggle();
    expect(folded()).toEqual(["Admin", "Thesis"]);
    toggle();
    expect(folded()).toEqual([]);
  });

  it("a range over a group and what is in it: the group folds, and what went out of sight is no longer selected", () => {
    selectTask("Thesis");
    for (const id of ["Thesis", "Read", "Write", "Draft"]) extendSelection(rows, id, 1);
    expect(selectedTasks()).toEqual(["Thesis", "Read", "Write", "Draft", "Admin"]);
    toggle();
    // Write is as it was for when Thesis opens
    expect(folded()).toEqual(["Admin", "Thesis"]);
    expect(selectedTasks()).toEqual(["Thesis", "Admin"]);
  });

  it("nothing to fold: says so by returning false", () => {
    selectTask("Call");
    expect(toggle()).toBe(false);
    expect(folded()).toEqual([]);
  });

  it("every group, and all open again; the selection goes to the project it is in", () => {
    selectTask("Draft");
    toggleFold("p", work, ["Admin"]);
    toggleFoldAll("p", work);
    expect(folded()).toEqual(["Admin", "Thesis", "Write"]);
    expect(selectedTask()).toBe("Thesis");
    toggleFoldAll("p", work);
    expect(folded()).toEqual([]);
  });
});
