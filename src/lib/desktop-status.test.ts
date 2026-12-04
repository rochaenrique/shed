import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry } from "@/core/log";
import { schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { nextBlock, remindersDue, trayText } from "./desktop-status";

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
    // checked in: no longer next
    const log = [entry({ kind: "checkin", workId: "essay", date: DAY, hours: 1, block: "10:00", outcome: "done" })];
    expect(nextBlock(p, s, log, DAY, 9 * 60)).toBeNull();
  });

  it("lists today's reminders not ticked", () => {
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("floss", { reminder: { minutes: 2 }, repeat: { every: 1 }, demand: { kind: "fixed", hours: 0 } }), task("other")] };
    expect(remindersDue(p, [], DAY)).toEqual(["floss (2m)"]);
    expect(remindersDue(p, [entry({ kind: "tick", ref: "check:floss", date: DAY })], DAY)).toEqual([]);
  });
});
