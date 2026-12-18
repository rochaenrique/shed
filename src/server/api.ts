import type { KeyEnvelope, Sealed } from "../lib/sync-crypto";
import * as P from "../sync/protocol";
import { DESKTOP_ORIGINS, extraOrigins, type Auth } from "./auth";

/**
 * The HTTP side of sync (`app/api/sync/[action]/route.api.ts`), apart from
 * Next so tests call it with plain Requests:
 * - POST push { planId, pieces, label? } → { seq }
 * - POST pull { planId, since } → { pieces, cursor, more }
 * - GET plans → { plans }
 * - GET key → { envelope } · PUT key { envelope, replacing } (the first device, a passphrase change)
 * - POST forget → reset sync: the server drops this account's plans and key
 * - POST clear { planId } → clean sync of one plan: the server drops its pieces (the device then uploads it again)
 * All need a session: the cookie (web app) or `Authorization: Bearer` (desktop).
 */

/** CORS for the desktop app (another origin); the web app is same-origin and needs none. */
export function withCors(req: Request, res: Response): Response {
  const origin = req.headers.get("origin");
  if (!origin || ![...DESKTOP_ORIGINS, ...extraOrigins()].includes(origin)) return res;
  const h = new Headers(res.headers);
  h.set("Access-Control-Allow-Origin", origin);
  h.set("Access-Control-Allow-Headers", "authorization, content-type");
  h.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  h.set("Access-Control-Expose-Headers", "set-auth-token");
  h.set("Access-Control-Max-Age", "600");
  h.append("Vary", "Origin");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export const preflight = (req: Request) => withCors(req, new Response(null, { status: 204 }));

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new P.SyncError(400, "the body isn't JSON");
  }
}

export async function handleSync(req: Request, action: string, deps: { auth: Auth; store: P.SyncStore }): Promise<Response> {
  const { auth, store } = deps;
  try {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session) return json({ error: "sign in first" }, 401);
    const user = session.user.id;
    await P.limit(store, user);
    const m = req.method;
    if (action === "push" && m === "POST") {
      const b = await body<{ planId: string; pieces: P.WirePiece[]; label?: Sealed }>(req);
      return json(await P.push(store, user, b.planId, b.pieces, Date.now(), b.label));
    }
    if (action === "pull" && m === "POST") {
      const b = await body<{ planId: string; since: number }>(req);
      return json(await P.pull(store, user, b.planId, Number(b.since)));
    }
    if (action === "plans" && m === "GET") return json({ plans: await P.plans(store, user) });
    if (action === "key" && m === "GET") return json({ envelope: await P.getEnvelope(store, user) });
    if (action === "key" && m === "PUT") {
      const b = await body<{ envelope: KeyEnvelope; replacing: KeyEnvelope | null }>(req);
      await P.putEnvelope(store, user, b.envelope, b.replacing ?? null);
      return json({ ok: true });
    }
    if (action === "clear" && m === "POST") {
      const b = await body<{ planId: string }>(req);
      await P.clear(store, user, b.planId);
      return json({ ok: true });
    }
    if (action === "forget" && m === "POST") {
      await P.forget(store, user);
      return json({ ok: true });
    }
    return json({ error: "no such request" }, 404);
  } catch (e) {
    if (e instanceof P.SyncError) return json({ error: e.message }, e.status);
    console.error("sync", action, e);
    return json({ error: "server error" }, 500);
  }
}
