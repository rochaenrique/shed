import type { KeyEnvelope, Sealed } from "@/lib/sync-crypto";
import { WIRE_ID } from "./ids";

/**
 * The sync server's side (TODO: hosting, accounts and sync), without HTTP or a
 * database: route handlers call these with the signed-in user and a store
 * (`server/pg-store.ts` on Postgres, `memoryStore` here for tests).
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
  /** the plan's name, sealed by the device that last pushed (`{ name }`) */
  label: Sealed | null;
}

export interface SyncStore {
  planOwner(planId: string): Promise<string | null>;
  /**
   * Claims the plan for `userId` when nobody has (the first push), then keeps
   * each piece that's new or has a higher rev. Pieces of one plan get their seq
   * in the order they're committed (one push at a time per plan), so a pull
   * never skips past a piece still being written.
   */
  upsert(planId: string, userId: string, pieces: WirePiece[], now: number, label?: Sealed): Promise<number>;
  since(planId: string, seq: number, limit: number): Promise<StoredPiece[]>;
  plans(userId: string): Promise<PlanSummary[]>;
  userBytes(userId: string): Promise<number>;
  getEnvelope(userId: string): Promise<KeyEnvelope | null>;
  putEnvelope(userId: string, e: KeyEnvelope): Promise<void>;
  /** everything sync keeps for the user: plans, pieces, key (reset sync, delete account) */
  forget(userId: string): Promise<void>;
  /** one plan's pieces (the plan stays the user's, with its label; the key stays) */
  clear(planId: string): Promise<void>;
  /** counts a request in the user's current window and returns the count so far */
  hit(userId: string, window: number): Promise<number>;
}

/**
 * Requests to a Vercel function carry at most 4.5 MB either way: pushes and
 * pull pages stay under `requestBytes`; one piece can't be bigger than that.
 */
export const LIMITS = { piecesPerPush: 500, requestBytes: 3_500_000, userBytes: 300_000_000, pullPage: 1000, requestsPerMinute: 120 };

export class SyncError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 413 | 429,
    message: string,
  ) {
    super(message);
  }
}

/** plan and piece ids (`ids.ts` makes every id a plan holds into one of these) */
const ID = WIRE_ID;
const B64 = /^[A-Za-z0-9+/=]*$/;
export const pieceBytes = (p: Sealed) => p.ct.length + p.iv.length;

const checkSealed = (s: Sealed | undefined, what: string) => {
  if (!s || typeof s.iv !== "string" || typeof s.ct !== "string" || !B64.test(s.iv) || !B64.test(s.ct)) throw new SyncError(400, `bad ciphertext on ${what}`);
};

function checkPiece(p: WirePiece) {
  if (!p || typeof p.id !== "string" || !ID.test(p.id)) throw new SyncError(400, `bad piece id${p && typeof p.id === "string" ? ` "${p.id.slice(0, 120)}"` : ""}`);
  if (typeof p.rev !== "number" || !Number.isFinite(p.rev)) throw new SyncError(400, `bad rev on ${p.id}`);
  checkSealed(p, p.id);
  if (pieceBytes(p) > LIMITS.requestBytes) throw new SyncError(413, `${p.id} is too big`);
}

/** What the server would say about one piece (null: it takes it), so a device can leave out the ones it wouldn't. */
export function pieceProblem(p: WirePiece): string | null {
  try {
    checkPiece(p);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

const checkPlanId = (planId: string) => {
  if (typeof planId !== "string" || !ID.test(planId)) throw new SyncError(400, "bad plan id");
};

async function mine(store: SyncStore, userId: string, planId: string) {
  const owner = await store.planOwner(planId);
  if (owner !== null && owner !== userId) throw new SyncError(403, "not your plan");
  return owner !== null;
}

/** Rate limit: so many requests a minute per user. */
export async function limit(store: SyncStore, userId: string, now = Date.now()) {
  if ((await store.hit(userId, Math.floor(now / 60_000))) > LIMITS.requestsPerMinute) throw new SyncError(429, "too many requests; try again in a minute");
}

export async function push(store: SyncStore, userId: string, planId: string, pieces: WirePiece[], now = Date.now(), label?: Sealed): Promise<{ seq: number }> {
  checkPlanId(planId);
  if (!Array.isArray(pieces) || pieces.length > LIMITS.piecesPerPush) throw new SyncError(400, `send at most ${LIMITS.piecesPerPush} pieces at a time`);
  pieces.forEach(checkPiece);
  if (label !== undefined) checkSealed(label, "the label");
  const adding = pieces.reduce((n, p) => n + pieceBytes(p), 0);
  if (adding > LIMITS.requestBytes) throw new SyncError(413, "too much in one push");
  await mine(store, userId, planId);
  if ((await store.userBytes(userId)) + adding > LIMITS.userBytes) throw new SyncError(413, "this account's storage is full");
  // the same piece twice in one push: the higher rev
  const one = new Map<string, WirePiece>();
  for (const p of pieces) if ((one.get(p.id)?.rev ?? -Infinity) < p.rev) one.set(p.id, p);
  return { seq: await store.upsert(planId, userId, [...one.values()], now, label) };
}

export async function pull(store: SyncStore, userId: string, planId: string, since: number, limit = LIMITS.pullPage): Promise<{ pieces: StoredPiece[]; cursor: number; more: boolean }> {
  checkPlanId(planId);
  const after = Number.isFinite(since) && since >= 0 ? since : 0;
  // a plan nobody pushed yet is empty (the first push claims it)
  if (!(await mine(store, userId, planId))) return { pieces: [], cursor: after, more: false };
  const n = Math.max(1, Math.min(limit, LIMITS.pullPage));
  const got = await store.since(planId, after, n + 1);
  // a page stays under the request size (always at least one piece)
  const pieces: StoredPiece[] = [];
  let bytes = 0;
  for (const p of got.slice(0, n)) {
    bytes += pieceBytes(p);
    if (pieces.length && bytes > LIMITS.requestBytes) break;
    pieces.push(p);
  }
  return { pieces, cursor: pieces.length ? pieces[pieces.length - 1].seq : after, more: got.length > pieces.length };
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

/** Reset sync (a forgotten passphrase): the server forgets the plans and the key; devices upload again. */
export const forget = (store: SyncStore, userId: string) => store.forget(userId);

/**
 * Clean sync of one plan ("override from this device"): the server drops the
 * plan's pieces, and the device that asked uploads its plan again. The key and
 * the account's other plans stay. Pieces pushed after get later seqs, so other
 * devices' cursors still find them.
 */
export async function clear(store: SyncStore, userId: string, planId: string) {
  checkPlanId(planId);
  if (await mine(store, userId, planId)) await store.clear(planId);
}

/** For tests and local development. */
export function memoryStore(): SyncStore {
  const owners = new Map<string, string>();
  const labels = new Map<string, Sealed>();
  const pieces = new Map<string, Map<string, StoredPiece>>();
  const touched = new Map<string, number>();
  const envelopes = new Map<string, KeyEnvelope>();
  const hits = new Map<string, number>();
  let seq = 0;
  const owned = (user: string) => [...owners].filter(([, u]) => u === user).map(([id]) => id);
  return {
    async planOwner(id) {
      return owners.get(id) ?? null;
    },
    async upsert(planId, user, list, now, label) {
      if (!owners.has(planId)) owners.set(planId, user);
      const m = pieces.get(planId) ?? new Map<string, StoredPiece>();
      pieces.set(planId, m);
      for (const p of list) {
        const have = m.get(p.id);
        if (have && have.rev >= p.rev) continue;
        m.set(p.id, { id: p.id, rev: p.rev, iv: p.iv, ct: p.ct, seq: ++seq });
      }
      if (label) labels.set(planId, label);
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
      return owned(user).map((planId) => {
        const all = [...(pieces.get(planId)?.values() ?? [])];
        return { planId, updatedAt: touched.get(planId) ?? 0, pieces: all.length, bytes: all.reduce((n, p) => n + pieceBytes(p), 0), label: labels.get(planId) ?? null };
      });
    },
    async userBytes(user) {
      return owned(user).reduce((n, id) => n + [...(pieces.get(id)?.values() ?? [])].reduce((m, p) => m + pieceBytes(p), 0), 0);
    },
    async getEnvelope(user) {
      return envelopes.get(user) ?? null;
    },
    async putEnvelope(user, e) {
      envelopes.set(user, e);
    },
    async forget(user) {
      for (const id of owned(user)) {
        owners.delete(id);
        pieces.delete(id);
        labels.delete(id);
        touched.delete(id);
      }
      envelopes.delete(user);
    },
    async clear(planId) {
      pieces.delete(planId);
    },
    async hit(user, window) {
      const k = `${user}|${window}`;
      const n = (hits.get(k) ?? 0) + 1;
      hits.set(k, n);
      return n;
    },
  };
}
