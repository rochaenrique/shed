import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { emptyPlan } from "./examples";
import { PlanInputSchema, SCHEMA_VERSION, type Work } from "./schema";
import { badDependency, canPlace, doneGroups, flattenDeps, flattenWork, indentWork, moveWork, orderTree, outdentWork, placeOf, placeWork, removeWork, rollup } from "./work";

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

  it("moves among siblings with the whole subtree", () => {
    const moved = moveWork(tree, "q", -1);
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
