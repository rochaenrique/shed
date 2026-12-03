import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { entry } from "./log";
import type { Schedule } from "./schedule";
import { getAhead, type AgendaRow } from "./today";

const TODAY = "2026-12-02";
const bucket = (id: string, label: string, demand: number, deadline: string) =>
  ({ id, name: label, label, color: "#111111", mode: "fixed", from: "2026-11-30", to: deadline, deadline, demand, minDemand: demand, allocated: demand }) as Schedule["buckets"][number];
const sched = { buckets: [bucket("gizmo", "MAR2-11 Gizmo", 3, "2026-12-09"), bucket("mail", "Answer email", 0.25, "2026-12-10"), bucket("essay", "Essay", 5, "2026-12-04")] } as unknown as Schedule;
const ev = (title: string, start: number, end: number): AgendaRow => ({ kind: "event", start, end, past: false, now: false, event: { eventId: "e", date: TODAY, title, category: "", start, end, before: 0, after: 0 } });

describe("get ahead: a free stretch right now", () => {
  it("finds it and suggests work: finishable first, then by deadline", () => {
    const rows = [ev("Lunch", 15 * 60, 15 * 60 + 45), ev("SD", 17 * 60, 19 * 60)];
    const g = getAhead(emptyPlan(TODAY), sched, [], rows, TODAY, 16 * 60 + 34)!;
    expect(g).toMatchObject({ start: 16 * 60 + 35, end: 17 * 60, next: "SD" });
    expect(g.items.map((x) => `${x.label} ${x.finishes}`)).toEqual(["Answer email true", "Essay false", "MAR2-11 Gizmo false"]);
  });

  it("nothing during an event, in a gap under 10 minutes, or for work that's done", () => {
    const rows = [ev("SD", 17 * 60, 19 * 60)];
    expect(getAhead(emptyPlan(TODAY), sched, [], rows, TODAY, 17 * 60 + 30)).toBeNull();
    expect(getAhead(emptyPlan(TODAY), sched, [], rows, TODAY, 16 * 60 + 55)).toBeNull();
    const done = [entry({ kind: "done", workId: "mail", date: TODAY })];
    expect(getAhead(emptyPlan(TODAY), sched, done, rows, TODAY, 16 * 60)!.items.map((x) => x.workId)).not.toContain("mail");
  });

  it("not overdue work (Catch up has it); a gap with nothing to suggest is still a gap", () => {
    const rows = [ev("SD", 17 * 60, 19 * 60)];
    const late = { buckets: [bucket("late", "Late", 1, "2026-12-01")] } as unknown as Schedule;
    expect(getAhead(emptyPlan(TODAY), late, [], rows, TODAY, 16 * 60)).toMatchObject({ start: 16 * 60, end: 17 * 60, items: [] });
  });

  it("not a task that waits for something unfinished, even through its group", () => {
    const p = emptyPlan(TODAY);
    p.work = [
      { id: "m1", name: "MAR2-1", color: "#111111", demand: { kind: "fixed", hours: 2 } },
      { id: "m2", name: "MAR2-2", color: "#111111", demand: { kind: "fixed", hours: 0 }, after: ["m1"] },
      { id: "gizmo", parent: "m2", name: "MAR2-11 Gizmo", color: "#111111", demand: { kind: "fixed", hours: 3 } },
    ];
    const rows = [ev("SD", 17 * 60, 19 * 60)];
    expect(getAhead(p, sched, [], rows, TODAY, 16 * 60)!.items.map((x) => x.workId)).not.toContain("gizmo");
    const done = [entry({ kind: "done", workId: "m1", date: TODAY })];
    expect(getAhead(p, sched, done, rows, TODAY, 16 * 60)!.items.map((x) => x.workId)).toContain("gizmo");
  });
});
