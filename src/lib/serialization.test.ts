import { describe, expect, it } from "vitest";
import { exportTreeJSON, importTreeJSON } from "@/lib/db";
import { emptyPlan, studentExample } from "@/core/examples";
import { commit, createBranch, createTree, undo } from "@/core/history";
import { PlanInputSchema, SCHEMA_VERSION } from "@/core/schema";

const START = "2026-12-07";

describe("plan input schema", () => {
  it("accepts the bundled plans unchanged and survives a JSON round trip", () => {
    for (const p of [studentExample(START), emptyPlan(START)]) {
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
      buckets: [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 1 } }],
      modifiers: {},
    };
    const p = PlanInputSchema.parse(minimal);
    expect(p.capacity.exceptions).toEqual([]);
    expect(p.capacity.stats).toEqual([]);
    expect(p.locks).toEqual([]);
    expect(p.actuals).toEqual([]);
    expect(p.buckets[0].priority).toBe(1);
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
    expect(bad((p) => (p.buckets = [{ id: "a", name: "A", color: "#fff", demand: { kind: "magic" } }]))).toBe(false);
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

  it("refuses files that are not shed exports", () => {
    expect(() => importTreeJSON("{}")).toThrow();
    expect(() => importTreeJSON(JSON.stringify({ format: "other", tree: {} }))).toThrow();
    expect(() => importTreeJSON("not json")).toThrow();
  });
});
