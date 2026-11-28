import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { canRedo, checkout, children, commit, createBranch, createTree, redo, undo } from "./history";

const p = (name: string) => ({ ...emptyPlan("2026-12-07"), name });

describe("version tree", () => {
  it("undo then edit branches off without losing the future", () => {
    let t = createTree(p("a"), 0);
    t = commit(t, p("b"), { now: 10_000 });
    const b = t.head;
    t = undo(t);
    t = commit(t, p("c"), { now: 20_000 });
    expect(t.nodes[b]).toBeDefined();
    const root = t.nodes[t.head].parentId!;
    expect(children(t, root).map((n) => n.inputs.name)).toEqual(["b", "c"]);
  });

  it("redo follows the most recently visited child", () => {
    let t = createTree(p("a"), 0);
    t = commit(t, p("b"), { now: 10_000 });
    t = undo(t);
    t = commit(t, p("c"), { now: 20_000 });
    t = undo(t);
    expect(canRedo(t)).toBe(true);
    expect(redo(t).nodes[redo(t).head].inputs.name).toBe("c");
  });

  it("coalesces rapid edits with the same key", () => {
    let t = createTree(p("a"), 0);
    t = commit(t, p("b1"), { coalesceKey: "slider", now: 10_000 });
    t = commit(t, p("b2"), { coalesceKey: "slider", now: 10_300 });
    t = commit(t, p("b3"), { coalesceKey: "slider", now: 10_600 });
    expect(Object.keys(t.nodes)).toHaveLength(2);
    expect(t.nodes[t.head].inputs.name).toBe("b3");
    t = commit(t, p("c"), { coalesceKey: "slider", now: 20_000 });
    expect(Object.keys(t.nodes)).toHaveLength(3);
  });

  it("the checked-out branch follows undo/redo; other branches stay put", () => {
    let t = createTree(p("a"), 0);
    t = createBranch(t, "alt");
    t = checkout(t, "main");
    t = commit(t, p("b"), { now: 10_000 });
    const b = t.head;
    t = undo(t);
    expect(t.currentBranch).toBe("main");
    expect(t.branches.main).toBe(t.head);
    t = redo(t);
    expect(t.branches.main).toBe(b);
    expect(t.nodes[t.branches.alt].inputs.name).toBe("a");
  });

  it("branch pointers advance only for the checked-out branch", () => {
    let t = createTree(p("a"), 0);
    t = createBranch(t, "alt");
    t = checkout(t, "main");
    t = commit(t, p("b"), { now: 10_000 });
    expect(t.branches.main).toBe(t.head);
    expect(t.branches.alt).not.toBe(t.head);
    t = checkout(t, "alt");
    expect(t.nodes[t.head].inputs.name).toBe("a");
  });
});
