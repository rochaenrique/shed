import type { KeyEnvelope, Sealed } from "@/lib/sync-crypto";

/**
 * The sync server's side (TODO: hosting, accounts and sync), without HTTP or a
 * database: route handlers call these with the signed-in user and a store.
 * The server keeps encrypted pieces and never merges anything; plans belong to
 * the account that first pushed them.
 */

/** A piece as the server sees it: its id and revision in the clear, the rest sealed. */
export interface WirePiece extends Sealed {
  id: string;
  rev: number;
}
export interface StoredPiece extends WirePiece {
  seq: number;
}

export interface PlanSummary {
  planId: string;
  updatedAt: number;
  pieces: number;
  bytes: number;
}

export interface SyncStore {
  planOwner(planId: string): Promise<string | null>;
  claimPlan(planId: string, userId: string): Promise<void>;
  /** keeps a piece only if it's new or its rev is higher; returns the last seq */
  upsert(planId: string, pieces: WirePiece[], now: number): Promise<number>;
  since(planId: string, seq: number, limit: number): Promise<StoredPiece[]>;
  plans(userId: string): Promise<PlanSummary[]>;
  userBytes(userId: string): Promise<number>;
  getEnvelope(userId: string): Promise<KeyEnvelope | null>;
  putEnvelope(userId: string, e: KeyEnvelope): Promise<void>;
}

export const LIMITS = { piecesPerPush: 500, pieceBytes: 1 << 20, userBytes: 200 << 20, pullPage: 1000 };

export class SyncError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 413,
    message: string,
  ) {
    super(message);
  }
}

const ID = /^[A-Za-z0-9:_-]{1,100}$/;
const B64 = /^[A-Za-z0-9+/=]*$/;

function checkPiece(p: WirePiece) {
  if (!p || typeof p.id !== "string" || !ID.test(p.id)) throw new SyncError(400, "bad piece id");
  if (typeof p.rev !== "number" || !Number.isFinite(p.rev)) throw new SyncError(400, `bad rev on ${p.id}`);
  if (typeof p.iv !== "string" || typeof p.ct !== "string" || !B64.test(p.iv) || !B64.test(p.ct)) throw new SyncError(400, `bad ciphertext on ${p.id}`);
  if (p.ct.length > LIMITS.pieceBytes) throw new SyncError(413, `${p.id} is too big`);
}

async function own(store: SyncStore, userId: string, planId: string, claim: boolean) {
  if (!ID.test(planId)) throw new SyncError(400, "bad plan id");
  const owner = await store.planOwner(planId);
  if (owner === null && claim) return store.claimPlan(planId, userId);
  if (owner === null) throw new SyncError(404, "no such plan");
  if (owner !== userId) throw new SyncError(403, "not your plan");
}

export async function push(store: SyncStore, userId: string, planId: string, pieces: WirePiece[], now = Date.now()): Promise<{ seq: number }> {
  if (!Array.isArray(pieces) || pieces.length > LIMITS.piecesPerPush) throw new SyncError(400, `send at most ${LIMITS.piecesPerPush} pieces at a time`);
  pieces.forEach(checkPiece);
  await own(store, userId, planId, true);
  const adding = pieces.reduce((n, p) => n + p.ct.length + p.iv.length, 0);
  if ((await store.userBytes(userId)) + adding > LIMITS.userBytes) throw new SyncError(413, "this account's storage is full");
  return { seq: await store.upsert(planId, pieces, now) };
}

export async function pull(store: SyncStore, userId: string, planId: string, since: number, limit = LIMITS.pullPage): Promise<{ pieces: StoredPiece[]; cursor: number; more: boolean }> {
  if (!ID.test(planId)) throw new SyncError(400, "bad plan id");
  // a plan nobody pushed yet is empty (the first push claims it)
  if ((await store.planOwner(planId)) === null) return { pieces: [], cursor: since, more: false };
  await own(store, userId, planId, false);
  const n = Math.max(1, Math.min(limit, LIMITS.pullPage));
  const got = await store.since(planId, Number.isFinite(since) ? since : 0, n + 1);
  const pieces = got.slice(0, n);
  return { pieces, cursor: pieces.length ? pieces[pieces.length - 1].seq : since, more: got.length > n };
}

export const plans = (store: SyncStore, userId: string) => store.plans(userId);

export async function getEnvelope(store: SyncStore, userId: string) {
  return store.getEnvelope(userId);
}

/** The first device sets the envelope; later ones only replace it knowing the current one (a passphrase change). */
export async function putEnvelope(store: SyncStore, userId: string, e: KeyEnvelope, replacing: KeyEnvelope | null) {
  if (!e || e.v !== 1 || e.kdf !== "PBKDF2-SHA256" || !(e.iterations >= 100_000) || ![e.salt, e.iv, e.wrapped].every((x) => typeof x === "string" && B64.test(x))) throw new SyncError(400, "bad key envelope");
  const cur = await store.getEnvelope(userId);
  if (cur && JSON.stringify(cur) !== JSON.stringify(replacing)) throw new SyncError(409, "the account's key changed; unlock again");
  await store.putEnvelope(userId, e);
}

/** For tests and local development. */
export function memoryStore(): SyncStore {
  const owners = new Map<string, string>();
  const pieces = new Map<string, Map<string, StoredPiece>>();
  const touched = new Map<string, number>();
  const envelopes = new Map<string, KeyEnvelope>();
  let seq = 0;
  const size = (p: WirePiece) => p.ct.length + p.iv.length;
  return {
    async planOwner(id) {
      return owners.get(id) ?? null;
    },
    async claimPlan(id, user) {
      owners.set(id, user);
    },
    async upsert(planId, list, now) {
      const m = pieces.get(planId) ?? new Map<string, StoredPiece>();
      pieces.set(planId, m);
      for (const p of list) {
        const have = m.get(p.id);
        if (have && have.rev >= p.rev) continue;
        m.set(p.id, { id: p.id, rev: p.rev, iv: p.iv, ct: p.ct, seq: ++seq });
      }
      touched.set(planId, now);
      return seq;
    },
    async since(planId, after, limit) {
      return [...(pieces.get(planId)?.values() ?? [])]
        .filter((p) => p.seq > after)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit);
    },
    async plans(user) {
      return [...owners].filter(([, u]) => u === user).map(([planId]) => {
        const all = [...(pieces.get(planId)?.values() ?? [])];
        return { planId, updatedAt: touched.get(planId) ?? 0, pieces: all.length, bytes: all.reduce((n, p) => n + size(p), 0) };
      });
    },
    async userBytes(user) {
      return [...owners].filter(([, u]) => u === user).reduce((n, [id]) => n + [...(pieces.get(id)?.values() ?? [])].reduce((m, p) => m + size(p), 0), 0);
    },
    async getEnvelope(user) {
      return envelopes.get(user) ?? null;
    },
    async putEnvelope(user, e) {
      envelopes.set(user, e);
    },
  };
}
