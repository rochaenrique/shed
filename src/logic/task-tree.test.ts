import { describe, expect, it } from "vitest";
import type { Work } from "@/core/schema";
import { keyMove, moveIn, taskTree } from "./task-tree";

const w = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
// Thesis > [Read, Write > [Draft]], Admin > [Taxes]
const work: Work[] = [w("Thesis"), w("Read", "Thesis"), w("Write", "Thesis"), w("Draft", "Write"), w("Admin"), w("Taxes", "Admin")];
const tree = (collapsed: string[] = [], search = "") => taskTree(work, new Set(collapsed), search);

describe("the task tree's rows and moves", () => {
  it("leaves out what is folded, and opens the groups of what a search is on", () => {
    expect(tree(["Thesis"]).rows.map((r) => `${r.depth} ${r.w.id}`)).toEqual(["0 Thesis", "0 Admin", "1 Taxes"]);
    const found = tree(["Thesis", "Write", "Admin"], " DRAFT ");
    expect(found.matchIds).toEqual(["Draft"]);
    expect(found.rows.map((r) => r.w.id)).toEqual(["Thesis", "Read", "Write", "Draft", "Admin"]);
  });

  it("shows a task whose group is gone at the top level", () => {
    expect(taskTree([w("Lost", "gone")], new Set(), "").rows).toEqual([{ w: w("Lost", "gone"), depth: 0 }]);
  });

  it("says where a move key takes a row, and null at the ends", () => {
    expect(keyMove(tree(), "Write", "up", ["Write"])).toEqual({ ids: ["Write"], place: { parent: "Thesis", before: "Read" } });
    expect(keyMove(tree(), "Write", "nest", ["Write"])).toEqual({ ids: ["Write"], place: { parent: "Read", before: undefined } });
    expect(keyMove(tree(), "Write", "unnest", ["Write"])).toEqual({ ids: ["Write"], place: { parent: undefined, before: "Admin" } });
    expect(keyMove(tree(), "Read", "nest", ["Read"])).toBeNull();
    expect(keyMove(tree(), "Thesis", "unnest", ["Thesis"])).toBeNull();
    // the selected set only when it's siblings of this one
    expect(keyMove(tree(), "Write", "unnest", ["Write", "Taxes"])!.ids).toEqual(["Write"]);
  });

  it("opens and names the group tasks go into, and refuses their own parts", () => {
    expect(moveIn(tree(), ["Taxes"], { parent: "Write", before: undefined })).toEqual({ open: new Set(["Write", "Thesis"]), to: "Write" });
    expect(moveIn(tree(), ["Draft"], { parent: undefined, before: undefined })).toEqual({ open: new Set(), to: "the top level" });
    expect(moveIn(tree(), ["Read"], { parent: "Thesis", before: undefined })!.to).toBeNull();
    expect(moveIn(tree(), ["Thesis"], { parent: "Write", before: undefined })).toBeNull();
    expect(moveIn(tree(), ["Read"], { parent: "Thesis", before: "Read" })).toBeNull();
  });
});
