import { describe, expect, it } from "vitest";
import { studentExample } from "./examples";
import { commit, createBranch, createTree, headNode, type VersionTree } from "./history";
import { checkVersions, exportPlanJSON, importPlanJSON } from "./plan-file";
import type { PlanInput } from "./schema";

/** a plan with history: 150 small edits on main and a branch (so deltas, snapshots and two lines) */
function history(): VersionTree {
  let t = createTree(studentExample("2026-12-07"), 1000);
  for (let i = 0; i < 150; i++) {
    const h = headNode(t).inputs;
    if (i === 100) t = createBranch(t, "idea", t.head, 2000 + i);
    t = commit(t, { ...h, work: h.work.map((w, j) => (j === i % h.work.length ? { ...w, name: `${w.name.replace(/ \d+$/, "")} ${i}` } : w)) }, { now: 10_000 + i * 5000 });
  }
  return t;
}

const unread = (t: VersionTree) => Object.values(t.nodes).filter((n) => Object.getOwnPropertyDescriptor(n, "inputs")?.get).length;
const allInputs = (t: VersionTree) => Object.fromEntries(Object.entries(t.nodes).map(([id, n]) => [id, n.inputs]));

describe("lazy load: only the current version is read and checked when a plan opens", () => {
  const text = exportPlanJSON({ tree: history(), log: [] });

  it("reads every version the same as a full load, each when first used", () => {
    const full = importPlanJSON(text);
    const lazy = importPlanJSON(text, { lazy: true });
    expect(unread(lazy.tree)).toBe(Object.keys(lazy.tree.nodes).length - 1); // all but the current one
    expect(lazy.tree.head).toBe(full.tree.head);
    expect(allInputs(lazy.tree)).toEqual(allInputs(full.tree));
    expect(unread(lazy.tree)).toBe(0);
  });

  it("saves unread versions as they were, and stamps the file as checked only once all are", () => {
    const lazy = importPlanJSON(text, { lazy: true });
    const again = exportPlanJSON({ tree: lazy.tree, log: [] });
    expect(JSON.parse(again).schema).toBe("unchecked"); // a trusted load would skip checks it never had
    expect(allInputs(importPlanJSON(again).tree)).toEqual(allInputs(importPlanJSON(text).tree));
    expect(checkVersions(lazy.tree, () => true)).toEqual({ done: true, damaged: [] });
    const stamped = JSON.parse(exportPlanJSON({ tree: lazy.tree, log: [] })).schema;
    expect(stamped).not.toBe("unchecked");
    // the app's own copy, stamped: a trusted load reads it lazily without checks
    const trusted = importPlanJSON(exportPlanJSON({ tree: lazy.tree, log: [] }), { trusted: true });
    expect(unread(trusted.tree)).toBe(Object.keys(trusted.tree.nodes).length - 1);
    expect(allInputs(trusted.tree)).toEqual(allInputs(importPlanJSON(text).tree));
  });

  it("checks in steps while there is time", () => {
    const lazy = importPlanJSON(text, { lazy: true });
    let budget = 10;
    const first = checkVersions(lazy.tree, () => budget-- > 0);
    expect(first.done).toBe(false);
    expect(unread(lazy.tree)).toBe(Object.keys(lazy.tree.nodes).length - 12); // the current one, the first (always), then 10 while there was time
    // out of time from the start: still one more each call
    expect(checkVersions(lazy.tree, () => false).done).toBe(false);
    expect(unread(lazy.tree)).toBe(Object.keys(lazy.tree.nodes).length - 13);
    expect(checkVersions(lazy.tree, () => true).done).toBe(true);
  });

  it("a version used, then saved, keeps its unread children readable (deltas follow what's written)", () => {
    const lazy = importPlanJSON(text, { lazy: true });
    const ids = Object.keys(lazy.tree.nodes);
    void lazy.tree.nodes[ids[40]].inputs; // used: now saved from its checked inputs
    const again = importPlanJSON(exportPlanJSON({ tree: lazy.tree, log: [] }));
    expect(allInputs(again.tree)).toEqual(allInputs(importPlanJSON(text).tree));
  });

  it("a damaged older version: the plan opens, the version is reported and kept as it was, never stamped", () => {
    const f = JSON.parse(text);
    const nodes = f.tree.nodes as Record<string, { inputs?: PlanInput; parentId: string | null }>;
    const bad = Object.keys(nodes).find((id) => nodes[id].inputs && id !== f.tree.head && nodes[id].parentId !== null)!;
    (nodes[bad].inputs as unknown as { horizon: unknown }).horizon = "not a horizon";
    const broken = JSON.stringify(f);
    expect(() => importPlanJSON(broken)).toThrow(/Invalid plan file/); // a full check refuses it, as before

    const lazy = importPlanJSON(broken, { lazy: true });
    expect(headNode(lazy.tree).inputs.name).toBeTruthy();
    const c = checkVersions(lazy.tree, () => true);
    expect(c.done).toBe(true);
    // it, and the versions stored as changes on top of it, up to the next full copy
    const ids = c.damaged.map((d) => d.id);
    expect(ids).toContain(bad);
    const above = (id: string): boolean => id === bad || (nodes[id].parentId !== null && !nodes[id].inputs && above(nodes[id].parentId!));
    expect(ids.every(above)).toBe(true);
    expect(c.damaged.every((d) => /horizon/.test(d.error))).toBe(true);
    expect(() => lazy.tree.nodes[bad].inputs).toThrow(/Invalid plan file: version/);
    // saved: still damaged in the file, the rest intact, and not stamped as checked
    const saved = exportPlanJSON({ tree: lazy.tree, log: [] });
    expect(JSON.parse(saved).schema).toBe("unchecked");
    expect(() => importPlanJSON(saved)).toThrow(/Invalid plan file/);
    const reread = importPlanJSON(saved, { lazy: true });
    expect(checkVersions(reread.tree, () => true).damaged.map((d) => d.id).sort()).toEqual([...ids].sort());
  });

  it("a damaged current version still refuses the file", () => {
    const f = JSON.parse(text);
    const head = f.tree.nodes[f.tree.head];
    f.tree.nodes[f.tree.head] = { ...head, d: undefined, inputs: { nonsense: true } };
    expect(() => importPlanJSON(JSON.stringify(f), { lazy: true })).toThrow(/Invalid plan file/);
  });
});
