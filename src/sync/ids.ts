/**
 * Ids on the wire. The server takes plan and piece ids made of
 * `[A-Za-z0-9:_-]`, at most 100 characters (`protocol.ts`). The ids inside a
 * plan can be anything: a repeating task's copies are `<id>@<date>`, events
 * make `<id>@<date>#<n>`, and a plan file from outside can hold any string.
 * Some become log entry ids (`auto-done:<task>`, `migrated-<task>-…`), so a
 * piece id can't simply be "log:" plus the entry's id.
 *
 * - An id that already fits stays as it was (`node:<id>`, `log:<id>`,
 *   `refs:<device>`), so pieces pushed before this keep matching.
 * - Any other is `<kind>64:` and its UTF-8 in base64url (it reads back with
 *   `fromWireId`), or, when that is too long, `<kind>h:` and a 128-bit hash.
 *   No id that fits starts like that (those start with "<kind>:").
 *
 * Nothing has to read an id back: a piece carries its own id inside what is
 * sealed, and the same id always gives the same piece id on every device.
 */

/** What the server takes (`protocol.ts` checks every id with it). */
export const WIRE_ID = /^[A-Za-z0-9:_-]{1,100}$/;
export const validWireId = (id: unknown): id is string => typeof id === "string" && WIRE_ID.test(id);

const MAX = 100;

const base64url = (s: string) => {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromBase64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** 128 bits (cyrb128, four mixed 32-bit lanes): different ids in one plan never meet by chance. */
function hash(s: string): string {
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(36).padStart(7, "0")).join("") + s.length.toString(36);
}

/** "node", "log", "refs": the piece id for an id of that kind (always one the server takes). */
export function wireId(kind: string, id: string): string {
  const plain = `${kind}:${id}`;
  if (WIRE_ID.test(plain)) return plain;
  const b = `${kind}64:${base64url(id)}`;
  return b.length <= MAX ? b : `${kind}h:${hash(id)}`;
}

/** The kind and id a piece id stands for (null for a hashed one: its id is only inside the piece). Kinds: node, log, refs, plan. */
export function fromWireId(wire: string): { kind: string; id: string } | null {
  const m = /^(node|log|refs|plan)(64|h)?:(.*)$/.exec(wire);
  if (!m || m[2] === "h") return null;
  if (!m[2]) return { kind: m[1], id: m[3] };
  try {
    return { kind: m[1], id: fromBase64url(m[3]) };
  } catch {
    return null;
  }
}

/**
 * The plan's id on the wire: itself when the server takes it (every plan made
 * in the app: a UUID), else encoded like a piece id. It is what seals pieces
 * too, so all devices use this one (a plan opened from the account has it already).
 */
export const wirePlanId = (planId: string) => (WIRE_ID.test(planId) ? planId : wireId("plan", planId));
