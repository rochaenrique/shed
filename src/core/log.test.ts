import { describe, expect, it } from "vitest";
import { entry, mergeLogs, removeEntries, viewLog, type LogEntry, type NewEntry } from "./log";

const D = "2026-12-07";
const at = (n: number, e: NewEntry, id = `e${n}`) => ({ ...e, id, at: n }) as LogEntry;

describe("log view", () => {
  it("sums blocks per day and lets the latest check-in per block win", () => {
    const log = [
      at(1, { kind: "checkin", workId: "a", date: D, hours: 1, block: "b1" }),
      at(2, { kind: "checkin", workId: "a", date: D, hours: 0.5, block: "b2" }),
      at(3, { kind: "checkin", workId: "a", date: D, hours: 0.75, block: "b1" }),
    ];
    expect(viewLog(log).actuals).toEqual([{ workId: "a", date: D, hours: 1.25 }]);
  });

  it("applies removals", () => {
    const tick = at(1, { kind: "tick", ref: "aligner", date: D });
    const log = [tick, ...removeEntries([tick], (e) => e.kind === "tick")];
    expect(viewLog(log).ticks.size).toBe(0);
    expect(viewLog([tick]).ticks.has(`aligner@${D}`)).toBe(true);
  });

  it("keeps done marks and the latest accepted plan", () => {
    const log = [
      at(1, { kind: "done", workId: "a", date: D }),
      at(2, { kind: "accept", from: D, alloc: [{ workId: "a", date: D, hours: 1 }] }),
      at(3, { kind: "accept", from: D, alloc: [{ workId: "a", date: D, hours: 2 }] }),
    ];
    const v = viewLog(log);
    expect(v.done.get("a")).toBe(D);
    expect(v.accepted?.alloc[0].hours).toBe(2);
  });
});

describe("log merge", () => {
  it("is a union by id: idempotent, commutative, in time order", () => {
    const a = [entry({ kind: "tick", ref: "x", date: D, at: 5 }), entry({ kind: "tick", ref: "y", date: D, at: 1 })];
    const b = [a[0], entry({ kind: "checkin", workId: "w", date: D, hours: 1, block: "day", at: 3 })];
    const m = mergeLogs(a, b);
    expect(m.map((e) => e.at)).toEqual([1, 3, 5]);
    expect(mergeLogs(m, m)).toEqual(m);
    expect(mergeLogs(b, a)).toEqual(m);
  });

  it("an untick on one device and a tick on the other both survive the merge", () => {
    const tick = entry({ kind: "tick", ref: "x", date: D, at: 1 });
    const phone = [tick, ...removeEntries([tick], () => true)];
    const laptop = [tick];
    expect(viewLog(mergeLogs(laptop, phone)).ticks.size).toBe(0);
  });
});
