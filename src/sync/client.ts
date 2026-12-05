import type { PlanFile } from "@/core/plan-file";
import { applyPieces, refsId, toPieces, unsent, type Incoming, type Piece, type SyncMode } from "@/core/sync";
import { open, seal } from "@/lib/sync-crypto";
import type { StoredPiece, WirePiece } from "./protocol";

/**
 * One device's side of sync: pull what's new, apply it, push what the server
 * lacks. The transport is the HTTP API in the app, the protocol directly in tests.
 */
export interface Transport {
  push(planId: string, pieces: WirePiece[]): Promise<{ seq: number }>;
  pull(planId: string, since: number): Promise<{ pieces: StoredPiece[]; cursor: number; more: boolean }>;
}

/** Kept per plan on the device. */
export interface SyncState {
  /** the last server seq this device has applied */
  cursor: number;
  /** piece id → rev already on the server */
  sent: Record<string, number>;
  /** this device's refs as last pushed (without the time), to push them only when they change */
  refs?: string;
  /** their rev then: the next is higher even within the same millisecond (the server keeps the higher) */
  refsRev?: number;
}

export const freshState = (): SyncState => ({ cursor: 0, sent: {} });

export interface SyncOptions {
  transport: Transport;
  key: CryptoKey;
  device: string;
  deviceName: string;
  mode: SyncMode;
  now?: number;
}

export interface SyncResult {
  file: PlanFile;
  state: SyncState;
  incoming: Incoming;
  pushed: number;
}

const BATCH = 400;

export async function syncOnce(file: PlanFile, state: SyncState, o: SyncOptions): Promise<SyncResult> {
  const planId = file.tree.planId;
  // 1. pull everything new (all of it before applying, so a branch never points at a version not yet here)
  const came: Piece[] = [];
  let cursor = state.cursor;
  for (;;) {
    const r = await o.transport.pull(planId, cursor);
    for (const p of r.pieces) {
      try {
        came.push(await open<Piece>(o.key, planId, p.id, p));
      } catch {
        throw new Error("A piece on the server can't be opened with this key: it was written with another passphrase. Reset sync from a device that has the plan.");
      }
    }
    cursor = r.cursor;
    if (!r.more) break;
  }
  const { file: merged, incoming } = applyPieces(file, came, o.device, o.mode);

  // 2. push what the server lacks: new versions and entries, and this device's refs when they changed
  const sent = { ...state.sent };
  for (const p of came) if (p.kind !== "refs") sent[p.id] = Math.max(sent[p.id] ?? -1, p.rev);
  const refsRev = Math.max(o.now ?? Date.now(), (state.refsRev ?? 0) + 1);
  const all = toPieces(merged, o.device, o.deviceName, refsRev);
  const refs = all.find((p) => p.id === refsId(o.device))!;
  const refsKey = JSON.stringify({ ...(refs as Extract<Piece, { kind: "refs" }>).refs, at: 0 });
  const out = [...unsent(all, sent), ...(refsKey !== state.refs ? [refs] : [])];
  for (let i = 0; i < out.length; i += BATCH) {
    const batch = out.slice(i, i + BATCH);
    const wire = await Promise.all(batch.map(async (p): Promise<WirePiece> => ({ id: p.id, rev: p.rev, ...(await seal(o.key, planId, p.id, p)) })));
    await o.transport.push(planId, wire);
    for (const p of batch) if (p.kind !== "refs") sent[p.id] = p.rev;
  }
  const pushedRefs = refsKey !== state.refs;
  return { file: merged, state: { cursor, sent, refs: refsKey, refsRev: pushedRefs ? refsRev : state.refsRev }, incoming, pushed: out.length };
}
