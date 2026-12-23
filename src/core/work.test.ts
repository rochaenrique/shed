import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { emptyPlan } from "./examples";
import { PlanInputSchema, SCHEMA_VERSION, type Work } from "./schema";
import { addPart, badDependency, canPlace, doneGroups, flattenDeps, groupWorkSet, flattenWork, indentWork, indentWorkSet, outdentWorkSet, moveTarget, moveWork, moveWorkSet, orderTree, outdentWork, placeOf, placeWork, placeWorkSet, removeWork, rollup, topMost } from "./work";

const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#fff", demand: fixed(1), ...extra });

// Estabilizar-style tree: P has own time 0 and three parts; Q is a plain task
const tree: Work[] = [
  w("p", { demand: fixed(0), deadline: "2026-12-20", priority: 2, minSession: 1 }),
  w("a", { parent: "p" }),
  w("b", { parent: "p", deadline: "2026-12-15", priority: 0.5 }),
  w("c", { parent: "p", demand: fixed(0), start: "2026-12-10" }),
  w("c1", { parent: "c", demand: fixed(3) }),
  w("q"),
];

describe("flattening the work tree", () => {
  it("schedules leaves only, in tree order, with settings inherited", () => {
    const leaves = flattenWork(tree);
    expect(leaves.map((l) => l.id)).toEqual(["a", "b", "c1", "q"]);
    const [a, b, c1, q] = leaves;
    expect(a).toMatchObject({ deadline: "2026-12-20", priority: 2, minSession: 1 });
    expect(b).toMatchObject({ deadline: "2026-12-15", priority: 0.5 }); // own values win; tightest deadline
    expect(c1).toMatchObject({ start: "2026-12-10", deadline: "2026-12-20", priority: 2 });
    expect(q.priority).toBe(1);
    expect(q.deadline).toBeUndefined();
  });

  it("turns a parent's own time into one more leaf under the parent's id", () => {
    const withOwn = tree.map((x) => (x.id === "p" ? { ...x, demand: fixed(2) } : x));
    expect(flattenWork(withOwn).map((l) => l.id)).toEqual(["p", "a", "b", "c1", "q"]);
  });

  it("sums leaf figures up the tree", () => {
    const sums = rollup(tree, new Map([["a", 1], ["b", 2], ["c1", 3], ["q", 4]]));
    expect(Object.fromEntries(sums)).toEqual({ p: 6, a: 1, b: 2, c: 3, c1: 3, q: 4 });
  });

  it("compiles parts as separate buckets", () => {
    const p = emptyPlan("2026-12-07");
    p.work = tree;
    expect(compile({ ...p, actuals: [] }).buckets.map((b) => b.bucket.id)).toEqual(["a", "b", "c1", "q"]);
  });
});

describe("editing the tree", () => {
  const ids = (list: Work[]) => orderTree(list).map((x) => `${x.id}<${x.parent ?? ""}`);

  it("indents into the previous sibling and outdents back after the parent", () => {
    const flat = [w("x"), w("y"), w("z")];
    const ind = indentWork(flat, "y");
    expect(ids(ind)).toEqual(["x<", "y<x", "z<"]);
    expect(ids(indentWork(ind, "z"))).toEqual(["x<", "y<x", "z<x"]);
    expect(ids(outdentWork(indentWork(ind, "z"), "y"))).toEqual(["x<", "z<x", "y<"]);
    expect(indentWork(flat, "x")).toBe(flat); // first sibling: nothing to indent into
    expect(outdentWork(flat, "x")).toBe(flat);
  });

  it("nests and un-nests several at once, keeping their order", () => {
    const flat = [w("x"), w("y"), w("z"), w("q")];
    const ind = indentWorkSet(flat, ["z", "y"]);
    expect(ids(ind)).toEqual(["x<", "y<x", "z<x", "q<"]);
    expect(ids(outdentWorkSet(ind, ["y", "z"]))).toEqual(["x<", "y<", "z<", "q<"]);
    // the first sibling has nothing above it to go into
    expect(ids(indentWorkSet(flat, ["x", "y"]))).toEqual(ids(flat));
    // a top-level one stays where it is, the nested one comes out
    expect(ids(outdentWorkSet(ind, ["q", "z"]))).toEqual(["x<", "y<x", "z<", "q<"]);
  });

  it("moves among siblings with the whole subtree", () => {
    const moved = moveWork(tree, "p", 1);
    expect(ids(moved)).toEqual(["q<", "p<", "a<p", "b<p", "c<p", "c1<c"]);
    expect(ids(moveWork(tree, "a", 1))).toEqual(["p<", "b<p", "a<p", "c<p", "c1<c", "q<"]);
  });
});

describe("schema v2", () => {
  it("migrates v1 plans: buckets become top-level work, allocations point at workId", () => {
    const v1 = {
      ...emptyPlan("2026-12-07"),
      schemaVersion: 1,
      work: undefined,
      buckets: [{ id: "a", name: "A", color: "#fff", demand: fixed(5) }],
      locks: [{ bucketId: "a", date: "2026-12-08", hours: 1 }],
      actuals: [{ bucketId: "a", date: "2026-12-07", hours: 2 }],
    };
    const p = PlanInputSchema.parse(v1);
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.work).toEqual([{ id: "a", name: "A", color: "#fff", demand: fixed(5) }]);
    expect(p.locks).toEqual([{ workId: "a", date: "2026-12-08", hours: 1 }]);
    expect("actuals" in p).toBe(false); // v3: logged hours live in the plan's log
    expect("buckets" in p).toBe(false);
  });

  it("rejects missing parents, cycles and duplicate ids", () => {
    const ok = (work: Work[]) => PlanInputSchema.safeParse({ ...emptyPlan("2026-12-07"), work }).success;
    expect(ok(tree)).toBe(true);
    expect(ok([w("a", { parent: "ghost" })])).toBe(false);
    expect(ok([w("a", { parent: "b" }), w("b", { parent: "a" })])).toBe(false);
    expect(ok([w("a", { parent: "a" })])).toBe(false);
    expect(ok([w("a"), w("a")])).toBe(false);
  });
});

describe("dependencies", () => {
  const edges = (list: Work[]) => flattenDeps(list).edges.map((e) => `${e.pred}>${e.succ}`).sort();

  it("expands links on groups to every scheduled part", () => {
    expect(edges([...tree.map((x) => (x.id === "q" ? { ...x, after: ["p"] } : x))])).toEqual(["a>q", "b>q", "c1>q"]);
    expect(edges([...tree.map((x) => (x.id === "c" ? { ...x, after: ["q"] } : x))])).toEqual(["q>c1"]);
  });

  it("chains the parts of an in-order group, including nested parts", () => {
    expect(edges(tree.map((x) => (x.id === "p" ? { ...x, inOrder: true } : x)))).toEqual(["a>b", "b>c1"]);
  });

  it("drops links to an item's own parent or part, and loops", () => {
    const nested = flattenDeps(tree.map((x) => (x.id === "a" ? { ...x, after: ["p"] } : x)));
    expect(nested.edges).toEqual([]);
    expect(nested.dropped).toEqual([{ a: "a", b: "p", why: "nested" }]);
    const loop = flattenDeps(tree.map((x) => (x.id === "a" ? { ...x, after: ["q"] } : x.id === "q" ? { ...x, after: ["b"] } : x.id === "b" ? { ...x, after: ["a"] } : x)));
    expect(loop.dropped.map((d) => d.why)).toEqual(["cycle"]);
    expect(loop.edges).toHaveLength(2);
  });

  it("tells the UI which links would be bad, and cleans links on delete", () => {
    const withLink = tree.map((x) => (x.id === "q" ? { ...x, after: ["b"] } : x));
    expect(badDependency(withLink, "b", "q")).toBe(true); // loop
    expect(badDependency(withLink, "a", "p")).toBe(true); // its own parent
    expect(badDependency(withLink, "a", "q")).toBe(false);
    expect(removeWork(withLink, "p").work.find((x) => x.id === "q")!.after).toEqual([]);
  });
});

describe("placing a task anywhere in the tree", () => {
  const order = (ws: Work[]) => orderTree(ws).map((x) => `${x.parent ?? "-"}/${x.id}`);
  it("moves under another parent, before a sibling or last, with its parts", () => {
    expect(order(placeWork(tree, "q", "p", "b"))).toEqual(["-/p", "p/a", "p/q", "p/b", "p/c", "c/c1"]);
    expect(order(placeWork(tree, "q", "p"))).toEqual(["-/p", "p/a", "p/b", "p/c", "c/c1", "p/q"]);
    // c takes c1 along, to the top level before q
    expect(order(placeWork(tree, "c", undefined, "q"))).toEqual(["-/p", "p/a", "p/b", "-/c", "c/c1", "-/q"]);
    // reorder among siblings
    expect(order(placeWork(tree, "b", "p", "a"))).toEqual(["-/p", "p/b", "p/a", "p/c", "c/c1", "-/q"]);
    expect(placeWork(tree, "q", undefined).find((x) => x.id === "q")!.parent).toBeUndefined();
  });

  it("never under itself or its own parts", () => {
    expect(canPlace(tree, "c", "c1")).toBe(false);
    expect(canPlace(tree, "p", "p")).toBe(false);
    expect(canPlace(tree, "c1", "q")).toBe(true);
    expect(placeWork(tree, "p", "c1")).toBe(tree);
    expect(placeOf(tree, "b")).toEqual({ parent: "p", index: 1, count: 3 });
  });
});

describe("moving across projects, and several tasks at once", () => {
  const order = (ws: Work[]) => orderTree(ws).map((x) => `${x.parent ?? "-"}/${x.id}`);
  const g = (id: string, parent?: string, extra: Partial<Work> = {}) => w(id, { demand: fixed(0), ...(parent && { parent }), ...extra });
  // two projects, A (a1, a2) and B (b1, with a group G holding g1, g2), a loose task L, an empty project E
  const plan: Work[] = [g("A", undefined, { color: "#a00" }), w("a1", { parent: "A", color: "#a00" }), w("a2", { parent: "A", color: "#a00" }), g("B", undefined, { color: "#0b0" }), w("b1", { parent: "B", color: "#0b0" }), g("G", "B", { color: "#0b0" }), w("g1", { parent: "G" }), w("g2", { parent: "G" }), w("L"), g("E")];

  it("past the last task of a project, into the next one, first; past the first, into the one above, last", () => {
    const down = moveWork(plan, "a2", 1);
    expect(order(down)).toEqual(["-/A", "A/a1", "-/B", "B/a2", "B/b1", "B/G", "G/g1", "G/g2", "-/L", "-/E"]);
    // its project's colour follows
    expect(down.find((x) => x.id === "a2")!.color).toBe("#0b0");
    expect(order(moveWork(plan, "b1", -1))).toEqual(["-/A", "A/a1", "A/a2", "A/b1", "-/B", "B/G", "G/g1", "G/g2", "-/L", "-/E"]);
    // a loose task isn't a project: B's last task goes on to the empty project E
    expect(order(moveWork(plan, "G", 1)).slice(-5)).toEqual(["-/L", "-/E", "E/G", "G/g1", "G/g2"]);
  });

  it("nested: into the group at the same depth before or after its parent", () => {
    // g1 is first in G; going up, the group at G's depth before it: none in B (b1 has no parts), then A's? a1, a2 aren't groups
    expect(moveWork(plan, "g1", -1)).toBe(plan);
    const withH = [...plan, g("H", "A"), w("h1", { parent: "H" })];
    expect(order(moveWork(withH, "g1", -1))).toEqual(["-/A", "A/a1", "A/a2", "A/H", "H/h1", "H/g1", "-/B", "B/b1", "B/G", "G/g2", "-/L", "-/E"]);
    expect(moveWork(withH, "h1", 1).find((x) => x.id === "h1")!.parent).toBe("G");
    expect(order(moveWork(withH, "h1", 1)).filter((x) => x.startsWith("G/"))).toEqual(["G/h1", "G/g1", "G/g2"]);
  });

  it("stops at the ends of the list and at the ends of the top level", () => {
    expect(moveWork(plan, "a1", -1)).toBe(plan);
    expect(moveWork(plan, "A", -1)).toBe(plan);
    expect(moveWork(plan, "E", 1)).toBe(plan);
    expect(moveWork(plan, "g2", 1)).toBe(plan);
    expect(moveTarget(plan, ["nope"], 1)).toBeNull();
  });

  it("a loose task goes past the next loose task, over the projects between them", () => {
    const top = (ws: Work[]) => order(ws).filter((x) => x.startsWith("-/")).map((x) => x.slice(2)).join(" ");
    const mixed = [w("L1"), ...plan, w("L2"), w("L3"), g("F"), w("L4")]; // L1 A B L E L2 L3 F L4
    expect(top(moveWork(mixed, "L1", 1))).toBe("A B L L1 E L2 L3 F L4");
    expect(top(moveWork(mixed, "L2", -1))).toBe("L1 A B L2 L E L3 F L4");
    expect(top(moveWork(mixed, "L3", 1))).toBe("L1 A B L E L2 F L4 L3");
    // the first and the last have nowhere to go, whatever projects are past them
    expect(moveWork(plan, "L", -1)).toBe(plan);
    expect(moveWork(plan, "L", 1)).toBe(plan);
    expect(moveTarget(mixed, ["L4"], 1)).toBeNull();
    // every press swaps it with the loose task next to it, and back
    const loose = (ws: Work[]) => top(ws).split(" ").filter((x) => x.startsWith("L")).join(" ");
    let at = mixed;
    expect([1, 1, 1, 1].map(() => loose((at = moveWork(at, "L1", 1))))).toEqual(["L L1 L2 L3 L4", "L L2 L1 L3 L4", "L L2 L3 L1 L4", "L L2 L3 L4 L1"]);
    expect(loose(moveWork(at, "L1", -1))).toBe("L L2 L3 L1 L4");
    // several together
    expect(loose(moveWorkSet(mixed, ["L", "L2"], 1))).toBe("L1 L3 L L2 L4");
    expect(loose(moveWorkSet(mixed, ["L2", "L"], -1))).toBe("L L2 L1 L3 L4");
    // a project steps as before, alone or with a loose task beside it
    expect(top(moveWork(mixed, "B", 1))).toBe("L1 A L B E L2 L3 F L4");
    expect(top(moveWorkSet(mixed, ["B", "L"], 1))).toBe("L1 A E B L L2 L3 F L4");
  });

  it("a loose task isn't stopped by one that doesn't show", () => {
    const flat = [w("x"), w("done"), g("P"), w("y"), w("z")];
    const hidden = new Set(["done"]);
    expect(moveWorkSet(flat, ["y"], -1, hidden).map((x) => x.id)).toEqual(["y", "x", "done", "P", "z"]);
    expect(moveWorkSet(flat, ["x"], 1, hidden).map((x) => x.id)).toEqual(["done", "P", "y", "x", "z"]);
    expect(moveTarget(flat.slice(0, 3), ["x"], 1, hidden)).toBeNull();
    // with done tasks shown it is a step like any other
    expect(moveWork(flat, "y", -1).map((x) => x.id)).toEqual(["x", "y", "done", "P", "z"]);
  });

  it("moves a set together, in its order, one after another", () => {
    // a1 and a2 down: past A's end into B, both first, in order
    expect(order(moveWorkSet(plan, ["a2", "a1"], 1)).slice(0, 5)).toEqual(["-/A", "-/B", "B/a1", "B/a2", "B/b1"]);
    // from two projects, up: gathered before the first one's sibling above (a2 and b1 before a1)
    expect(order(moveWorkSet(plan, ["b1", "a2"], -1)).slice(0, 5)).toEqual(["-/A", "A/a2", "A/b1", "A/a1", "-/B"]);
    // a group and its own part: the part goes with the group
    expect(topMost(plan, ["g1", "G", "a1"])).toEqual(["a1", "G"]);
    // as one place
    expect(order(placeWorkSet(plan, ["g2", "a1"], "B", "b1")).slice(0, 7)).toEqual(["-/A", "A/a2", "-/B", "B/a1", "B/g2", "B/b1", "B/G"]);
    // never under one of them
    expect(placeWorkSet(plan, ["a1", "G"], "G")).toBe(plan);
    expect(placeWorkSet(plan, ["a1", "b1"], "B", "b1")).toBe(plan);
  });
});

describe("doneGroups: a task whose parts are all done is done", () => {
  const t = (id: string, parent?: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#fff", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }), ...extra });
  const work = [t("P"), t("G", "P"), t("a", "G"), t("b", "G"), t("c", "P"), t("x", "P", { status: "dropped" }), t("Q"), t("q1", "Q")];
  it("every part done, down the tree, on the day of the last one; dropped parts don't hold it back", () => {
    const done = new Map([["a", "2026-12-01"], ["b", "2026-12-03"], ["c", "2026-12-02"]]);
    const g = doneGroups(work, (id) => done.get(id));
    expect(g.get("G")).toBe("2026-12-03");
    expect(g.get("P")).toBe("2026-12-03");
    expect(g.has("Q")).toBe(false);
  });
  it("one part left: not done", () => {
    const g = doneGroups(work, (id) => (id === "a" || id === "c" ? "2026-12-01" : undefined));
    expect(g.has("G")).toBe(false);
    expect(g.has("P")).toBe(false);
  });
  it("a group marked done itself counts for its parent", () => {
    const g = doneGroups(work, (id) => (id === "G" || id === "c" ? "2026-12-01" : undefined));
    expect(g.get("P")).toBe("2026-12-01");
  });
});

describe("groupWorkSet", () => {
  const t = (id: string, parent?: string, hours = 2): Work => ({ id, name: id, color: "#111111", ...(parent && { parent }), demand: { kind: "fixed", hours } });
  const tree = (w: Work[]) => orderTree(w).map((x) => `${x.parent ?? "-"}>${x.id}`);
  it("puts scattered tasks in a new, empty group where the first was", () => {
    const work = [t("sd", undefined, 0), t("a", "sd"), t("b", "sd"), t("c", "sd"), t("d", "sd")];
    const out = groupWorkSet(work, ["b", "d"], { id: "g", name: "Theory" });
    expect(tree(out)).toEqual(["->sd", "sd>a", "sd>g", "g>b", "g>d", "sd>c"]);
    const g = out.find((x) => x.id === "g")!;
    expect(g.name).toBe("Theory");
    expect(g.demand).toEqual({ kind: "fixed", hours: 0 });
  });
  it("groups one task, and tasks from different places", () => {
    const work = [t("p", undefined, 0), t("a", "p"), t("q", undefined, 0), t("b", "q")];
    expect(tree(groupWorkSet(work, ["a"], { id: "g", name: "G" }))).toEqual(["->p", "p>g", "g>a", "->q", "q>b"]);
    expect(tree(groupWorkSet(work, ["b", "a"], { id: "g", name: "G" }))).toEqual(["->p", "p>g", "g>a", "g>b", "->q"]);
  });
});

describe("adding a part", () => {
  it("the first part takes over the task's time; the next ones start at 2h, last in the group", () => {
    const one = addPart([w("t", { demand: fixed(5) }), w("u")], "t", "n1");
    expect(one.map((x) => [x.id, x.parent, x.demand])).toEqual([["t", undefined, fixed(0)], ["n1", "t", fixed(5)], ["u", undefined, fixed(1)]]);
    const two = addPart(one, "t", "n2");
    expect(two.map((x) => [x.id, x.name])).toEqual([["t", "T"], ["n1", "Part 1"], ["n2", "Part 2"], ["u", "U"]]);
    expect(two[2].demand).toEqual(fixed(2));
    expect(addPart(two, "gone", "n3")).toBe(two);
  });
});
