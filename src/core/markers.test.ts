import { describe, expect, it } from "vitest";
import { compileCapacity } from "./compile";
import { emptyPlan } from "./examples";
import {
  checklistOn,
  checklistToText,
  markersToText,
  nudgesFor,
  parseChecklistText,
  parseMarkersText,
  parseRemindersText,
  remindersToText,
} from "./markers";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { parseWorkText, workToText } from "./text-format";

const START = "2026-12-07"; // Monday
let n = 0;
const newId = () => `m${++n}`;

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  patch(p);
  return p;
}

describe("markers", () => {
  it("round-trip as text and keep ids by title", () => {
    const text = "2026-12-12 deadline: Prac Ágiles due\n2026-12-15 14:00 exam: Calculus II\n2026-12-24 Christmas Eve";
    const r = parseMarkersText(text, [], newId);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[1]).toMatchObject({ kind: "exam", time: "14:00", title: "Calculus II" });
    expect(r.value[2]).toMatchObject({ kind: "other" });
    expect(markersToText(r.value)).toBe(text);
    const again = parseMarkersText("2026-12-13 deadline: Prac Ágiles due", r.value, newId);
    expect(again.ok && again.value[0].id).toBe(r.value[0].id);
  });

  it("a task's deadline can follow a marker, and moves with it", async () => {
    const p = plan((p) => {
      p.markers = [{ id: "due", date: "2026-12-09", title: "Prac due", kind: "deadline" }];
      p.work = [{ id: "a", name: "Prac", color: "#ffffff", deadlineMarker: "due", demand: { kind: "fixed", hours: 6 } }];
    });
    const s = await schedule(p, createNodeSolver());
    expect(s.buckets[0].deadline).toBe("2026-12-09");
    expect(s.alloc[0].slice(3).every((h) => h === 0)).toBe(true);
    // in text, the deadline names the marker
    const t = workToText(p.work, p.markers);
    expect(t).toContain("deadline: @Prac due");
    const back = parseWorkText(t, p.work, ["#ffffff"], newId, p.markers);
    expect(back.ok && back.value[0].deadlineMarker).toBe("due");
  });
});

describe("reminders", () => {
  const input = {
    markers: [{ id: "due", date: "2026-12-20", title: "Prac due", kind: "deadline" as const }],
    work: [],
    reminders: [{ id: "r", on: "due", offsets: [14, 2, 0] }],
  };

  it("parse offsets in days and weeks", () => {
    const r = parseRemindersText("Prac due: 2w, 2d, same day", [], input, newId);
    expect(r.ok && r.value[0]).toMatchObject({ on: "due", offsets: [14, 2, 0] });
    expect(r.ok && remindersToText(r.value, input)).toBe("Prac due: 2w, 2d, 0d");
  });

  it("show from their day until ticked or replaced by the next one", () => {
    const none = () => false;
    expect(nudgesFor(input, "2026-12-05", none)).toEqual([]);
    expect(nudgesFor(input, "2026-12-06", none).map((x) => x.ref)).toEqual(["r@14"]);
    // not ticked: still there a few days later
    expect(nudgesFor(input, "2026-12-10", none).map((x) => x.ref)).toEqual(["r@14"]);
    // ticked: gone
    expect(nudgesFor(input, "2026-12-10", (ref) => ref === "r@14")).toEqual([]);
    // the 2-day nudge replaces the 14-day one
    expect(nudgesFor(input, "2026-12-18", none).map((x) => x.ref)).toEqual(["r@2"]);
    expect(nudgesFor(input, "2026-12-20", none)[0].text).toBe("Prac due is today");
    expect(nudgesFor(input, "2026-12-21", none)).toEqual([]);
  });
});

describe("checklist", () => {
  it("round-trips as text", () => {
    const text = "Contar calorías 5m daily\nAligner 2m Mon-Fri, 2026-12-01..2026-12-20";
    const r = parseChecklistText(text, [], newId);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[1]).toMatchObject({ minutes: 2, weekdays: [0, 1, 2, 3, 4], from: "2026-12-01", to: "2026-12-20" });
    expect(checklistToText(r.value)).toBe(text);
    expect(checklistOn(r.value, "2026-12-12").map((c) => c.title)).toEqual(["Contar calorías"]);
  });

  it("takes its minutes off each day, never planned as work", () => {
    const days = compileCapacity(plan((p) => (p.checklist = [{ id: "c", title: "Stretch", minutes: 30, weekdays: [0] }])));
    expect(days[0].concrete).toBe(3.5);
    expect(days[1].concrete).toBe(4);
  });
});

describe("weekly review", () => {
  it("compares planned and done per area and lists overdue, inbox and streaks", async () => {
    const { weeklyReview } = await import("./review");
    const { remindersExample } = await import("./examples");
    const p = remindersExample(START);
    const s = await schedule(p, createNodeSolver());
    const at = (i: number) => ({ id: `x${i}`, at: i });
    const log = [
      { ...at(1), kind: "checkin" as const, workId: "prac", date: START, hours: 1.5, block: "day" },
      { ...at(2), kind: "tick" as const, ref: "check:cal", date: "2026-12-08" },
      { ...at(3), kind: "tick" as const, ref: "check:cal", date: "2026-12-09" },
    ];
    // looking back from a day after Prac's deadline, with Prac not done
    const r = weeklyReview(p, s, log, START, "2026-12-17");
    expect(r.areas.find((a) => a.id === "prac")).toMatchObject({ actual: 1.5 });
    expect(r.areas.find((a) => a.id === "prac")!.planned).toBeGreaterThan(0);
    expect(r.overdue.map((w) => w.id)).toEqual(["prac"]);
    expect(r.inbox.map((w) => w.id)).toEqual(["dentist"]);
    expect(r.backlog.map((w) => w.id)).toEqual(["blog"]);
    expect(r.streaks.find((x) => x.id === "cal")).toMatchObject({ ticked: 2, due: 7 });
    expect(r.nextMarkers.map((m) => m.id)).toEqual(["pregame", "plan-globales"]);
  });
});
