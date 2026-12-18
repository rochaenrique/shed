import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { studentExample } from "@/core/examples";
import * as H from "@/core/history";
import type { PlanFile } from "@/core/plan-file";
import { blankPlan } from "@/core/sync";
import { newAccountKey } from "@/lib/sync-crypto";
import { freshState, syncOnce, type Transport } from "@/sync/client";
import { LIMITS, type WirePiece } from "@/sync/protocol";
import { handleSync } from "./api";
import { makeAuth } from "./auth";
import { migrate } from "./migrate";
import { pgStore } from "./pg-store";
import { testDb } from "./test-db";

const ORIGIN = "http://localhost:3999";
const DESKTOP = "http://tauri.localhost";

let env: Awaited<ReturnType<typeof testDb>>;
let auth: ReturnType<typeof makeAuth>;
let store: ReturnType<typeof pgStore>;

beforeAll(async () => {
  env = await testDb();
  store = pgStore(env.sql);
  auth = makeAuth({ database: env.pool, secret: "test-secret-test-secret-test-secret-123", baseURL: ORIGIN, onDelete: (id) => store.forget(id), rateLimit: false });
  await migrate(env.sql, auth);
}, 60_000);
afterAll(() => env?.close());

/** Signs up and returns the bearer token (as the desktop app would). */
async function signUp(email: string) {
  const res = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin: DESKTOP }, body: JSON.stringify({ email, password: "a long password", name: email }) }),
  );
  expect(res.status).toBe(200);
  const token = res.headers.get("set-auth-token");
  expect(token).toBeTruthy();
  return token!;
}

const call = (token: string | null, action: string, method: string, body?: unknown) =>
  handleSync(
    new Request(`${ORIGIN}/api/sync/${action}`, { method, headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }),
    action,
    { auth, store },
  );

const http = (token: string): Transport => ({
  push: async (planId, pieces, label) => {
    const r = await call(token, "push", "POST", { planId, pieces, label });
    if (!r.ok) throw new Error(`${r.status} ${(await r.json()).error}`);
    return r.json();
  },
  pull: async (planId, since) => {
    const r = await call(token, "pull", "POST", { planId, since });
    if (!r.ok) throw new Error(`${r.status} ${(await r.json()).error}`);
    return r.json();
  },
});

describe("the sync server (Better Auth + Postgres)", () => {
  it("signs up with a bearer token; sync needs a session", async () => {
    const token = await signUp("ana@example.com");
    expect((await call(null, "plans", "GET")).status).toBe(401);
    expect((await call("nonsense", "plans", "GET")).status).toBe(401);
    const r = await call(token, "plans", "GET");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ plans: [] });
  });

  it("two devices sync a plan through the API; the plan's name is sealed; others can't touch it", async () => {
    const token = await signUp("bea@example.com");
    const { key, envelope } = await newAccountKey("correct horse", 100_000);
    expect((await call(token, "key", "PUT", { envelope, replacing: null })).status).toBe(200);
    expect(await (await call(token, "key", "GET")).json()).toEqual({ envelope });
    // a second device can't replace the key without knowing it
    expect((await call(token, "key", "PUT", { envelope: { ...envelope, salt: "AAAA" }, replacing: null })).status).toBe(409);

    const plan: PlanFile = { tree: H.createTree({ ...studentExample("2026-12-07"), name: "Bea's term" }, 1000), log: [] };
    const o = (device: string) => ({ transport: http(token), key, device, deviceName: device, mode: "apply" as const });
    const a = await syncOnce(plan, freshState(), o("Laptop"));
    expect(a.pushed).toBeGreaterThan(0);
    const b = await syncOnce(blankPlan(plan.tree.planId), freshState(), o("Phone"));
    expect(H.headNode(b.file.tree).inputs.name).toBe("Bea's term");

    const list = (await (await call(token, "plans", "GET")).json()).plans;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ planId: plan.tree.planId });
    expect(list[0].label.ct).toBeTruthy();
    expect(JSON.stringify(await env.sql.query("select * from sync_piece"))).not.toContain("Bea's term");

    const eve = await signUp("eve@example.com");
    expect((await call(eve, "pull", "POST", { planId: plan.tree.planId, since: 0 })).status).toBe(403);
    expect((await call(eve, "push", "POST", { planId: plan.tree.planId, pieces: [] })).status).toBe(403);
  });

  it("pieces get seqs in commit order; a higher rev replaces, a lower one doesn't; pull pages stay small", async () => {
    const token = await signUp("cy@example.com");
    const p = (id: string, rev: number, ct = "QUJD"): WirePiece => ({ id, rev, iv: "AAAA", ct });
    const planId = "plan-cy";
    await Promise.all([1, 2, 3, 4].map((i) => call(token, "push", "POST", { planId, pieces: [p(`n${i}`, 1), p("shared", i)] })));
    const all = (await (await call(token, "pull", "POST", { planId, since: 0 })).json()) as { pieces: { id: string; rev: number; seq: number }[] };
    expect(all.pieces.map((x) => x.id).sort()).toEqual(["n1", "n2", "n3", "n4", "shared"]);
    expect(all.pieces.find((x) => x.id === "shared")!.rev).toBe(4);
    const seqs = all.pieces.map((x) => x.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    await call(token, "push", "POST", { planId, pieces: [p("shared", 2)] });
    const after = await (await call(token, "pull", "POST", { planId, since: all.pieces.at(-1)!.seq })).json();
    expect(after.pieces).toEqual([]);

    // big pieces: one pull page stays under the request size
    const big = "A".repeat(1_200_000);
    for (let i = 0; i < 4; i++) expect((await call(token, "push", "POST", { planId: "plan-big", pieces: [p(`b${i}`, 1, big)] })).status).toBe(200);
    const page = await (await call(token, "pull", "POST", { planId: "plan-big", since: 0 })).json();
    expect(page.pieces.length).toBeLessThan(4);
    expect(page.more).toBe(true);
    expect((await call(token, "push", "POST", { planId: "plan-big", pieces: [p("x", 1, "A".repeat(LIMITS.requestBytes))] })).status).toBe(413);
  });

  it("reset sync forgets plans and key; deleting the account does too", async () => {
    const token = await signUp("dee@example.com");
    const { envelope } = await newAccountKey("pass phrase", 100_000);
    await call(token, "key", "PUT", { envelope, replacing: null });
    await call(token, "push", "POST", { planId: "plan-dee", pieces: [{ id: "a", rev: 1, iv: "AAAA", ct: "QUJD" }] });
    expect((await call(token, "forget", "POST")).status).toBe(200);
    expect(await (await call(token, "plans", "GET")).json()).toEqual({ plans: [] });
    expect(await (await call(token, "key", "GET")).json()).toEqual({ envelope: null });

    await call(token, "push", "POST", { planId: "plan-dee", pieces: [{ id: "a", rev: 1, iv: "AAAA", ct: "QUJD" }] });
    const del = await auth.handler(
      new Request(`${ORIGIN}/api/auth/delete-user`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}`, origin: DESKTOP }, body: JSON.stringify({ password: "a long password" }) }),
    );
    expect(del.status).toBe(200);
    expect((await env.sql.query("select * from sync_plan where plan_id = 'plan-dee'")).rows).toEqual([]);
    expect((await call(token, "plans", "GET")).status).toBe(401);
  });

  it("clean sync of one plan drops its pieces only; the plan stays yours, the key and other plans stay; later pushes get later seqs", async () => {
    const token = await signUp("gus@example.com");
    const other = await signUp("hal@example.com");
    const { envelope } = await newAccountKey("pass phrase", 100_000);
    await call(token, "key", "PUT", { envelope, replacing: null });
    const piece = (id: string) => ({ id, rev: 1, iv: "AAAA", ct: "QUJD" });
    const { seq } = await (await call(token, "push", "POST", { planId: "plan-gus", pieces: [piece("log:a"), piece("log:b")] })).json();
    await call(token, "push", "POST", { planId: "plan-gus-2", pieces: [piece("log:a")] });
    // an id the server never took before (as a piece was named for `auto-done:<id>@<date>`) is still refused: it's encoded now (sync/ids.ts)
    expect((await call(token, "push", "POST", { planId: "plan-gus", pieces: [piece("log:auto-done:x@2026-11-30")] })).status).toBe(400);

    expect((await call(other, "clear", "POST", { planId: "plan-gus" })).status).toBe(403);
    expect((await call(token, "clear", "POST", { planId: "plan-gus" })).status).toBe(200);
    expect((await (await call(token, "pull", "POST", { planId: "plan-gus", since: 0 })).json()).pieces).toEqual([]);
    expect((await (await call(token, "pull", "POST", { planId: "plan-gus-2", since: 0 })).json()).pieces).toHaveLength(1);
    expect(await (await call(token, "key", "GET")).json()).toEqual({ envelope });
    expect((await call(other, "push", "POST", { planId: "plan-gus", pieces: [piece("log:c")] })).status).toBe(403);

    await call(token, "push", "POST", { planId: "plan-gus", pieces: [piece("log:a")] });
    const after = await (await call(token, "pull", "POST", { planId: "plan-gus", since: seq })).json();
    expect(after.pieces.map((p: { id: string }) => p.id)).toEqual(["log:a"]);
  });

  it("rate limit: too many requests a minute is 429", async () => {
    const token = await signUp("fay@example.com");
    let last = 200;
    for (let i = 0; i <= LIMITS.requestsPerMinute + 1 && last === 200; i++) last = (await call(token, "plans", "GET")).status;
    expect(last).toBe(429);
  });
});
