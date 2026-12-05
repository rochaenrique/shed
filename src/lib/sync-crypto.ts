/**
 * End-to-end encryption for sync (TODO: hosting, accounts and sync), with
 * WebCrypto only (browsers, the desktop app's web view, Node).
 *
 * - Each account has a random **data key** (AES-256-GCM) that encrypts every piece.
 * - The data key is stored on the server **wrapped** by a key derived from the
 *   user's sync passphrase (PBKDF2-SHA256, per-account salt). Changing the
 *   passphrase re-wraps it; nothing else is re-encrypted.
 * - A piece is encrypted with its plan id and piece id as additional data, so
 *   the server can't swap one piece's ciphertext for another's.
 */

/** What the server keeps for an account: enough to unwrap the data key with the passphrase. */
export interface KeyEnvelope {
  v: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  wrapped: string;
}

/** An encrypted piece as the server stores it (plus its plan, its id and rev in the clear). */
export interface Sealed {
  iv: string;
  ct: string;
}

export const KDF_ITERATIONS = 600_000;

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("This browser can't encrypt (WebCrypto is missing, or the page isn't served over HTTPS).");
  return s;
};
const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (b: ArrayBuffer | Uint8Array) => {
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function passphraseKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey("raw", enc.encode(passphrase.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const importDataKey = (raw: Uint8Array, extractable = false) => subtle().importKey("raw", raw as BufferSource, "AES-GCM", extractable, ["encrypt", "decrypt"]);

/** A new data key, and its envelope under `passphrase` (first device of an account). */
export async function newAccountKey(passphrase: string, iterations = KDF_ITERATIONS): Promise<{ key: CryptoKey; envelope: KeyEnvelope }> {
  const raw = random(32);
  const envelope = await wrapRaw(raw, passphrase, iterations);
  return { key: await importDataKey(raw), envelope };
}

async function wrapRaw(raw: Uint8Array, passphrase: string, iterations: number): Promise<KeyEnvelope> {
  const salt = random(16);
  const iv = random(12);
  const kek = await passphraseKey(passphrase, salt, iterations);
  const wrapped = await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: enc.encode("shed-data-key") }, kek, raw as BufferSource);
  return { v: 1, kdf: "PBKDF2-SHA256", iterations, salt: toB64(salt), iv: toB64(iv), wrapped: toB64(wrapped) };
}

async function unwrapRaw(envelope: KeyEnvelope, passphrase: string): Promise<Uint8Array> {
  const kek = await passphraseKey(passphrase, fromB64(envelope.salt), envelope.iterations);
  try {
    return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: fromB64(envelope.iv) as BufferSource, additionalData: enc.encode("shed-data-key") }, kek, fromB64(envelope.wrapped) as BufferSource));
  } catch {
    throw new Error("Wrong passphrase.");
  }
}

/** The data key, from the account's envelope and the passphrase ("Wrong passphrase." otherwise). */
export async function unlock(envelope: KeyEnvelope, passphrase: string): Promise<CryptoKey> {
  return importDataKey(await unwrapRaw(envelope, passphrase));
}

/** The same data key under a new passphrase (the old one is needed to open it). */
export async function changePassphrase(envelope: KeyEnvelope, oldPassphrase: string, newPassphrase: string, iterations = KDF_ITERATIONS): Promise<KeyEnvelope> {
  return wrapRaw(await unwrapRaw(envelope, oldPassphrase), newPassphrase, iterations);
}

const aad = (planId: string, pieceId: string) => enc.encode(`${planId}\u0000${pieceId}`);

// pieces are gzipped before they're encrypted: versions are whole plans and compress well,
// and requests to the server are capped at a few MB
async function pipe(bytes: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(t));
  return new Uint8Array(await out.arrayBuffer());
}

export async function seal(key: CryptoKey, planId: string, pieceId: string, value: unknown): Promise<Sealed> {
  const iv = random(12);
  const packed = await pipe(enc.encode(JSON.stringify(value)), new CompressionStream("gzip"));
  const ct = await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: aad(planId, pieceId) }, key, packed as BufferSource);
  return { iv: toB64(iv), ct: toB64(ct) };
}

export async function open<T>(key: CryptoKey, planId: string, pieceId: string, s: Sealed): Promise<T> {
  const pt = await subtle().decrypt({ name: "AES-GCM", iv: fromB64(s.iv) as BufferSource, additionalData: aad(planId, pieceId) }, key, fromB64(s.ct) as BufferSource);
  return JSON.parse(dec.decode(await pipe(new Uint8Array(pt), new DecompressionStream("gzip")))) as T;
}

/**
 * A device that stays unlocked keeps the data key as it is (a non-extractable
 * CryptoKey can be stored in IndexedDB), so its bytes never leave WebCrypto.
 */
