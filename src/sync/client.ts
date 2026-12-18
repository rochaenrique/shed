import * as H from "@/core/history";
import type { PlanFile } from "@/core/plan-file";
import { applyPieces, refsId, toPieces, unsent, type Incoming, type Piece, type SyncMode } from "@/core/sync";
import { open, seal, type Sealed } from "@/lib/sync-crypto";
import { wirePlanId } from "./ids";
import { LIMITS, pieceBytes, type StoredPiece, type WirePiece } from "./protocol";

/**
 * One device's side of sync: pull what's new, apply it, push what the server
 * lacks. The transport is the HTTP API in the app, the protocol directly in tests.
 */
export interface Transport {
  push(planId: string, pieces: WirePiece[], label?: Sealed): Promise<{ seq: number }>;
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
  /** pieces sent so far, of how many (a first upload can be thousands) */
  onProgress?: (sent: number, total: number) => void;
}

export interface SyncResult {
  file: PlanFile;
  state: SyncState;
  incoming: Incoming;
  pushed: number;
  /** what came in, to apply to the plan as it is by now (edits made while syncing stay) */
  came: Piece[];
}

const BATCH = 400;

export async function syncOnce(file: PlanFile, state: SyncState, o: SyncOptions): Promise<SyncResult> {
  // the id the server knows the plan by (and that seals its pieces): the plan's own id, unless the server wouldn't take it
  const planId = wirePlanId(file.tree.planId);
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
  // in batches that stay under the server's request size; the plan's name (sealed) goes with the first
  const label = out.length ? await seal(o.key, planId, "label", { name: H.headNode(merged.tree)?.inputs.name ?? "" }) : undefined;
  let batch: { piece: Piece; wire: WirePiece }[] = [];
  let bytes = 0;
  let first = true;
  let done = 0;
  const flush = async () => {
    if (!batch.length) return;
    await o.transport.push(planId, batch.map((b) => b.wire), first ? label : undefined);
    first = false;
    done += batch.length;
    o.onProgress?.(done, out.length);
    for (const { piece } of batch) if (piece.kind !== "refs") sent[piece.id] = piece.rev;
    batch = [];
    bytes = 0;
  };
  for (const p of out) {
    const wire: WirePiece = { id: p.id, rev: p.rev, ...(await seal(o.key, planId, p.id, p)) };
    const size = pieceBytes(wire);
    if (size > LIMITS.requestBytes) throw new Error(`One version of this plan is too big to sync (${Math.round(size / 1e6)} MB).`);
    if (batch.length >= BATCH || bytes + size > LIMITS.requestBytes) await flush();
    batch.push({ piece: p, wire });
    bytes += size;
  }
  await flush();
  const pushedRefs = refsKey !== state.refs;
  return { file: merged, state: { cursor, sent, refs: refsKey, refsRev: pushedRefs ? refsRev : state.refsRev }, incoming, pushed: out.length, came };
}
