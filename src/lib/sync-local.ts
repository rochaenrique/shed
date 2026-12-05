import type { SyncMode } from "@/core/sync";
import type { SyncState } from "@/sync/client";
import type { KeyEnvelope } from "./sync-crypto";
import type { SignedIn } from "./sync-api";

/**
 * What a device keeps for sync, in its own IndexedDB database ("shed-sync"):
 * - the device (a random id, and its name: "main · Phone");
 * - the account it's signed in to (and the desktop app's session token);
 * - the data key, as a non-extractable CryptoKey (its bytes never leave
 *   WebCrypto), with the envelope it was opened from;
 * - per plan: whether it syncs, and where it got to (`SyncState`).
 */
export interface Device {
  id: string;
  name: string;
}
export interface Unlocked {
  key: CryptoKey;
  envelope: KeyEnvelope;
}
export interface PlanSync {
  on: boolean;
  state: SyncState;
}
export interface SyncSettings {
  /** what comes in: moves your plan along, or waits on a branch to look at */
  mode: SyncMode;
}

const DB = "shed-sync";
const STORE = "kv";

let opened: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (opened ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

const get = <T>(k: string) => run<T | undefined>("readonly", (s) => s.get(k));
const put = (k: string, v: unknown) => run<void>("readwrite", (s) => s.put(v, k));
const del = (k: string) => run<void>("readwrite", (s) => s.delete(k));

function defaultName() {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) return "Desktop";
  return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? "Phone" : "Browser";
}

export const local = {
  async device(): Promise<Device> {
    const d = await get<Device>("device");
    if (d) return d;
    const made = { id: crypto.randomUUID().slice(0, 8), name: defaultName() };
    await put("device", made);
    return made;
  },
  setDevice: (d: Device) => put("device", d),
  account: () => get<SignedIn>("account"),
  setAccount: (a: SignedIn | null) => (a ? put("account", a) : del("account")),
  key: () => get<Unlocked>("key"),
  setKey: (k: Unlocked | null) => (k ? put("key", k) : del("key")),
  plan: (planId: string) => get<PlanSync>(`plan:${planId}`),
  setPlan: (planId: string, p: PlanSync) => put(`plan:${planId}`, p),
  async settings(): Promise<SyncSettings> {
    return (await get<SyncSettings>("settings")) ?? { mode: "apply" };
  },
  setSettings: (s: SyncSettings) => put("settings", s),
  /** every plan's sync state back to the start (a new key: everything goes up again) */
  async resetPlans() {
    const d = await db();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const r = d.transaction(STORE).objectStore(STORE).getAllKeys();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    for (const k of keys) {
      if (typeof k !== "string" || !k.startsWith("plan:")) continue;
      const p = await get<PlanSync>(k);
      if (p) await put(k, { on: p.on, state: { cursor: 0, sent: {} } });
    }
  },
};
