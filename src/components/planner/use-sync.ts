"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { VersionTree } from "@/core/history";
import type { LogEntry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import { applyPieces, blankPlan } from "@/core/sync";
import { ApiError, serverBase, syncApi, type SignedIn, type SyncApi } from "@/lib/sync-api";
import { changePassphrase as rewrap, newAccountKey, open, unlock as unwrap, type KeyEnvelope } from "@/lib/sync-crypto";
import { local, type Device, type SyncSettings } from "@/lib/sync-local";
import { freshState, KEY_CHANGED, syncOnce, type Skipped } from "@/sync/client";
import { wirePlanId } from "@/sync/ids";

/**
 * Sync in the app (TODO: hosting, accounts and sync): the account, the
 * passphrase, and the loop that syncs the open plan a few seconds after each
 * change, every minute, when the app comes back into focus and when the
 * network returns. What came in is applied to the plan as it is by then, so
 * edits made during a sync stay.
 */

export type SyncPhase =
  /** still reading what this device keeps */
  | "loading"
  | "signed-out"
  /** signed in, no key on this device yet: choose a passphrase (first device) or enter it */
  | "locked"
  /** ready, but this plan doesn't sync */
  | "off"
  | "syncing"
  | "synced"
  | "offline"
  | "error";

export interface SyncStatus {
  phase: SyncPhase;
  account?: SignedIn;
  /** the account has a key already (enter it) or not (choose one) */
  hasKey?: boolean;
  at?: number;
  error?: string;
  /** a first upload: pieces sent of how many */
  progress?: { sent: number; total: number };
  /** what the last sync brought ("Phone changed main…") */
  changes?: string[];
  /** pieces the last sync left out (the rest went through) */
  skipped?: Skipped[];
}

export interface AccountPlan {
  planId: string;
  name: string;
  updatedAt: number;
  bytes: number;
}

const DEBOUNCE = 3000;
const EVERY = 60_000;

export function useSync({ tree, fullLog, current, applyIncoming, replacePlan }: { tree: VersionTree | null; fullLog: LogEntry[]; current: () => PlanFile | null; applyIncoming: (fn: (f: PlanFile) => PlanFile | null) => void; replacePlan: (t: VersionTree, log?: LogEntry[]) => void }) {
  const [status, setStatus] = useState<SyncStatus>({ phase: "loading" });
  const [device, setDeviceState] = useState<Device | null>(null);
  const [settings, setSettingsState] = useState<SyncSettings>({ mode: "apply" });
  const planId = tree?.planId;

  // what the loop reads (kept current without restarting it)
  const ref = useRef({ account: null as SignedIn | null, key: null as { key: CryptoKey; envelope: KeyEnvelope } | null, device: null as Device | null, settings, planOn: false });
  const busy = useRef(false);
  const again = useRef(false);
  // the key is the account's (checked), so what doesn't open is left out rather than taken as a new passphrase
  const skipUnreadable = useRef(false);

  const api = useCallback((): SyncApi => syncApi(serverBase(), ref.current.account?.token), []);

  const set = (patch: Partial<SyncStatus>) => setStatus((s) => ({ ...s, ...patch }));

  const signedOut = async () => {
    await local.setAccount(null);
    ref.current.account = null;
    setStatus({ phase: "signed-out", error: "Signed out: sign in again to sync." });
  };

  /** Another device reset sync (a new passphrase): this one needs the new passphrase. */
  const keyChanged = async () => {
    const envelope = await api().getKey().catch(() => null);
    if (envelope && JSON.stringify(envelope) === JSON.stringify(ref.current.key?.envelope)) {
      // the passphrase didn't change: what doesn't open is broken; sync again without it (and say so)
      if (!skipUnreadable.current) {
        skipUnreadable.current = true;
        again.current = true;
        return;
      }
      return set({ phase: "error", error: "Something on the server can't be opened with this passphrase. Clean sync and override from this device (Sync → Account), or reset sync from a device that has the plan." });
    }
    await local.setKey(null);
    await local.resetPlans();
    ref.current.key = null;
    setStatus((s) => ({ phase: "locked", account: s.account, hasKey: !!envelope, error: "The sync passphrase was changed on another device. Enter the new one." }));
  };

  /** Reads this device's account, key and settings, and what the server says about the session. */
  const refresh = useCallback(async () => {
    const [account, key, dev, st] = await Promise.all([local.account(), local.key(), local.device(), local.settings()]);
    ref.current = { ...ref.current, account: account ?? null, key: key ?? null, device: dev, settings: st };
    setDeviceState(dev);
    setSettingsState(st);
    if (!account) return setStatus({ phase: "signed-out" });
    if (!key) {
      try {
        const envelope = await api().getKey();
        return setStatus({ phase: "locked", account, hasKey: !!envelope });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return signedOut();
        return setStatus({ phase: "locked", account, error: (e as Error).message });
      }
    }
    setStatus((s) => ({ ...s, account, phase: ref.current.planOn ? (s.phase === "loading" || s.phase === "signed-out" || s.phase === "locked" || s.phase === "off" ? "synced" : s.phase) : "off", error: undefined }));
  }, [api]);

  /** Syncs the open plan once (another call while one runs makes it run again after); true when it went through. */
  const run = useCallback(async (): Promise<boolean> => {
    const r = ref.current;
    const file = current();
    if (!r.account || !r.key || !r.device || !r.planOn || !file) return false;
    if (busy.current) return (again.current = true), false;
    busy.current = true;
    set({ phase: "syncing" });
    let ok = false;
    try {
      const id = file.tree.planId;
      const saved = await local.plan(id);
      const res = await syncOnce(file, saved?.state ?? freshState(), {
        transport: api().transport(),
        key: r.key.key,
        device: r.device.id,
        deviceName: r.device.name,
        mode: r.settings.mode,
        onProgress: (sent, total) => total > 50 && set({ progress: { sent, total } }),
        skipUnreadable: skipUnreadable.current,
      });
      skipUnreadable.current = false;
      await local.setPlan(id, { on: true, state: res.state });
      if (res.came.length)
        applyIncoming((cur) => {
          if (cur.tree.planId !== id) return null;
          const next = applyPieces(cur, res.came, r.device!.id, r.settings.mode).file;
          const same =
            next.tree.head === cur.tree.head &&
            next.tree.currentBranch === cur.tree.currentBranch &&
            next.log.length === cur.log.length &&
            Object.keys(next.tree.nodes).length === Object.keys(cur.tree.nodes).length &&
            JSON.stringify(next.tree.branches) === JSON.stringify(cur.tree.branches) &&
            !res.incoming.nodes;
          return same ? null : next;
        });
      setStatus((s) => ({ ...s, phase: "synced", at: Date.now(), error: undefined, progress: undefined, changes: res.incoming.changes.length ? res.incoming.changes : s.changes, skipped: res.skipped.length ? res.skipped : undefined }));
      ok = true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) await signedOut();
      else if (e instanceof ApiError && e.status === 0) set({ phase: "offline", progress: undefined });
      else if ((e as Error).message === KEY_CHANGED) await keyChanged();
      else set({ phase: "error", error: (e as Error).message, progress: undefined });
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void run();
      }
    }
    return ok;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, current, applyIncoming]);

  // start: what this device keeps, and whether this plan syncs
  useEffect(() => {
    if (!planId) return;
    let alive = true;
    void (async () => {
      const p = await local.plan(planId);
      if (!alive) return;
      ref.current.planOn = !!p?.on;
      await refresh();
      if (alive) void run();
    })();
    return () => {
      alive = false;
    };
  }, [planId, refresh, run]);

  // after a change (debounced), every minute, on focus, back online
  useEffect(() => {
    if (!tree) return;
    const h = setTimeout(() => void run(), DEBOUNCE);
    return () => clearTimeout(h);
  }, [tree, fullLog, run]);
  useEffect(() => {
    const tick = setInterval(() => void run(), EVERY);
    const now = () => void run();
    const onVisible = () => document.visibilityState === "visible" && now();
    window.addEventListener("focus", now);
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      window.removeEventListener("focus", now);
      window.removeEventListener("online", now);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [run]);

  // ---- what the Sync dialog does ----

  const signIn = async (email: string, password: string, create: boolean) => {
    const a = create ? await api().signUp(email, password) : await api().signIn(email, password);
    await local.setAccount(a);
    ref.current.account = a;
    await refresh();
  };

  /** The first device: a new data key under this passphrase. */
  const choosePassphrase = async (passphrase: string) => {
    const { key, envelope } = await newAccountKey(passphrase);
    await api().putKey(envelope, null);
    await local.setKey({ key, envelope });
    await turnOn();
  };

  /** Another device: the account's key, opened with the passphrase. */
  const enterPassphrase = async (passphrase: string) => {
    const envelope = await api().getKey();
    if (!envelope) throw new Error("This account has no passphrase yet: choose one.");
    const key = await unwrap(envelope, passphrase);
    await local.setKey({ key, envelope });
    await refresh();
    void run();
  };

  const changePassphrase = async (old: string, next: string) => {
    const envelope = await api().getKey();
    if (!envelope) throw new Error("This account has no passphrase yet.");
    const moved = await rewrap(envelope, old, next);
    await api().putKey(moved, envelope);
    const key = await unwrap(moved, next);
    await local.setKey({ key, envelope: moved });
    ref.current.key = { key, envelope: moved };
  };

  /** Forgotten passphrase: the server forgets this account's plans and key; this device uploads again under a new one. */
  const resetSync = async (passphrase: string) => {
    await api().forget();
    await local.setKey(null);
    await local.resetPlans();
    ref.current.key = null;
    await choosePassphrase(passphrase);
  };

  /**
   * Clean sync and override from this device (a sync that fails or is stuck):
   * the server drops what it keeps of this plan, and this device uploads the
   * plan as it has it, from the start. The passphrase, the account and its
   * other plans stay as they are.
   */
  const overrideFromHere = async () => {
    const r = ref.current;
    const file = current();
    if (!r.account || !r.key || !r.device || !file) throw new Error("Sign in and unlock sync first.");
    const id = file.tree.planId;
    // a sync still running finishes first (it could push into what's being cleaned)
    for (let i = 0; busy.current && i < 600; i++) await new Promise((ok) => setTimeout(ok, 100));
    busy.current = true;
    try {
      set({ phase: "syncing", error: undefined, skipped: undefined });
      await api().clear(wirePlanId(id));
      await local.setPlan(id, { on: true, state: freshState() });
      ref.current.planOn = true;
    } catch (e) {
      set({ phase: "error", error: (e as Error).message });
      throw e;
    } finally {
      busy.current = false;
    }
    if (!(await run())) throw new Error("The server's copy was cleaned, but this device's upload didn't go through yet; it tries again with each sync (see above).");
  };

  const turnOn = async () => {
    if (!planId) return;
    const p = await local.plan(planId);
    await local.setPlan(planId, { on: true, state: p?.state ?? freshState() });
    ref.current.planOn = true;
    await refresh();
    void run();
  };
  const turnOff = async () => {
    if (!planId) return;
    const p = await local.plan(planId);
    await local.setPlan(planId, { on: false, state: p?.state ?? freshState() });
    ref.current.planOn = false;
    setStatus((s) => ({ ...s, phase: "off" }));
  };

  /** The plans in the account, with their names (opened with the key). */
  const accountPlans = async (): Promise<AccountPlan[]> => {
    const key = ref.current.key?.key;
    const list = await api().plans();
    return Promise.all(
      list.map(async (p) => {
        let name = "(no name)";
        if (key && p.label)
          name = await open<{ name: string }>(key, p.planId, "label", p.label)
            .then((l) => l.name || "(no name)")
            .catch(() => "(can't be opened)");
        return { planId: p.planId, name, updatedAt: p.updatedAt, bytes: p.bytes };
      }),
    );
  };

  /** Downloads a plan from the account and opens it here (it then syncs). */
  const openPlan = async (id: string) => {
    const r = ref.current;
    if (!r.key || !r.device) return;
    set({ phase: "syncing" });
    const res = await syncOnce(blankPlan(id), freshState(), { transport: api().transport(), key: r.key.key, device: r.device.id, deviceName: r.device.name, mode: r.settings.mode });
    if (!res.file.tree.nodes[res.file.tree.head]) throw new Error("That plan has nothing in it yet.");
    await local.setPlan(id, { on: true, state: res.state });
    replacePlan(res.file.tree, res.file.log);
  };

  const setMode = async (mode: SyncSettings["mode"]) => {
    const s = { ...ref.current.settings, mode };
    await local.setSettings(s);
    ref.current.settings = s;
    setSettingsState(s);
  };
  const renameDevice = async (name: string) => {
    if (!ref.current.device || !name.trim()) return;
    const d = { ...ref.current.device, name: name.trim().replace(/·/g, "-") };
    await local.setDevice(d);
    ref.current.device = d;
    setDeviceState(d);
  };

  const forgetHere = async () => {
    await local.setAccount(null);
    await local.setKey(null);
    await local.resetPlans();
    ref.current.account = null;
    ref.current.key = null;
    setStatus({ phase: "signed-out" });
  };
  const signOut = async () => {
    await api()
      .signOut()
      .catch(() => {});
    await forgetHere();
  };
  const deleteAccount = async (password: string) => {
    await api().deleteAccount(password);
    await forgetHere();
  };

  /** can clean sync and override from here (signed in and unlocked) */
  const canOverride = !!status.account && status.phase !== "loading" && status.phase !== "signed-out" && status.phase !== "locked";

  return { planId, wirePlanId: planId ? wirePlanId(planId) : undefined, status, device, settings, run, signIn, choosePassphrase, enterPassphrase, changePassphrase, resetSync, overrideFromHere, canOverride, turnOn, turnOff, accountPlans, openPlan, setMode, renameDevice, signOut, deleteAccount };
}

export type SyncControl = ReturnType<typeof useSync>;
