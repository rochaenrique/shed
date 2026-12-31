import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry } from "@/core/log";
import { schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { blockToNotify, nextBlock, peekData, readSettings, remindersDue, trayText } from "./desktop-status";

const DAY = "2026-12-07";
const task = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...extra }) as Work;

describe("the tray and notifications", () => {
  it("says the block on now, then the next one, then nothing", async () => {
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("essay")] };
    p.locks = [{ workId: "essay", date: DAY, hours: 1, start: "10:00" }];
    const s = await schedule(p, createNodeSolver(), [], { now: { date: DAY, minute: 8 * 60 } });
    const before = nextBlock(p, s, [], DAY, 9 * 60);
    expect(before).toMatchObject({ name: "essay", start: 600, end: 660, now: false });
    expect(trayText(before)).toBe("next: essay 10:00–11:00 (1h)");
    expect(nextBlock(p, s, [], DAY, 10 * 60 + 30)).toMatchObject({ now: true });
    expect(nextBlock(p, s, [], DAY, 11 * 60)).toBeNull();
    expect(trayText(null)).toBe("nothing more planned today");
    // a List day, and the timer over it
    expect(trayText(null, "2h left · next: essay")).toBe("2h left · next: essay");
    expect(trayText(null, "2h left · next: essay", "lab · 1h05")).toBe("lab · 1h05 · 2h left");
    expect(trayText(before, null, "lab · 1h05")).toBe("lab · 1h05");
    // checked in: no longer next
    const log = [entry({ kind: "checkin", workId: "essay", date: DAY, hours: 1, block: "10:00", outcome: "done" })];
    expect(nextBlock(p, s, log, DAY, 9 * 60)).toBeNull();
  });

  it("Peek says how far a List day's tasks are, as time or percentages", async () => {
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("essay", { demand: { kind: "fixed", hours: 2 } })], dayKinds: [{ id: "k", from: DAY, to: DAY, kind: "list", hours: 1 }] };
    const log = [entry({ kind: "checkin", workId: "essay", date: "2026-12-06", hours: 1, block: "10:00", outcome: "partial" })];
    const s = await schedule(p, createNodeSolver(), log, { now: { date: DAY, minute: 8 * 60 } });
    expect(peekData(p, s, log, DAY, 9 * 60).list).toMatchObject([{ workId: "essay", hours: 1, how: { text: "1h of 2h done" } }]);
    expect(peekData(p, s, log, DAY, 9 * 60, true).list).toMatchObject([{ how: { text: "50% → 100%" } }]);
  });

  it("Peek says it of a Timeline day's blocks too, in percent when that is on", async () => {
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("essay", { demand: { kind: "fixed", hours: 2 } })] };
    p.locks = [{ workId: "essay", date: DAY, hours: 1, start: "10:00" }];
    const s = await schedule(p, createNodeSolver(), [], { now: { date: DAY, minute: 8 * 60 } });
    const first = (percents: boolean) => peekData(p, s, [], DAY, 9 * 60, percents).rest.find((r) => r.start === 600)!;
    expect(first(false).how).toBeUndefined();
    expect(first(true).how?.text).toMatch(/^\d+% → \d+%$/);
  });

  it("lists today's reminders not ticked", () => {
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("floss", { reminder: { minutes: 2 }, repeat: { every: 1 }, demand: { kind: "fixed", hours: 0 } }), task("other")] };
    expect(remindersDue(p, [], DAY)).toEqual(["floss (2m)"]);
    expect(remindersDue(p, [entry({ kind: "tick", ref: "check:floss", date: DAY })], DAY)).toEqual([]);
  });
});

describe("desktop settings", () => {
  it("notifies about a block at its start, or the minutes before it chosen", () => {
    const b = { name: "Essay", start: 600, end: 660, now: false };
    expect(blockToNotify(b, 600, 0)).toBe(b);
    expect(blockToNotify(b, 599, 0)).toBeNull();
    expect(blockToNotify(b, 595, 5)).toBe(b);
    expect(blockToNotify(b, 600, 5)).toBeNull();
    expect(blockToNotify(null, 600, 0)).toBeNull();
  });

  it("reads saved settings, falling back field by field", () => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    expect(readSettings()).toEqual({ blocks: true, blocksBefore: 0, reminders: true, remindersAt: "09:00", peekAt: "tray", solver: "shed" });
    store.set("shed-desktop-settings", JSON.stringify({ blocks: false, blocksBefore: 7, remindersAt: "8am", solver: "fast" }));
    expect(readSettings()).toEqual({ blocks: false, blocksBefore: 0, reminders: true, remindersAt: "09:00", peekAt: "tray", solver: "shed" });
    store.set("shed-desktop-settings", JSON.stringify({ solver: "wasm" }));
    expect(readSettings().solver).toBe("wasm");
    store.set("shed-desktop-settings", JSON.stringify({ solver: "native" }));
    expect(readSettings().solver).toBe("native");
  });
});

describe("Peek today", () => {
  it("has the block on now with what's left of its task, and the rest of the day in order", async () => {
    const { peekData } = await import("./desktop-status");
    const START = "2026-12-07";
    const p: PlanInput = { ...emptyPlan(START), work: [{ id: "p", name: "Thesis", color: "#888", demand: { kind: "fixed", hours: 0 } } as Work, { id: "a", name: "Write", parent: "p", color: "#888", demand: { kind: "fixed", hours: 3 } } as Work] };
    p.locks = [
      { workId: "a", date: START, hours: 1, start: "09:00" },
      { workId: "a", date: START, hours: 1, start: "14:00" },
    ];
    const sched = await schedule(p, createNodeSolver(), []);
    const d = peekData(p, sched, [], START, 9 * 60 + 15);
    expect(d.current).toMatchObject({ workId: "a", name: "Write", project: "Thesis", start: 540, end: 600, now: true, left: 3 });
    expect(d.later.map((r) => r.start)).toEqual([...d.later.map((r) => r.start)].sort((x, y) => x - y));
    expect(d.later.some((r) => r.workId === "a" && r.start === 14 * 60)).toBe(true);
    expect(d.later.every((r) => r.end > 9 * 60 + 15 && r !== d.current)).toBe(true);
    // Peek's timeline: the rest of the day in order, the one on now first
    expect(d.rest[0]).toMatchObject({ workId: "a", start: 540, now: true });
    expect(d.rest.map((r) => r.start)).toEqual([...d.rest.map((r) => r.start)].sort((x, y) => x - y));
    expect(d.rest.length).toBe(d.later.length + 1 + d.rest.filter((r) => r.commute).length);
    expect(d.past === null || d.past.end <= 9 * 60 + 15).toBe(true);
    expect(Array.isArray(d.reminders)).toBe(true);
  });
});
