import * as H from "@/core/history";
import type { PlanFile } from "@/core/plan-file";
import { applyPieces, refsId, toPieces, unsent, type Incoming, type Piece, type SyncMode } from "@/core/sync";
import { open, seal, type Sealed } from "@/lib/sync-crypto";
import { fromWireId, wirePlanId } from "./ids";
import { LIMITS, pieceBytes, pieceProblem, type StoredPiece, type WirePiece } from "./protocol";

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
  /**
   * A piece from the server that doesn't open is left out (and reported) when
   * others in the same sync open, or with this on (the caller checked the key
   * is the account's). Otherwise it's taken as a key changed elsewhere and the
   * sync stops, without moving the cursor (`KEY_CHANGED`).
   */
  skipUnreadable?: boolean;
}

/** A piece left out of this sync, and why (the rest went through). */
export interface Skipped {
  /** the piece's id on the wire */
  id: string;
  /** what it stands for, readable (a version, a log entry…) */
  what: string;
  why: string;
}

export interface SyncResult {
  file: PlanFile;
  state: SyncState;
  incoming: Incoming;
  pushed: number;
  /** what came in, to apply to the plan as it is by now (edits made while syncing stay) */
  came: Piece[];
  /** pieces that couldn't go up or come in; the others did (those to push are tried again next time) */
  skipped: Skipped[];
}

const BATCH = 400;

/** The message when nothing from the server opens with this device's key. */
export const KEY_CHANGED = "A piece on the server can't be opened with this key: it was written with another passphrase. Reset sync from a device that has the plan.";

const describe = (id: string) => {
  const w = fromWireId(id);
  if (!w) return id;
  return w.kind === "node" ? `version ${w.id}` : w.kind === "log" ? `log entry ${w.id}` : w.kind === "refs" ? `branches of device ${w.id}` : w.id;
};

/** A push the server turned down as wrong (a bad piece in it), not the network, the session or a full account. */
const isBadRequest = (e: unknown) => (e as { status?: unknown })?.status === 400;

export async function syncOnce(file: PlanFile, state: SyncState, o: SyncOptions): Promise<SyncResult> {
  // the id the server knows the plan by (and that seals its pieces): the plan's own id, unless the server wouldn't take it
  const planId = wirePlanId(file.tree.planId);
  const skipped: Skipped[] = [];
  // 1. pull everything new (all of it before applying, so a branch never points at a version not yet here)
  const came: Piece[] = [];
  const unreadable: StoredPiece[] = [];
  let cursor = state.cursor;
  for (;;) {
    const r = await o.transport.pull(planId, cursor);
    for (const p of r.pieces) {
      try {
        came.push(await open<Piece>(o.key, planId, p.id, p));
      } catch {
        unreadable.push(p);
      }
    }
    cursor = r.cursor;
    if (!r.more) break;
  }
  // none opened: most likely a key changed elsewhere (stop, the cursor stays); some did: those few are broken, the rest goes on
  if (unreadable.length && !came.length && !o.skipUnreadable) throw new Error(KEY_CHANGED);
  for (const p of unreadable) skipped.push({ id: p.id, what: describe(p.id), why: "can't be opened with this key" });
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
  type Out = { piece: Piece; wire: WirePiece };
  let batch: Out[] = [];
  let bytes = 0;
  let first = true;
  let done = 0;
  let pushedRefs = false;
  let pushed = 0;
  const sentOk = (list: Out[]) => {
    pushed += list.length;
    for (const { piece } of list) if (piece.kind !== "refs") sent[piece.id] = piece.rev;
    if (list.some((b) => b.piece.kind === "refs")) pushedRefs = true;
  };
  // one push; a request the server turns down as wrong is halved until the pieces it won't take are found and left out
  const send = async (list: Out[]): Promise<void> => {
    try {
      await o.transport.push(planId, list.map((b) => b.wire), first ? label : undefined);
      first = false;
      sentOk(list);
    } catch (e) {
      if (!isBadRequest(e)) throw e;
      if (list.length === 1) return void skipped.push({ id: list[0].wire.id, what: describe(list[0].wire.id), why: (e as Error).message });
      const half = Math.ceil(list.length / 2);
      await send(list.slice(0, half));
      await send(list.slice(half));
    }
  };
  const flush = async () => {
    if (!batch.length) return;
    await send(batch);
    done += batch.length;
    o.onProgress?.(done, out.length);
    batch = [];
    bytes = 0;
  };
  for (const p of out) {
    const wire: WirePiece = { id: p.id, rev: p.rev, ...(await seal(o.key, planId, p.id, p)) };
    // what the server wouldn't take stays out (and is tried again next time), so the rest still goes up
    const problem = pieceProblem(wire);
    if (problem) {
      const size = pieceBytes(wire);
      skipped.push({ id: p.id, what: describe(p.id), why: size > LIMITS.requestBytes ? `too big to sync (${Math.round(size / 1e6)} MB)` : problem });
      continue;
    }
    const size = pieceBytes(wire);
    if (batch.length >= BATCH || bytes + size > LIMITS.requestBytes) await flush();
    batch.push({ piece: p, wire });
    bytes += size;
  }
  await flush();
  return { file: merged, state: { cursor, sent, refs: pushedRefs ? refsKey : state.refs, refsRev: pushedRefs ? refsRev : state.refsRev }, incoming, pushed, came, skipped };
}
