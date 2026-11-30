import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { parseEventsText, eventsToText } from "./events-text";
import { generatedWork, parseWindow, windowToText } from "./generate";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const START = "2026-12-07"; // Monday

function plan(patch: (p: PlanInput) => void): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  patch(p);
  return p;
}

const withClass = (p: PlanInput) =>
  (p.events = [
    {
      id: "calc",
      title: "Calculus",
      category: "class",
      start: "09:00",
      end: "10:30",
      weekdays: [0, 2],
      generates: [
        { name: "prep", hours: 0.25, from: -1, to: -1, when: "evening" },
        { name: "review", hours: 1, min: 0.5, max: 2, from: 0, to: 2 },
      ],
    },
  ]);

describe("work generated from events", () => {
  it("makes one task per occurrence with a window relative to it", () => {
    const w = generatedWork(plan(withClass));
    const prep = w.filter((x) => x.id.endsWith("#0"));
    // classes on Mon 7, Wed 9, Mon 14, Wed 16, Mon 21… repeat inside the plan only; Monday 7th's prep would be before it
    expect(prep.map((x) => x.deadline)).toEqual(["2026-12-08", "2026-12-13", "2026-12-15"]);
    expect(prep[0]).toMatchObject({ start: "2026-12-08", when: "evening", parent: "gen:calc" });
    const review = w.find((x) => x.id === "calc@2026-12-09#1")!;
    expect(review).toMatchObject({ start: "2026-12-09", deadline: "2026-12-11", demand: { kind: "fixed", hours: 1, min: 0.5, max: 2 } });
    expect(w[0]).toMatchObject({ id: "gen:calc", demand: { kind: "fixed", hours: 0 } });
  });

  it("cancelled and replaced occurrences generate nothing", () => {
    const w = generatedWork(
      plan((p) => {
        withClass(p);
        p.eventChanges = [
          { id: "x", eventId: "calc", date: "2026-12-09", cancel: true },
          { id: "y", eventId: "calc", date: "2026-12-14", title: "Midterm", category: "exam" },
        ];
        p.holidays = [{ id: "h", from: "2026-12-16", to: "2026-12-20", categories: ["class"], label: "" }];
      }),
    );
    expect([...new Set(w.filter((x) => x.parent).map((x) => x.id.split("@")[1].split("#")[0]))]).toEqual(["2026-12-07"]);
  });

  it("are planned like any work, inside their windows", async () => {
    const s = await schedule(plan(withClass), createNodeSolver());
    const b = s.buckets.find((x) => x.id === "calc@2026-12-09#0")!;
    expect(b.allocated).toBe(0.25);
    expect(b.shortfall).toBe(0);
    const di = s.days.findIndex((d) => d.date === "2026-12-08");
    expect(s.alloc[s.buckets.indexOf(b)][di]).toBe(0.25);
  });

  it("round-trips in event text", () => {
    const t = "Mon, Wed 09:00-10:30 class: Calculus, makes prep 15m day before evening, makes review 30m-2h within 2 days after, makes cook 1h30 1-3 days before";
    const r = parseEventsText(t, [], () => "e");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0].generates).toEqual([
      { name: "prep", hours: 0.25, from: -1, to: -1, when: "evening" },
      { name: "review", hours: 1.25, min: 0.5, max: 2, from: 0, to: 2 },
      { name: "cook", hours: 1.5, from: -3, to: -1 },
    ]);
    expect(eventsToText(r.value, { start: START, end: "2026-12-20" })).toBe(t.replace("within 2 days after", "within 2 days after").replace("1-3 days before", "within 3 days before"));
  });

  it("reads and prints windows", () => {
    for (const w of ["same day", "day before", "day after", "within 2 days after", "within 3 days before", "2-4 days after", "3 days before"]) expect(windowToText(parseWindow(w)!.from, parseWindow(w)!.to)).toBe(w);
  });
});

describe("weekly totals (habits)", () => {
  const two = (patch: (p: PlanInput) => void) =>
    plan((p) => {
      p.capacity.weekday = [3, 3, 3, 3, 3, 3, 3];
      patch(p);
    });

  it("hold each calendar week to its own range", async () => {
    // week 1 is tight (a big deadline), week 2 is free: the bike still gets its min in week 1 and its plan in week 2
    const s = await schedule(
      two((p) =>
        (p.work = [
          { id: "exam", name: "Exam", color: "#ffffff", deadline: "2026-12-13", priority: 2, demand: { kind: "fixed", hours: 16 } },
          { id: "bike", name: "Bike", color: "#ffffff", demand: { kind: "rate", hours: 7, per: "week", each: true, min: 5, max: 8 } },
        ]),
      ),
      createNodeSolver(),
    );
    const bi = s.buckets.findIndex((b) => b.id === "bike");
    expect(s.weeks[0].hours[bi]).toBeGreaterThanOrEqual(5);
    expect(s.weeks[0].hours[bi]).toBeLessThan(7);
    expect(s.weeks[1].hours[bi]).toBeGreaterThanOrEqual(7);
    expect(s.buckets[bi].shortfall).toBe(0);
  });

  it("follow preferred days", async () => {
    const s = await schedule(
      two((p) => (p.work = [{ id: "bike", name: "Bike", color: "#ffffff", prefer: [{ weekday: 0, hours: 3 }, { weekday: 5, hours: 3 }], demand: { kind: "rate", hours: 6, per: "week", each: true } }])),
      createNodeSolver(),
    );
    for (const [di, d] of s.days.entries()) expect(s.alloc[0][di] > 0).toBe(d.weekday === 0 || d.weekday === 5);
  });
});
