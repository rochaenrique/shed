import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { generatedSource, genName, isoWeek, shownTag, splitGenName } from "./gen-name";
import { parseSeriesText, seriesToText } from "./series-text";
import { workToText } from "./text-format";
import type { PlanInput } from "./schema";

describe("generated task names", () => {
  it("always carry the ↻ mark, then the date, the week or nothing", () => {
    expect(genName("Prep", "2026-12-08")).toBe("Prep ↻ Tue Dec 8");
    expect(genName("Prep", "2026-12-08", "week")).toBe("Prep ↻ W50");
    expect(genName("Prep", "2026-12-08", "weekdates")).toBe("Prep ↻ 7–13/12");
    expect(genName("Prep", "2026-12-02", "weekdates")).toBe("Prep ↻ 30/11–6/12");
    // ISO weeks: week 1 holds the first Thursday; 2026 has 53
    expect([isoWeek("2025-12-29"), isoWeek("2026-01-01"), isoWeek("2026-12-31"), isoWeek("2027-01-04")]).toEqual([1, 1, 53, 1]);
    expect(genName("Prep", "2026-12-08", "none")).toBe("Prep ↻");
  });

  it("follow the plan's setting, for event rules and repeating tasks alike", () => {
    const p: PlanInput = emptyPlan("2026-12-01");
    p.horizon.end = "2026-12-13";
    p.work = [
      { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
      { id: "plants", name: "Water", color: "#111111", demand: { kind: "fixed", hours: 0.25 }, repeat: { every: 7 }, start: "2026-12-02" },
    ];
    p.events = [{ id: "c", title: "SO", category: "class", project: "SO", weekdays: [1], start: "09:00", end: "11:00" }];
    p.series = [{ id: "s", project: "SO", rules: [{ generates: { name: "prep", hours: 0.5, from: -1, to: -1 } }] }];
    const names = (mode?: PlanInput["generatedNames"]) =>
      generatedWork({ ...p, generatedNames: mode })
        .filter((w) => w.id.includes("@"))
        .map((w) => w.name)
        .sort();
    // the Dec 1 class's prep would be on Nov 30, before the plan
    expect(names()).toEqual(["Prep ↻ Tue Dec 8", "Water ↻ Wed Dec 2", "Water ↻ Wed Dec 9"]);
    expect(names("week")).toEqual(["Prep ↻ W50", "Water ↻ W49", "Water ↻ W50"]);
    expect(names("none")).toEqual(["Prep ↻", "Water ↻", "Water ↻"]);
  });
});

describe("per-task and per-project names, and where a task comes from", () => {
  const plan = (): PlanInput => {
    const p = emptyPlan("2026-12-01");
    p.horizon.end = "2026-12-13";
    p.work = [
      { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
      { id: "mnt", name: "MNT TSO", color: "#34d399", demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, start: "2026-12-07", generatedNames: "none" },
      { id: "prep", parent: "mnt", name: "Prep", color: "#34d399", demand: { kind: "fixed", hours: 0.5 } },
    ];
    p.events = [{ id: "c", title: "SO", category: "class", project: "SO", weekdays: [1], start: "09:00", end: "11:00" }];
    p.series = [{ id: "s", project: "SO", generatedNames: "week", rules: [{ generates: { name: "review", hours: 0.5, from: 0, to: 1 } }] }];
    return p;
  };

  it("a repeating task or a project's rules can override the plan's setting", () => {
    const names = generatedWork(plan())
      .filter((w) => w.id.includes("@"))
      .map((w) => `${w.id} ${w.name}`);
    expect(names).toContain("prep@2026-12-07 Prep ↻");
    expect(names).toContain("c@2026-12-08#s0:SO Review ↻ W50");
  });

  it("is saved in the work text and the recurring block", () => {
    expect(workToText(plan().work)).toContain("names: none");
    expect(seriesToText(plan())).toContain("names: week");
    const r = parseSeriesText("SO\n  Tue 09:00-11:00\n  names: none", plan(), () => "x");
    expect(r.ok && r.value.series[0].generatedNames).toBe("none");
  });

  it("finds what made a generated task, and splits its name", () => {
    expect(generatedSource(plan(), "c@2026-12-08#s0:SO")).toEqual({ kind: "event", eventId: "c", date: "2026-12-08" });
    expect(generatedSource(plan(), "prep@2026-12-07")).toEqual({ kind: "work", workId: "prep", date: "2026-12-07" });
    expect(generatedSource(plan(), "so")).toBeNull();
    expect(splitGenName("Review ↻ wk Dec 7")).toEqual({ base: "Review", tag: "wk Dec 7" });
    expect(splitGenName("Prep ↻")).toEqual({ base: "Prep", tag: "" });
    expect(splitGenName("Plain task")).toBeNull();
  });
});

describe("a week tag shows as how far it is from this week", () => {
  const today = "2026-12-14"; // a Monday, ISO week 51
  it("by number or by dates", () => {
    expect(shownTag("W51", today)).toBe("this week");
    expect(shownTag("14–20/12", today)).toBe("this week");
    expect(shownTag("21–27/12", today)).toBe("next week");
    expect(shownTag("W1", today)).toBe("in 3 weeks");
    expect(shownTag("30/11–6/12", today)).toBe("2 weeks ago");
    expect(shownTag("W50", "2026-12-20")).toBe("last week");
  });
  it("other tags stay", () => {
    expect(shownTag("Tue Dec 8", today)).toBe("Tue Dec 8");
    expect(shownTag("", today)).toBe("");
  });
});
