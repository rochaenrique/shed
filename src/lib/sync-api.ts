import type { Sealed, KeyEnvelope } from "./sync-crypto";
import type { PlanSummary, StoredPiece, WirePiece } from "@/sync/protocol";
import type { Transport } from "@/sync/client";
import { inDesktopApp } from "./plan-store";

/**
 * The sync server over HTTP (TODO: hosting, accounts and sync), for the app.
 * The web app is served by the server itself (same origin, the session is a
 * cookie); the desktop app calls the hosted site and sends its token.
 */

/** The hosted site the desktop app syncs with (a build can set another). */
export const HOSTED = process.env.NEXT_PUBLIC_SHED_SERVER ?? "https://shed-snowy.vercel.app";

const SERVER_KEY = "shed-sync-server";
/** "" is this site; the desktop app, the hosted one. A different one can be set (Sync → Server), e.g. for development. */
export function serverBase(): string {
  const o = typeof localStorage === "undefined" ? null : localStorage.getItem(SERVER_KEY);
  if (o) return o.replace(/\/+$/, "");
  return inDesktopApp() ? HOSTED : "";
}
export function setServerBase(url: string | null) {
  if (url) localStorage.setItem(SERVER_KEY, url);
  else localStorage.removeItem(SERVER_KEY);
}

export class ApiError extends Error {
  /** 0: no answer (offline) */
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface SignedIn {
  userId: string;
  email: string;
  /** the desktop app's session (the web app's is a cookie) */
  token?: string;
}

export function syncApi(base: string, token?: string | null) {
  const call = async (path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> => {
    let res: Response;
    try {
      res = await fetch(base + path, {
        method: init.method ?? "GET",
        credentials: base ? "omit" : "same-origin",
        cache: "no-store",
        headers: { ...(init.body !== undefined && { "content-type": "application/json" }), ...(token && { authorization: `Bearer ${token}` }) },
        ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      });
    } catch {
      throw new ApiError(0, "Can't reach the sync server (offline?).");
    }
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      throw new ApiError(res.status, j.error ?? j.message ?? `${res.status} ${res.statusText}`);
    }
    return res;
  };
  const json = async <T>(path: string, init?: { method?: string; body?: unknown }) => (await call(path, init)).json() as Promise<T>;

  const signedIn = async (res: Response): Promise<SignedIn> => {
    const j = (await res.json()) as { token?: string; user: { id: string; email: string } };
    const t = res.headers.get("set-auth-token") ?? j.token;
    return { userId: j.user.id, email: j.user.email, ...(base && t && { token: t }) };
  };

  return {
    signUp: async (email: string, password: string) => signedIn(await call("/api/auth/sign-up/email", { method: "POST", body: { email, password, name: email.split("@")[0] } })),
    signIn: async (email: string, password: string) => signedIn(await call("/api/auth/sign-in/email", { method: "POST", body: { email, password } })),
    /** who's signed in, or null */
    session: async () => {
      const s = await json<{ user: { id: string; email: string } } | null>("/api/auth/get-session");
      return s ? { userId: s.user.id, email: s.user.email } : null;
    },
    signOut: () => call("/api/auth/sign-out", { method: "POST", body: {} }).then(() => {}),
    deleteAccount: (password: string) => call("/api/auth/delete-user", { method: "POST", body: { password } }).then(() => {}),

    plans: () => json<{ plans: PlanSummary[] }>("/api/sync/plans").then((r) => r.plans),
    getKey: () => json<{ envelope: KeyEnvelope | null }>("/api/sync/key").then((r) => r.envelope),
    putKey: (envelope: KeyEnvelope, replacing: KeyEnvelope | null) => call("/api/sync/key", { method: "PUT", body: { envelope, replacing } }).then(() => {}),
    forget: () => call("/api/sync/forget", { method: "POST", body: {} }).then(() => {}),
    /** drops one plan's pieces on the server (clean sync; the plan's id as on the wire) */
    clear: (planId: string) => call("/api/sync/clear", { method: "POST", body: { planId } }).then(() => {}),
    transport: (): Transport => ({
      push: (planId: string, pieces: WirePiece[], label?: Sealed) => json<{ seq: number }>("/api/sync/push", { method: "POST", body: { planId, pieces, label } }),
      pull: (planId: string, since: number) => json<{ pieces: StoredPiece[]; cursor: number; more: boolean }>("/api/sync/pull", { method: "POST", body: { planId, since } }),
    }),
  };
}

export type SyncApi = ReturnType<typeof syncApi>;
