import Dexie, { type Table } from "dexie";
import type { VersionTree } from "@/core/history";
import { PlanInputSchema, SCHEMA_VERSION } from "@/core/schema";

/**
 * Local persistence (DESIGN §5.2). v1 stores each plan's whole version tree as
 * one record (full snapshots; a tree is small). If trees grow large, split
 * nodes into their own table — the VersionTree API does not change.
 */
interface TreeRecord {
  planId: string;
  name: string;
  updatedAt: number;
  tree: VersionTree;
}

interface MetaRecord {
  key: string;
  value: string;
}

class ShedDB extends Dexie {
  trees!: Table<TreeRecord, string>;
  meta!: Table<MetaRecord, string>;
  constructor() {
    super("shed");
    this.version(1).stores({ trees: "planId, updatedAt", meta: "key" });
  }
}

let db: ShedDB | null = null;
const getDB = () => (db ??= new ShedDB());

/**
 * Loads the last plan. A stored tree that no longer validates (e.g. written by
 * an incompatible version) is skipped, not deleted: the app starts a new plan
 * under a new id and the old record stays in the database.
 */
export async function loadLastTree(): Promise<VersionTree | null> {
  const d = getDB();
  const last = await d.meta.get("lastPlanId");
  const rec = last ? await d.trees.get(last.value) : await d.trees.orderBy("updatedAt").last();
  if (!rec) return null;
  try {
    return validateTree(rec.tree);
  } catch (e) {
    console.warn("Stored plan is not valid; starting a new one.", e);
    return null;
  }
}

export async function saveTree(tree: VersionTree): Promise<void> {
  const d = getDB();
  const name = tree.nodes[tree.head]?.inputs.name ?? "Plan";
  await d.transaction("rw", d.trees, d.meta, async () => {
    await d.trees.put({ planId: tree.planId, name, updatedAt: Date.now(), tree });
    await d.meta.put({ key: "lastPlanId", value: tree.planId });
  });
}

export function exportTreeJSON(tree: VersionTree): string {
  return JSON.stringify({ format: "shed-tree", version: 1, tree }, null, 2);
}

export function importTreeJSON(text: string): VersionTree {
  let parsed: { format?: unknown; tree?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (parsed?.format !== "shed-tree" || !parsed.tree) throw new Error("This file is not a shed plan export.");
  return validateTree(parsed.tree);
}

/**
 * Structural + schema check of a version tree from outside the app (import,
 * storage). Every node's inputs are parsed with the plan schema, which also
 * fills defaults for fields added since the tree was written.
 */
export function validateTree(raw: unknown): VersionTree {
  const t = raw as VersionTree;
  const fail = (why: string): never => {
    throw new Error(`Invalid plan file: ${why}.`);
  };
  if (!t || typeof t !== "object" || typeof t.planId !== "string") fail("missing plan id");
  if (!t.nodes || typeof t.nodes !== "object" || Object.keys(t.nodes).length === 0) fail("no versions");
  if (!t.nodes[t.head]) fail("current version not found");
  const nodes: VersionTree["nodes"] = {};
  for (const [id, n] of Object.entries(t.nodes)) {
    if (!n || n.id !== id) fail(`version ${id} is malformed`);
    if (n.parentId !== null && !t.nodes[n.parentId]) fail(`version ${id} has a missing parent`);
    const res = PlanInputSchema.safeParse(n.inputs);
    if (!res.success) fail(`version ${id}: ${res.error.issues[0]?.path.join(".")} ${res.error.issues[0]?.message}`);
    nodes[id] = { ...n, inputs: res.data!, schemaVersion: SCHEMA_VERSION }; // older plans were migrated by the schema
  }
  const branches: Record<string, string> = {};
  for (const [name, id] of Object.entries(t.branches ?? {})) if (nodes[id]) branches[name] = id;
  return {
    planId: t.planId,
    nodes,
    head: t.head,
    branches,
    currentBranch: t.currentBranch && branches[t.currentBranch] ? t.currentBranch : null,
    lastChild: Object.fromEntries(Object.entries(t.lastChild ?? {}).filter(([a, b]) => nodes[a] && nodes[b])),
  };
}
