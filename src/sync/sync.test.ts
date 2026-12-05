import { describe, expect, it } from "vitest";
import { studentExample } from "@/core/examples";
import * as H from "@/core/history";
import { entry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import { blankPlan, adoptWaiting } from "@/core/sync";
import { changePassphrase, newAccountKey, unlock } from "@/lib/sync-crypto";
import { freshState, syncOnce, type SyncState, type Transport } from "./client";
import { memoryStore, pull, push, SyncError } from "./protocol";

const ITER = 100_000; // the real default is higher; this keeps the tests quick

function setup() {
  const store = memoryStore();
  const as = (user: string): Transport => ({ push: (id, p) => push(store, user, id, p), pull: (id, since) => pull(store, user, id, since) });
  return { store, as };
}

const rename = (f: PlanFile, name: string, now: number): PlanFile => ({ ...f, tree: H.commit(f.tree, { ...H.headNode(f.tree).inputs, name }, { now }) });

describe("sync between two devices", async () => {
  const { key, envelope } = await newAccountKey("correct horse", ITER);

  it("a second device gets the plan, and edits and check-ins flow both ways", async () => {
    const { as } = setup();
    const t = as("ana");
    let laptop: PlanFile = { tree: H.createTree(studentExample("2026-12-07"), 1000), log: [] };
    let ls: SyncState = freshState();
    const o = (device: string) => ({ transport: t, key, device, deviceName: device, mode: "apply" as const });

    ({ file: laptop, state: ls } = await syncOnce(laptop, ls, o("Laptop")));
    let { file: phone, state: ps } = await syncOnce(blankPlan(laptop.tree.planId), freshState(), o("Phone"));
    expect(phone.tree.head).toBe(laptop.tree.head);
    expect(phone.tree.currentBranch).toBe("main");

    // the phone renames the plan and checks in; the laptop takes both
    phone = rename(phone, "From the phone", 2000);
    const w = H.headNode(phone.tree).inputs.work[0].id;
    phone = { ...phone, log: [entry({ kind: "checkin", workId: w, date: "2026-12-07", hours: 1, block: "day" })] };
    ({ file: phone, state: ps } = await syncOnce(phone, ps, o("Phone")));
    ({ file: laptop, state: ls } = await syncOnce(laptop, ls, o("Laptop")));
    expect(H.headNode(laptop.tree).inputs.name).toBe("From the phone");
    expect(laptop.tree.branches.main).toBe(phone.tree.head);
    expect(laptop.log).toHaveLength(1);

    // nothing new: nothing pushed (the refs only when they change)
    const again = await syncOnce(laptop, ls, o("Laptop"));
    expect(again.pushed).toBe(0);
  });

  it("both changed main: yours stays, theirs waits on a branch; review mode keeps even a forward move waiting", async () => {
    const { as } = setup();
    const t = as("ana");
    const o = (device: string, mode: "apply" | "review" = "apply") => ({ transport: t, key, device, deviceName: device, mode });
    let laptop: PlanFile = { tree: H.createTree(studentExample("2026-12-07"), 1000), log: [] };
    let ls = freshState();
    ({ file: laptop, state: ls } = await syncOnce(laptop, ls, o("Laptop")));
    let { file: phone, state: ps } = await syncOnce(blankPlan(laptop.tree.planId), freshState(), o("Phone"));

    laptop = rename(laptop, "Laptop's", 2000);
    phone = rename(phone, "Phone's", 3000);
    ({ file: phone, state: ps } = await syncOnce(phone, ps, o("Phone")));
    const r = await syncOnce(laptop, ls, o("Laptop"));
    ({ file: laptop, state: ls } = r);
    expect(H.headNode(laptop.tree).inputs.name).toBe("Laptop's");
    expect(r.incoming.review).toEqual([{ name: "main · Phone", of: "main", ahead: false }]);
    expect(H.headNode({ ...laptop.tree, head: laptop.tree.branches["main · Phone"] }).inputs.name).toBe("Phone's");

    // the phone's waiting branch doesn't come back to the laptop, and the laptop's main doesn't move the phone's
    ({ file: phone, state: ps } = await syncOnce(phone, ps, o("Phone")));
    expect(H.headNode(phone.tree).inputs.name).toBe("Phone's");
    expect(phone.tree.branches["main · Laptop"]).toBe(laptop.tree.branches.main);
    ({ file: laptop, state: ls } = await syncOnce(laptop, ls, o("Laptop")));
    expect(Object.keys(laptop.tree.branches).sort()).toEqual(["main", "main · Phone"]);

    // review mode: the phone only moved ahead of the laptop's main, and it still waits until "Use it"
    let desk: PlanFile = blankPlan(laptop.tree.planId);
    let ds = freshState();
    ({ file: desk, state: ds } = await syncOnce(desk, ds, o("Desk", "review")));
    const deskMain = desk.tree.branches.main;
    laptop = rename(laptop, "Laptop's, later", 4000);
    ({ file: laptop, state: ls } = await syncOnce(laptop, ls, o("Laptop")));
    const rr = await syncOnce(desk, ds, o("Desk", "review"));
    ({ file: desk, state: ds } = rr);
    expect(desk.tree.branches.main).toBe(deskMain);
    expect(rr.incoming.review.find((x) => x.name === "main · Laptop")).toMatchObject({ ahead: true });
    const used = adoptWaiting(desk.tree, "main · Laptop")!;
    expect(H.headNode(used).inputs.name).toBe("Laptop's, later");
    expect(used.branches["main · Laptop"]).toBeUndefined();
    // and once caught up, it doesn't come back
    const after = await syncOnce({ ...desk, tree: used }, ds, o("Desk", "review"));
    expect(after.incoming.review.some((x) => x.name === "main · Laptop")).toBe(false);
  });

  it("the server sees only ciphertext; others can't read a plan; the passphrase matters", async () => {
    const { store, as } = setup();
    const plan: PlanFile = { tree: H.createTree({ ...studentExample("2026-12-07"), name: "Secret plan" }, 1000), log: [] };
    await syncOnce(plan, freshState(), { transport: as("ana"), key, device: "L", deviceName: "L", mode: "apply" });
    const raw = JSON.stringify(await store.since(plan.tree.planId, 0, 1e6));
    expect(raw).not.toContain("Secret plan");
    await expect(pull(store, "eve", plan.tree.planId, 0)).rejects.toBeInstanceOf(SyncError);
    await expect(push(store, "eve", plan.tree.planId, [])).rejects.toMatchObject({ status: 403 });
    await expect(unlock(envelope, "wrong")).rejects.toThrow("Wrong passphrase.");
    // a new passphrase opens the same key: what's on the server still opens
    const moved = await changePassphrase(envelope, "correct horse", "battery staple", ITER);
    const again = await unlock(moved, "battery staple");
    const { file } = await syncOnce(blankPlan(plan.tree.planId), freshState(), { transport: as("ana"), key: again, device: "P", deviceName: "P", mode: "apply" });
    expect(H.headNode(file.tree).inputs.name).toBe("Secret plan");
  });
});
