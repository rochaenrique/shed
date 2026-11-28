import Dexie, { type Table } from "dexie";
import type { VersionTree } from "@/core/history";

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

export async function loadLastTree(): Promise<VersionTree | null> {
  const d = getDB();
  const last = await d.meta.get("lastPlanId");
  const rec = last ? await d.trees.get(last.value) : await d.trees.orderBy("updatedAt").last();
  return rec?.tree ?? null;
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
  const parsed = JSON.parse(text);
  if (parsed?.format !== "shed-tree" || !parsed.tree?.nodes) throw new Error("Not a shed plan export");
  return parsed.tree as VersionTree;
}
