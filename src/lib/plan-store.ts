import { exportPlanJSON, importPlanJSON, type PlanFile } from "@/core/plan-file";

/**
 * Where plans are kept (TODO: desktop app, phase 3). In a browser: IndexedDB
 * (`db.ts`). In the desktop app: one file per plan in the app's data folder,
 * in the export format (`<planId>.shed.json`, importable anywhere), through
 * the shell's `store_*` commands (`src-tauri/src/store.rs`).
 */
export interface PlanStore {
  kind: "browser" | "file";
  /** the last plan, or null on a first run */
  load(): Promise<PlanFile | null>;
  save(file: PlanFile): Promise<void>;
  /** called with the plan when its file changed outside the app; returns a stop function */
  watch(planId: string, onChange: (file: PlanFile) => void): Promise<() => void>;
  /** the folder the files are in (file store only) */
  where?: string;
}

/** True inside the desktop app (Tauri's own check, without loading its API). */
export const inDesktopApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let store: Promise<PlanStore> | null = null;
export const getPlanStore = () => (store ??= inDesktopApp() ? fileStore() : browserStore());

async function browserStore(): Promise<PlanStore> {
  const db = await import("./db");
  return { kind: "browser", load: db.loadLastPlan, save: db.savePlan, watch: async () => () => {} };
}

export const planFileName = (planId: string) => `${planId}.shed.json`;
const META = "meta.json";

/** The file a plan is saved as: the export format, so it opens anywhere. */
export const planFileText = (f: PlanFile) => exportPlanJSON({ tree: f.tree, log: f.log });

/** A plan file's contents, without the export's handoff time (a saved file isn't a handoff). */
export function readPlanFile(text: string): PlanFile {
  const { tree, log } = importPlanJSON(text);
  return { tree, log };
}

async function fileStore(): Promise<PlanStore> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const read = (name: string) => invoke<string | null>("store_read", { name });
  const write = (name: string, text: string) => invoke<void>("store_write", { name, text });
  const where = await invoke<string>("store_dir");
  let lastId: string | null = null;

  const tryRead = async (name: string) => {
    const text = await read(name);
    if (text === null) return null;
    try {
      return readPlanFile(text);
    } catch (e) {
      // left as it is: never overwritten by a new plan (it has a different id)
      console.warn(`${name} is not a valid plan; skipped.`, e);
      return null;
    }
  };

  return {
    kind: "file",
    where,
    async load() {
      const meta = await read(META);
      const last = meta ? (JSON.parse(meta) as { lastPlanId?: string }).lastPlanId : undefined;
      if (last) {
        const f = await tryRead(planFileName(last));
        if (f) return (lastId = last), f;
      }
      // no pointer (or a broken one): the newest plan file
      for (const name of await invoke<string[]>("store_list")) {
        if (!name.endsWith(".shed.json")) continue;
        const f = await tryRead(name);
        if (f) return (lastId = f.tree.planId), f;
      }
      return null;
    },
    async save(f) {
      await write(planFileName(f.tree.planId), planFileText(f));
      if (lastId !== f.tree.planId) {
        await write(META, JSON.stringify({ lastPlanId: f.tree.planId }, null, 2));
        lastId = f.tree.planId;
      }
    },
    async watch(planId, onChange) {
      return listen<string>("store-changed", async (e) => {
        if (e.payload !== planFileName(planId)) return;
        const f = await tryRead(e.payload);
        if (f) onChange(f);
      });
    },
  };
}
