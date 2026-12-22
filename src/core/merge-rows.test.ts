import { describe, expect, it } from "vitest";
import { planNow } from "./replan";
import { slotDiff } from "./slots";
import { mergeSessions, partsOf, shareMinutes, type AgendaRow } from "./today";

const s = (workId: string, start: number, end: number, extra: Partial<Extract<AgendaRow, { kind: "session" }>> = {}): AgendaRow => ({ kind: "session", workId, start, end, bucketIndex: 0, status: undefined, pinned: false, outside: false, past: false, now: false, ...extra });

describe("back-to-back blocks of one task", () => {
  it("become one row that remembers its blocks", () => {
    const [a, ...rest] = mergeSessions([s("a", 600, 630), s("a", 630, 675, { pinned: true })]);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ start: 600, end: 675, pinned: true });
    expect(partsOf(a)).toEqual([{ start: 600, end: 630 }, { start: 630, end: 675 }]);
  });
  it("stay apart with a gap, another task between, or different check-ins", () => {
    expect(mergeSessions([s("a", 600, 630), s("a", 645, 660)])).toHaveLength(2);
    expect(mergeSessions([s("a", 600, 630), s("b", 630, 660), s("a", 660, 690)])).toHaveLength(3);
    expect(mergeSessions([s("a", 600, 630, { status: "done", logged: 0.5 }), s("a", 630, 660)])).toHaveLength(2);
  });
  it("merge across an event listed between them when their times touch, and add up what was logged", () => {
    const e: AgendaRow = { kind: "event", start: 600, end: 700, event: { eventId: "e", date: "2026-01-01", title: "E", category: "", start: 600, end: 700, before: 0, after: 0 }, past: false, now: false };
    const rows = mergeSessions([s("a", 600, 630, { status: "done", logged: 0.5 }), e, s("a", 630, 660, { status: "done", logged: 0.25 })]);
    expect(rows.map((r) => r.kind)).toEqual(["session", "event"]);
    expect(rows[0]).toMatchObject({ logged: 0.75 });
  });
  it("shares partly-done minutes over the blocks in order", () => {
    const parts = [{ start: 600, end: 630 }, { start: 630, end: 660 }];
    expect(shareMinutes(parts, 45).map((p) => p.hours)).toEqual([0.5, 0.25]);
    expect(shareMinutes(parts, 15).map((p) => p.hours)).toEqual([0.25, 0]);
    expect(shareMinutes(parts, 90).map((p) => p.hours)).toEqual([0.5, 1]);
  });
});

describe("what a range change does", () => {
  it("lists what stays, leaves and enters", () => {
    expect(slotDiff([{ workId: "out", minutes: 30 }, { workId: "stay", minutes: 30 }], [{ workId: "in", minutes: 15 }, { workId: "stay", minutes: 45 }])).toEqual([
      { workId: "stay", before: 30, after: 45 },
      { workId: "out", before: 30, after: 0 },
      { workId: "in", before: 0, after: 15 },
    ]);
  });
});

describe("a few minutes' grace around now", () => {
  it("plans from the quarter hour just started", () => {
    expect([600, 603, 605, 606, 614, 615].map((m) => planNow("2026-01-01", m).minute)).toEqual([600, 600, 600, 615, 615, 615]);
    expect(planNow("2026-01-01", 2).minute).toBe(0);
  });
});
