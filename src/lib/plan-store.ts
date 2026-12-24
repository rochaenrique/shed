import { exportPlanJSON, importPlanJSON, type PlanFile } from "@/core/plan-file";
import type { PlanStore } from "@/logic/host";
import { mergeOutside } from "@/logic/session";

/**
 * Where plans are kept (TODO: desktop app, phase 3). In a browser: IndexedDB
 * (`db.ts`). In the desktop app: one file per plan in the app's data folder,
 * in the export format (`<planId>.shed.json`, importable anywhere), through
 * the shell's `store_*` commands (`src-tauri/src/store.rs`).
 */

/** True inside the desktop app (Tauri's own check, without loading its API). */
export const inDesktopApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let store: Promise<PlanStore> | null = null;
export const getPlanStore = () => (store ??= inDesktopApp() ? fileStore() : browserStore());

async function browserStore(): Promise<PlanStore> {
  const db = await import("./db");
  return { kind: "browser", load: db.loadLastPlan, save: async (f) => (await db.savePlan(f), null), watch: async () => () => {} };
}

export const planFileName = (planId: string) => `${planId}.shed.json`;
const META = "meta.json";

/** The file a plan is saved as: the export format, so it opens anywhere. */
export const planFileText = (f: PlanFile) => exportPlanJSON({ tree: f.tree, log: f.log });

/**
 * A plan file's contents, without the export's handoff time (a saved file isn't a handoff).
 * Only the current version is read and checked now; the others when used, or in idle time
 * after the load (checkVersions in logic/session.ts).
 */
export function readPlanFile(text: string): PlanFile {
  const { tree, log } = importPlanJSON(text, { lazy: true });
  return { tree, log };
}

async function fileStore(): Promise<PlanStore> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const read = (name: string) => invoke<string | null>("store_read", { name });
  const write = (name: string, text: string, guard = false) => invoke<void>("store_write", { name, text, guard });
  const where = await invoke<string>("store_dir");
  let lastId: string | null = null;

  // plan files travel as bytes, not as a JSON string (3 MB for a long-used plan): store.rs
  const readBytes = async (name: string) => {
    try {
      return new TextDecoder().decode(await invoke<ArrayBuffer>("store_read_bytes", { name }));
    } catch (e) {
      if (String(e) === "notfound") return null;
      throw e;
    }
  };
  const writeBytes = (name: string, text: string, guard: boolean) => invoke<void>("store_write_bytes", new TextEncoder().encode(text), { headers: { "x-name": name, "x-guard": guard ? "1" : "0" } });

  const tryRead = async (name: string) => {
    const text = await readBytes(name);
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
      const name = planFileName(f.tree.planId);
      let plan = f;
      let merged = false;
      // never over an edit from outside: merge with it, then save (a few tries if it keeps changing)
      for (let i = 0; ; i++) {
        try {
          await writeBytes(name, planFileText(plan), true);
          break;
        } catch (e) {
          if (String(e) !== "changed" || i >= 4) throw e;
          const there = await tryRead(name);
          if (!there) throw e;
          plan = mergeOutside(plan, there);
          merged = true;
        }
      }
      if (lastId !== f.tree.planId) {
        await write(META, JSON.stringify({ lastPlanId: f.tree.planId }, null, 2));
        lastId = f.tree.planId;
      }
      return merged ? plan : null;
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
