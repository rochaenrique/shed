import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { genName } from "./gen-name";
import type { PlanInput } from "./schema";

describe("generated task names", () => {
  it("always carry the ↻ mark, then the date, the week or nothing", () => {
    expect(genName("Prep", "2026-12-08")).toBe("Prep ↻ Tue Dec 8");
    expect(genName("Prep", "2026-12-08", "week")).toBe("Prep ↻ wk Dec 7");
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
    expect(names("week")).toEqual(["Prep ↻ wk Dec 7", "Water ↻ wk Dec 7", "Water ↻ wk Nov 30"]);
    expect(names("none")).toEqual(["Prep ↻", "Water ↻", "Water ↻"]);
  });
});
