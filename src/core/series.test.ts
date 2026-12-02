import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { generatedWork, labeledOccurrences } from "./generate";
import type { PlanInput } from "./schema";

const START = "2026-12-01"; // Tuesday

// SO on Tue and Fri: the first of the week is theory, the second lab; from Dec 10 both are theory
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.work = [{ id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } }];
  p.events = [{ id: "so-c", title: "SO", category: "class", project: "SO", start: "09:00", end: "11:00", weekdays: [1, 4] }];
  p.series = [
    {
      id: "s",
      project: "SO",
      byPosition: ["theory", "lab"],
      changes: [{ from: "2026-12-10", kind: "theory" }],
      rules: [
        { kind: "theory", generates: { name: "prep", hours: 0.5, from: -1, to: -1, when: "evening" } },
        { kind: "theory", generates: { name: "review", hours: 1, from: 0, to: 7, until: { kind: "theory" } } },
        { kind: "lab", generates: { name: "finish lab", hours: 1, from: 0, to: 7, until: { kind: "lab", on: true } } },
      ],
    },
  ];
  patch(p);
  return p;
}

describe("series: labels on occurrences (TODO A)", () => {
  it("gives each class a kind by position in the week, changed from a date", () => {
    const g = labeledOccurrences(plan(), START, "2026-12-19");
    const so = g.get("p:so")!;
    expect(so.map((o) => `${o.date} ${o.kind} ${o.nth}`)).toEqual([
      "2026-12-01 theory 1",
      "2026-12-04 lab 2",
      "2026-12-08 theory 1",
      "2026-12-11 theory 2", // from Dec 10 every slot is theory
      "2026-12-15 theory 1",
      "2026-12-18 theory 2",
    ]);
  });

  it("takes kinds and topics from a sequence, skipping cancelled classes (TODO E)", () => {
    const p = plan((p) => {
      p.series[0].sequence = [
        { kind: "theory", topic: "Intro" },
        { kind: "lab", topic: "L1 Processes" },
        { kind: "theory", topic: "Scheduling" },
      ];
      p.series[0].changes = [];
      p.eventChanges = [{ id: "x", eventId: "so-c", date: "2026-12-04", cancel: true }];
    });
    const so = labeledOccurrences(p, START, "2026-12-09").get("p:so")!;
    expect(so.map((o) => `${o.date} ${o.kind} ${o.topic}`)).toEqual(["2026-12-01 theory Intro", "2026-12-08 lab L1 Processes"]);
  });

  it("keeps Friday a lab when Tuesday is cancelled or replaced by a test", () => {
    for (const change of [
      { id: "x", eventId: "so-c", date: "2026-12-01", cancel: true },
      { id: "x", eventId: "so-c", date: "2026-12-01", category: "exam", title: "SO test", end: "10:00" },
    ]) {
      const p = plan((p) => {
        p.series[0].changes = [];
        p.eventChanges = [change];
      });
      const so = labeledOccurrences(p, START, "2026-12-05").get("p:so")!;
      expect(so.map((o) => `${o.date} ${o.kind} ${o.nth}`)).toEqual(["2026-12-04 lab 2"]);
      // the test generates nothing; Friday's lab still makes its own task
      const w = generatedWork(p).filter((x) => x.id.includes("@"));
      expect(w.some((x) => x.name.startsWith("Prep") && x.name.includes("1 Dec"))).toBe(false);
    }
  });

  it("a holiday frees the class and keeps the week's positions", () => {
    const p = plan((p) => {
      p.series[0].changes = [];
      p.holidays = [{ id: "h", from: "2026-12-08", to: "2026-12-08", categories: ["class"], label: "Inmaculada" }];
    });
    const so = labeledOccurrences(p, START, "2026-12-12").get("p:so")!;
    expect(so.map((o) => `${o.date} ${o.kind}`)).toEqual(["2026-12-01 theory", "2026-12-04 lab", "2026-12-11 lab"]);
  });
});

describe("series: rules and next-occurrence windows (TODO B)", () => {
  it("prep only for theory, review until the next theory, the lab finished by the next lab", () => {
    const w = generatedWork(plan()).filter((x) => x.id.includes("@"));
    const by = (name: string) => w.filter((x) => x.name.startsWith(name)).map((x) => `${x.start}..${x.deadline}`);
    // theory on Dec 1, 8, 11, 15, 18: prep the day before (Dec 1's would be Nov 30, before the plan)
    expect(by("Prep")).toEqual(["2026-12-07..2026-12-07", "2026-12-10..2026-12-10", "2026-12-14..2026-12-14", "2026-12-17..2026-12-17"]);
    // review until the day before the next theory
    expect(by("Review")[0]).toBe("2026-12-01..2026-12-07");
    expect(by("Review")[1]).toBe("2026-12-08..2026-12-10");
    // the only lab (Dec 4): no next lab, so its own window (7 days)
    expect(by("Finish lab")).toEqual(["2026-12-04..2026-12-11"]);
    expect(w.every((x) => x.parent === "so")).toBe(true);
  });

  it("names tasks with the occurrence's topic", () => {
    const p = plan((p) => {
      p.series[0].sequence = [{ topic: "Intro" }, { topic: "L1" }];
    });
    expect(generatedWork(p).find((x) => x.id.startsWith("so-c@2026-12-01#s1"))?.name).toBe("Review: Intro ↻ Tue Dec 1");
  });
});
