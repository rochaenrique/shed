import Dexie, { type Table } from "dexie";
import type { VersionTree } from "@/core/history";
import type { LogEntry } from "@/core/log";
import { validatePlan, type PlanFile } from "@/core/plan-file";

export { exportPlanJSON, importPlanJSON, validatePlan, validateTree, type PlanFile } from "@/core/plan-file";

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
  /** absent in records written before schema v3 */
  log?: LogEntry[];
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
export async function loadLastPlan(): Promise<PlanFile | null> {
  const d = getDB();
  const last = await d.meta.get("lastPlanId");
  const rec = last ? await d.trees.get(last.value) : await d.trees.orderBy("updatedAt").last();
  if (!rec) return null;
  try {
    return validatePlan(rec.tree, rec.log);
  } catch (e) {
    console.warn("Stored plan is not valid; starting a new one.", e);
    return null;
  }
}

export async function savePlan({ tree, log }: PlanFile): Promise<void> {
  const d = getDB();
  const name = tree.nodes[tree.head]?.inputs.name ?? "Plan";
  await d.transaction("rw", d.trees, d.meta, async () => {
    await d.trees.put({ planId: tree.planId, name, updatedAt: Date.now(), tree, log });
    await d.meta.put({ key: "lastPlanId", value: tree.planId });
  });
}

