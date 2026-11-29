import { describe, expect, it } from "vitest";
import { exportTreeJSON, importTreeJSON } from "@/lib/db";
import { EXAMPLES, emptyPlan, studentExample } from "@/core/examples";
import { commit, createBranch, createTree, undo } from "@/core/history";
import { PlanInputSchema, SCHEMA_VERSION } from "@/core/schema";

const START = "2026-12-07";

describe("plan input schema", () => {
  it("accepts the bundled plans unchanged and survives a JSON round trip", () => {
    for (const p of [...EXAMPLES.map((e) => e.make(START)), emptyPlan(START)]) {
      const parsed = PlanInputSchema.parse(p);
      expect(parsed).toEqual(p);
      expect(PlanInputSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
    }
  });

  it("fills defaults for optional collections and modifiers", () => {
    const minimal = {
      schemaVersion: SCHEMA_VERSION,
      name: "x",
      horizon: { start: START, end: START },
      capacity: { weekday: [1, 1, 1, 1, 1, 1, 1] },
      work: [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 1 } }],
      modifiers: {},
    };
    const p = PlanInputSchema.parse(minimal);
    expect(p.capacity.exceptions).toEqual([]);
    expect(p.capacity.stats).toEqual([]);
    expect(p.locks).toEqual([]);
    expect(p.actuals).toEqual([]);
    expect(p.work[0].priority).toBeUndefined(); // unset = inherited
    expect(p.modifiers).toMatchObject({ buffer: 0, mixing: 0.5, minSession: 0.75, rampUp: { enabled: false }, review: { enabled: false } });
  });

  it("rejects malformed input", () => {
    const good = emptyPlan(START);
    const bad = (patch: (p: Record<string, unknown>) => void) => {
      const p = structuredClone(good) as unknown as Record<string, unknown>;
      patch(p);
      return PlanInputSchema.safeParse(p).success;
    };
    expect(bad((p) => ((p.horizon as Record<string, string>).start = "12/07/2026"))).toBe(false);
    expect(bad((p) => ((p.capacity as Record<string, unknown>).weekday = [1, 2, 3]))).toBe(false);
    expect(bad((p) => ((p.capacity as Record<string, unknown>).weekday = [25, 0, 0, 0, 0, 0, 0]))).toBe(false);
    expect(bad((p) => (p.schemaVersion = SCHEMA_VERSION + 1))).toBe(false);
    expect(bad((p) => (p.work = [{ id: "a", name: "A", color: "#fff", demand: { kind: "magic" } }]))).toBe(false);
  });
});

describe("version tree export / import", () => {
  it("round-trips a branched tree exactly", () => {
    let t = createTree(studentExample(START), 0);
    t = commit(t, { ...studentExample(START), name: "b" }, { now: 10_000 });
    t = undo(t);
    t = createBranch(t, "alt");
    t = commit(t, { ...studentExample(START), name: "c" }, { now: 20_000, label: "try" });

    const back = importTreeJSON(exportTreeJSON(t));
    expect(back).toEqual(t);
    for (const n of Object.values(back.nodes)) expect(PlanInputSchema.parse(n.inputs)).toEqual(n.inputs);
  });

  it("rejects trees with broken structure or invalid plans", () => {
    const t = commit(createTree(emptyPlan(START), 0), { ...emptyPlan(START), name: "b" }, { now: 10_000 });
    const wrap = (tree: unknown) => JSON.stringify({ format: "shed-tree", version: 1, tree });
    const clone = () => structuredClone(t);

    const noHead = clone();
    noHead.head = "missing";
    expect(() => importTreeJSON(wrap(noHead))).toThrow(/current version/);

    const orphan = clone();
    orphan.nodes[orphan.head].parentId = "missing";
    expect(() => importTreeJSON(wrap(orphan))).toThrow(/missing parent/);

    const badPlan = clone();
    (badPlan.nodes[badPlan.head].inputs.capacity as { weekday: number[] }).weekday = [1];
    expect(() => importTreeJSON(wrap(badPlan))).toThrow(/weekday/);
  });

  it("drops dangling branches and fills schema defaults on import", () => {
    const t = structuredClone(createTree(emptyPlan(START), 0));
    t.branches.ghost = "missing";
    delete (t.nodes[t.head].inputs as Partial<typeof t.nodes[string]["inputs"]>).locks;
    const back = importTreeJSON(JSON.stringify({ format: "shed-tree", version: 1, tree: t }));
    expect(back.branches).toEqual({ main: t.head });
    expect(back.nodes[t.head].inputs.locks).toEqual([]);
  });

  it("refuses files that are not shed exports", () => {
    expect(() => importTreeJSON("{}")).toThrow();
    expect(() => importTreeJSON(JSON.stringify({ format: "other", tree: {} }))).toThrow();
    expect(() => importTreeJSON("not json")).toThrow();
  });
});
