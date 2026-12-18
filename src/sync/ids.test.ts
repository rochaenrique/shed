import { describe, expect, it } from "vitest";
import { autoDoneEntries } from "@/core/done-when-over";
import { EXAMPLES, studentExample } from "@/core/examples";
import { withGenerated } from "@/core/generate";
import * as H from "@/core/history";
import { actualsToLog, entry, type LogEntry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import type { PlanInput, Work } from "@/core/schema";
import { blankPlan, toPieces } from "@/core/sync";
import { newAccountKey } from "@/lib/sync-crypto";
import { freshState, syncOnce, type Transport } from "./client";
import { fromWireId, validWireId, wireId, wirePlanId } from "./ids";
import { memoryStore, pull, push, type WirePiece } from "./protocol";

const ITER = 100_000;

/** A seeded random (mulberry32), so a failure shows the same ids again. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ids of every shape a plan holds: the app's own, generated ones, and anything a file from outside could have. */
function randomId(r: () => number): string {
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const b36 = () => r().toString(36).slice(2, 9) || "x";
  const date = () => `2026-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-${String(1 + Math.floor(r() * 28)).padStart(2, "0")}`;
  const uuid = () => [8, 4, 4, 4, 12].map((n) => Array.from({ length: n }, () => "0123456789abcdef"[Math.floor(r() * 16)]).join("")).join("-");
  const any = () => Array.from({ length: Math.floor(r() * 140) }, () => String.fromCodePoint(pick([32, 35, 37, 47, 61, 64, 126, 0xe9, 0x4e2d, 0x1f600, 0]) || 33 + Math.floor(r() * 94))).join("");
  return pick([
    () => uuid(),
    () => b36(),
    () => `${b36()}@${date()}`, // a repeating task's copy
    () => `${b36()}@~${date()}`, // summed far copies (lazy.ts)
    () => `${b36()}@${date()}#${Math.floor(r() * 5)}`, // made by an event
    () => `auto-done:${b36()}@${date()}`,
    () => `migrated-${uuid()}@${date()}-${date()}-${Math.floor(r() * 300)}`,
    () => `${uuid()}@${date()}@${date()}@${date()}@${date()}`, // long
    () => any(),
  ])();
}

describe("piece ids", () => {
  it("the bad piece id: a meeting inside a repeating group, pinned at a time, logs `auto-done:<id>@<date>`, which the server refused", async () => {
    const work: Work[] = [
      { id: "grp", name: "Weekly", color: "#000", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 } },
      { id: "part", parent: "grp", name: "Sync meeting", color: "#000", demand: { kind: "fixed", hours: 1 }, doneWhenOver: true },
    ];
    const input: PlanInput = { ...studentExample("2026-11-23"), work, locks: [{ workId: "part@2026-11-30", date: "2026-12-01", hours: 1, start: "10:00" }] };
    const log = autoDoneEntries(input, [], { date: "2026-12-17", minute: 600 });
    expect(log.map((e) => e.id)).toEqual(["auto-done:part@2026-11-30"]);

    // as pieces were named before: the server turns the whole push down
    const store = memoryStore();
    const old: WirePiece = { id: `log:${log[0].id}`, rev: 1, iv: "AAAA", ct: "AAAA" };
    await expect(push(store, "ana", "p", [old])).rejects.toMatchObject({ status: 400, message: expect.stringContaining("bad piece id") });

    // now: it syncs, and another device gets the entry
    const { key } = await newAccountKey("correct horse", ITER);
    const t: Transport = { push: (id, p) => push(store, "ana", id, p), pull: (id, since) => pull(store, "ana", id, since) };
    const laptop: PlanFile = { tree: H.createTree(input, 1000), log };
    await syncOnce(laptop, freshState(), { transport: t, key, device: "aaaa1111", deviceName: "Laptop", mode: "apply" });
    const b = await syncOnce(blankPlan(laptop.tree.planId), freshState(), { transport: t, key, device: "bbbb2222", deviceName: "Phone", mode: "apply" });
    expect(b.file.log.map((e) => e.id)).toEqual(["auto-done:part@2026-11-30"]);
  });

  it("ids the server takes keep their piece id (pieces already there still match); others are encoded and read back", () => {
    expect(wireId("node", "0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("node:0f8fad5b-d9cb-469f-a165-70867728950e");
    expect(wireId("log", "auto-done:6f3gp6x")).toBe("log:auto-done:6f3gp6x");
    expect(wireId("refs", "1a2b3c4d")).toBe("refs:1a2b3c4d");
    expect(wirePlanId("0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("0f8fad5b-d9cb-469f-a165-70867728950e");
    const enc = wireId("log", "auto-done:6f3gp6x@2026-11-30");
    expect(enc).toMatch(/^log64:/);
    expect(fromWireId(enc)).toEqual({ kind: "log", id: "auto-done:6f3gp6x@2026-11-30" });
    expect(fromWireId("log:auto-done:6f3gp6x")).toEqual({ kind: "log", id: "auto-done:6f3gp6x" });
    const long = wireId("node", "x".repeat(97));
    expect(long).toMatch(/^nodeh:/);
    expect(fromWireId(long)).toBeNull();
    // a plan id is itself once encoded (a device opening it from the account uses that one)
    expect(wirePlanId(wirePlanId("my plan@home"))).toBe(wirePlanId("my plan@home"));
  });

  it("property: any id gives a piece id the server takes, different ids never share one, and encoded ones read back", () => {
    const r = rng(17);
    const seen = new Map<string, string>();
    const wrong: string[] = [];
    for (let i = 0; i < 5000; i++) {
      const id = randomId(r);
      for (const kind of ["node", "log", "refs"]) {
        const w = wireId(kind, id);
        if (!validWireId(w)) wrong.push(`not taken: ${kind} ${JSON.stringify(id)} → ${w}`);
        const was = seen.get(w);
        if (was !== undefined && was !== `${kind}|${id}`) wrong.push(`shared: ${w} for ${was} and ${kind}|${id}`);
        seen.set(w, `${kind}|${id}`);
        const back = fromWireId(w);
        if (back && (back.kind !== kind || back.id !== id)) wrong.push(`reads back wrong: ${w}`);
      }
      if (!validWireId(wirePlanId(id))) wrong.push(`plan id not taken: ${JSON.stringify(id)}`);
    }
    expect(wrong).toEqual([]);
    // the shapes all came up, encoded and hashed too
    expect([...seen.keys()].some((w) => w.startsWith("log64:"))).toBe(true);
    expect([...seen.keys()].some((w) => w.startsWith("logh:"))).toBe(true);
  });

  it("property: every example plan, with every task done once over, pinned and logged (and v2 log entries), syncs only ids the server takes", async () => {
    for (const x of EXAMPLES) {
      const base = x.make("2026-11-23") as PlanInput;
      const all = withGenerated(base);
      const input: PlanInput = {
        ...base,
        work: base.work.map((w) => ({ ...w, doneWhenOver: true })),
        locks: [...base.locks, ...all.work.map((w, i) => ({ workId: w.id, date: "2026-11-24", hours: 0.5, start: `${String(8 + (i % 10)).padStart(2, "0")}:00` }))],
      };
      const log: LogEntry[] = [
        ...autoDoneEntries(input, [], { date: "2027-12-31", minute: 0 }),
        ...actualsToLog(all.work.map((w) => ({ workId: w.id, date: "2026-11-24", hours: 1 }))),
        ...all.work.map((w) => entry({ kind: "done", workId: w.id, date: "2026-11-24" })),
      ];
      expect(log.some((e) => e.id.includes("@")), x.id).toBe(all.work.some((w) => w.id.includes("@")));
      const pieces = toPieces({ tree: H.createTree(input, 1000), log }, "1a2b3c4d", "Laptop");
      const bad = pieces.filter((p) => !validWireId(p.id));
      expect(bad.map((p) => p.id), x.id).toEqual([]);
      expect(new Set(pieces.map((p) => p.id)).size, x.id).toBe(pieces.length);
    }
  });
});

describe("plan ids", async () => {
  const { key } = await newAccountKey("correct horse", ITER);

  it("a plan whose id the server wouldn't take syncs under its encoded id, and opens from there on another device", async () => {
    const store = memoryStore();
    const t: Transport = { push: (id, p) => push(store, "ana", id, p), pull: (id, since) => pull(store, "ana", id, since) };
    const f: PlanFile = { tree: { ...H.createTree({ ...studentExample("2026-12-07"), name: "Imported" }, 1000), planId: "plan from a file @ home" }, log: [] };
    await syncOnce(f, freshState(), { transport: t, key, device: "aaaa1111", deviceName: "L", mode: "apply" });
    const [listed] = await store.plans("ana");
    expect(listed.planId).toBe(wirePlanId(f.tree.planId));
    const got = await syncOnce(blankPlan(listed.planId), freshState(), { transport: t, key, device: "bbbb2222", deviceName: "P", mode: "apply" });
    expect(H.headNode(got.file.tree).inputs.name).toBe("Imported");
  });
});
