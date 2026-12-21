import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { applySeries, parseSeriesText, seriesToText } from "./series-text";

const START = "2026-12-01";

const BLOCK = `SO
  category: class
  Tue 09:00-11:00, at uni
  Fri 09:00-11:00 lab, at uni
  kinds by week: theory, lab
  from 2026-12-10: theory
  theory: prep 30m day before evening; review 1h until next theory
  lab: finish lab 1h after, due next lab
  sequence: theory Intro, lab L1 Processes, theory Scheduling

IRM
  category: class
  Tue 11:00-13:00, at uni
  Thu 09:00-11:00, at uni
  each: prep 15m day before evening; write flashcards 45m within 2 days after`;

describe("class blocks in text (TODO C)", () => {
  it("keeps an event's marker through the text", () => {
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-20";
    let n = 0;
    const r = parseSeriesText("SO\n  category: class\n  Tue 09:00-09:10, marker", p, () => `id${++n}`);
    expect(r.ok, !r.ok ? r.errors.join("; ") : "").toBe(true);
    if (!r.ok) return;
    expect(r.value.events[0].marker).toBe(true);
    expect(seriesToText({ ...p, events: r.value.events, series: r.value.series })).toContain("Tue 09:00-09:10, marker");
  });

  it("read a course's classes, kinds, rules and sequence, and print them back", () => {
    let n = 0;
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-20";
    const r = parseSeriesText(BLOCK, p, () => `id${++n}`);
    expect(r.ok, !r.ok ? r.errors.join("; ") : "").toBe(true);
    if (!r.ok) return;
    expect(r.value.projects).toEqual(["SO", "IRM"]);
    expect(r.value.events.map((e) => `${e.project} ${e.weekdays} ${e.start} ${e.kind ?? "-"} ${e.place}`)).toEqual(["SO 1 09:00 - uni", "SO 4 09:00 lab uni", "IRM 1 11:00 - uni", "IRM 3 09:00 - uni"]);
    const so = r.value.series.find((s) => s.project === "SO")!;
    expect(so.byPosition).toEqual(["theory", "lab"]);
    expect(so.changes).toEqual([{ from: "2026-12-10", kind: "theory" }]);
    expect(so.rules.map((x) => [x.kind, x.generates.name, x.generates.until ?? null])).toEqual([
      ["theory", "prep", null],
      ["theory", "review", { kind: "theory" }],
      ["lab", "finish lab", { kind: "lab", on: true }],
    ]);
    expect(so.sequence).toEqual([
      { kind: "theory", topic: "Intro" },
      { kind: "lab", topic: "L1 Processes" },
      { kind: "theory", topic: "Scheduling" },
    ]);
    applySeries(p, r.value);
    expect(seriesToText(p)).toBe(BLOCK);
  });

  it("generate per-class tasks in each project", () => {
    let n = 0;
    const p = emptyPlan(START);
    p.horizon.end = "2026-12-20";
    p.work = [
      { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
      { id: "irm", name: "IRM", color: "#222222", demand: { kind: "fixed", hours: 0 } },
    ];
    const r = parseSeriesText(BLOCK, p, () => `id${++n}`);
    if (!r.ok) throw new Error(r.errors.join("; "));
    applySeries(p, r.value);
    const w = generatedWork(p).filter((x) => x.id.includes("@"));
    expect(w.filter((x) => x.parent === "so" && x.name.startsWith("Review: Intro")).length).toBe(1);
    expect(w.filter((x) => x.parent === "irm" && x.name.startsWith("Write flashcards")).length).toBeGreaterThan(3);
  });

  it("explain mistakes by line", () => {
    const r = parseSeriesText("SO\n  Tue 09:00-11:00\n  theory: review lots until next theory\n  whatever", emptyPlan(START), () => "x");
    expect(!r.ok && r.errors).toEqual([expect.stringMatching(/^Line 3:/), expect.stringMatching(/^Line 4:/)]);
  });
});
