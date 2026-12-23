import Dexie, { type Table } from "dexie";
import { profAdd } from "@/core/prof";
import type { VersionTree } from "@/core/history";
import type { LogEntry } from "@/core/log";
import { exportPlanJSON, importPlanJSON, validatePlan, type PlanFile } from "@/core/plan-file";

export { exportPlanJSON, importPlanJSON, validatePlan, validateTree, type PlanFile } from "@/core/plan-file";

/**
 * Local persistence (DESIGN §5.2): one record per plan. Since Dec 2026 the record holds the
 * plan as file text (`file`, plan-file.ts format v3: versions stored as deltas, cached per
 * version), so a save writes ~1 MB of text instead of cloning every version (31 MB, 250 ms
 * for 608 versions). Records from before keep `tree` and `log`, and still load.
 */
interface TreeRecord {
  planId: string;
  name: string;
  updatedAt: number;
  /** the plan as exportPlanJSON writes it */
  file?: string;
  /** records written before `file` */
  tree?: VersionTree;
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
  const t0 = performance.now();
  const rec = last ? await d.trees.get(last.value) : await d.trees.orderBy("updatedAt").last();
  profAdd("load.read (IndexedDB)", performance.now() - t0);
  if (!rec) return null;
  try {
    if (rec.file !== undefined) {
      const { tree, log } = importPlanJSON(rec.file, { trusted: true, lazy: true });
      return { tree, log };
    }
    return validatePlan(rec.tree, rec.log);
  } catch (e) {
    console.warn("Stored plan is not valid; starting a new one.", e);
    return null;
  }
}

export async function savePlan({ tree, log }: PlanFile): Promise<void> {
  const d = getDB();
  const name = tree.nodes[tree.head]?.inputs.name ?? "Plan";
  const rec: TreeRecord = { planId: tree.planId, name, updatedAt: Date.now(), file: exportPlanJSON({ tree, log }) };
  const last: MetaRecord = { key: "lastPlanId", value: tree.planId };
  if (!d.isOpen()) await d.open();
  // both writes and the commit are sent at once, not through Dexie's steps: a page that is going away gets no
  // answer to go on from, and the browser would drop a save still waiting for one (save-now.ts)
  const tx = d.backendDB().transaction(["trees", "meta"], "readwrite");
  const done = new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error ?? new Error("The save was stopped."));
  });
  tx.objectStore("trees").put(rec);
  tx.objectStore("meta").put(last);
  tx.commit?.();
  await done;
}

