import { describe, expect, it } from "vitest";
import realRun from "./fixtures/real-run.json";
import { applyDelta, diff } from "./delta";
import * as H from "./history";
import { exportPlanJSON, importPlanJSON } from "./plan-file";
import { PlanInputSchema, type PlanInput } from "./schema";

const plan = () => PlanInputSchema.parse(structuredClone(realRun)) as PlanInput;
const json = (x: unknown) => JSON.parse(JSON.stringify(x));
const roundTrip = (a: unknown, b: unknown) => expect(json(applyDelta(json(a), json(diff(a, b) ?? null) ?? undefined))).toEqual(json(b));

describe("delta", () => {
  it("is empty for equal values", () => {
    expect(diff(plan(), plan())).toBeUndefined();
    expect(diff([1, 2], [1, 2])).toBeUndefined();
  });

  it("round-trips the kinds of change a plan sees", () => {
    roundTrip({ a: 1, b: [1, 2] }, { a: 2, b: [1, 2, 3], c: "x" });
    roundTrip({ a: 1, b: { c: 1 } }, { b: { c: 2 } });
    roundTrip([1, 2, 3], [1, 5, 3]);
    roundTrip([{ id: "a", v: 1 }, { id: "b" }], [{ id: "b" }, { id: "c" }, { id: "a", v: 2 }]);
    roundTrip([{ id: "a" }, { id: "a" }], [{ id: "a", x: 1 }]);
    roundTrip("x", null);
    roundTrip({ a: [] }, { a: [{ id: "n" }] });
    const a = plan();
    const b = structuredClone(a);
    b.work[3].name += "!";
    b.work.splice(5, 1);
    b.work.push({ ...b.work[0], id: "new-one" });
    b.modifiers.mixing = 0.8;
    delete b.work[2].deadline;
    roundTrip(a, b);
    const d = JSON.stringify(diff(a, b));
    expect(d.length).toBeLessThan(JSON.stringify(b).length / 4);
  });

  it("shares what didn't change", () => {
    const a = { x: { y: 1 }, z: { w: 2 } };
    const out = applyDelta(a, diff(a, { x: { y: 1 }, z: { w: 3 } })) as typeof a;
    expect(out.x).toBe(a.x);
    expect(a.z.w).toBe(2);
  });
});

describe("plan file v3", () => {
  // a history like the app's: many small edits, an undo and a branch off it, a coalesced edit
  const history = () => {
    let t = H.createTree(plan());
    for (let i = 0; i < 150; i++)
      t = H.commit(t, { ...H.headNode(t).inputs, work: H.headNode(t).inputs.work.map((w, j) => (j === i % 20 ? { ...w, name: `${w.name} ${i}` } : w)) }, { now: 1000 + i * 5000 });
    t = H.undo(H.undo(t));
    t = H.commit(t, { ...H.headNode(t).inputs, modifiers: { ...H.headNode(t).inputs.modifiers, mixing: 0.9 } }, { now: 10_000_000 });
    t = H.commit(t, { ...H.headNode(t).inputs, name: "Renamed" }, { now: 10_000_100, coalesceKey: "k" });
    t = H.commit(t, { ...H.headNode(t).inputs, name: "Renamed again" }, { now: 10_000_200, coalesceKey: "k" });
    return t;
  };

  it("round-trips every version, and is far smaller than full copies", () => {
    const tree = history();
    const text = exportPlanJSON({ tree, log: [] }, 5);
    const back = importPlanJSON(text);
    expect(Object.keys(back.tree.nodes).sort()).toEqual(Object.keys(tree.nodes).sort());
    for (const id of Object.keys(tree.nodes)) expect(json(back.tree.nodes[id].inputs)).toEqual(json(tree.nodes[id].inputs));
    expect(back.tree.head).toBe(tree.head);
    const full = JSON.stringify({ tree });
    expect(text.length).toBeLessThan(full.length / 5);
  });

  it("re-encodes a version whose parent changed (a coalesced edit replaces the head)", () => {
    let tree = history();
    exportPlanJSON({ tree, log: [] });
    tree = H.commit(tree, { ...H.headNode(tree).inputs, name: "Third" }, { now: 10_000_300, coalesceKey: "k" });
    tree = H.commit(tree, { ...H.headNode(tree).inputs, horizon: { ...H.headNode(tree).inputs.horizon } , name: "After" }, { now: 20_000_000 });
    const back = importPlanJSON(exportPlanJSON({ tree, log: [] }));
    for (const id of Object.keys(tree.nodes)) expect(json(back.tree.nodes[id].inputs)).toEqual(json(tree.nodes[id].inputs));
  });

  it("still reads version 2 files", () => {
    const tree = history();
    const v2 = JSON.stringify({ format: "shed-tree", version: 2, exportedAt: 1, tree, log: [] }, null, 2);
    const back = importPlanJSON(v2);
    expect(json(H.headNode(back.tree).inputs)).toEqual(json(H.headNode(tree).inputs));
  });

  it("says which version is damaged", () => {
    const text = exportPlanJSON({ tree: history(), log: [] });
    const f = JSON.parse(text);
    const id = Object.keys(f.tree.nodes).find((k) => "d" in f.tree.nodes[k] && f.tree.nodes[k].d)!;
    f.tree.nodes[id].d = { "~a": ["no-such-id"] };
    expect(() => importPlanJSON(JSON.stringify(f))).toThrow(/version/);
  });

  it("the app's own copy (trusted, same schema) parses only the current version; anything else is checked in full", () => {
    const tree = history();
    const text = exportPlanJSON({ tree, log: [] });
    expect(json(importPlanJSON(text, { trusted: true }).tree)).toEqual(json(importPlanJSON(text).tree));
    // an older version that the schema would reject
    const bad = JSON.parse(text);
    const old = Object.keys(bad.tree.nodes).find((id) => id !== bad.tree.head && bad.tree.nodes[id].inputs)!;
    bad.tree.nodes[old].inputs.horizon = "not a horizon";
    expect(() => importPlanJSON(JSON.stringify(bad))).toThrow(/Invalid plan file/);
    expect(() => importPlanJSON(JSON.stringify({ ...bad, schema: "0:other" }), { trusted: true })).toThrow(/Invalid plan file/);
    expect(() => importPlanJSON(JSON.stringify(bad), { trusted: true })).not.toThrow();
    // the current version is always parsed
    const badHead = JSON.parse(text);
    const head = badHead.tree.nodes[badHead.tree.head];
    (head.inputs ?? (head.inputs = {})).horizon = "not a horizon";
    expect(() => importPlanJSON(JSON.stringify(badHead), { trusted: true })).toThrow(/Invalid plan file/);
  });
});
