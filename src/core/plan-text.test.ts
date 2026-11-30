import { describe, expect, it } from "vitest";
import { EXAMPLES } from "./examples";
import { parsePlanText, planToText } from "./plan-text";
import { PlanInputSchema, type PlanInput } from "./schema";

const START = "2026-12-07";
const PALETTE = ["#60a5fa", "#f472b6"];
let n = 0;
/** derived demand lines get ids by position in text; compare without them */
const norm = (p: PlanInput) => ({ ...p, work: p.work.map((w) => (w.demand.kind === "derived" ? { ...w, demand: { ...w.demand, items: w.demand.items.map((it) => ({ ...it, id: "" })) } } : w)) });
const newId = () => `n${++n}`;

describe("whole-plan text", () => {
  it("round-trips every example (printing the parsed plan gives the same text)", () => {
    for (const ex of EXAMPLES) {
      const p = ex.make(START);
      const text = planToText(p);
      const back = parsePlanText(text, { palette: PALETTE, newId });
      expect(back.ok, `${ex.id}: ${!back.ok && back.errors.join("; ")}`).toBe(true);
      if (!back.ok) continue;
      expect(planToText(back.value)).toBe(text);
      expect(PlanInputSchema.safeParse(back.value).success).toBe(true);
      // with the original as base, ids are kept too
      const same = parsePlanText(text, { base: p, palette: PALETTE, newId });
      expect(same.ok && same.value.work.map((w) => w.id)).toEqual(p.work.map((w) => w.id));
      // nothing is lost on the way: the parsed plan equals the original
      expect(same.ok && norm(PlanInputSchema.parse(same.value))).toEqual(norm(PlanInputSchema.parse(p)));
    }
  });

  it("reads settings, pins and sections in any order", () => {
    const text = `# work
Essay
  time: 6h
  deadline: 2026-12-12
# plan
name: Test
dates: 2026-12-07 to 2026-12-13
buffer: 10%
min session: 30m
review: +20%, last 2 days
ramp-up: 1.5
re-plan from: 2026-12-09
# week
Mon 3h
Sat 5h
# pins
2026-12-08 1h30 Essay
`;
    const r = parsePlanText(text, { palette: PALETTE, newId });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.value;
    expect(p.name).toBe("Test");
    expect(p.horizon).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(p.modifiers).toMatchObject({ buffer: 0.1, minSession: 0.5, review: { enabled: true, extra: 0.2, days: 2 }, rampUp: { enabled: true, strength: 1.5 } });
    expect(p.replanFrom).toBe("2026-12-09");
    expect(p.capacity.weekday).toEqual([3, 0, 0, 0, 0, 5, 0]);
    expect(p.locks).toEqual([{ workId: p.work[0].id, date: "2026-12-08", hours: 1.5 }]);
  });

  it("reports errors with line numbers in the whole text", () => {
    const text = `# plan
dates: 2026-12-07 to 2026-12-13
colour: blue
# week
Mon lots
# pins
2026-12-08 1h Nothing
`;
    const r = parsePlanText(text, { palette: PALETTE, newId });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.find((e) => e.startsWith("Line 3:"))).toMatch(/unknown setting/);
    expect(r.errors.find((e) => e.startsWith("Line 5:"))).toBeTruthy();
    expect(r.errors.find((e) => e.startsWith("Line 7:"))).toMatch(/no work called/);
  });

  it("needs a plan section with dates", () => {
    const r = parsePlanText("# week\nMon 3h\n", { palette: PALETTE, newId });
    expect(r.ok).toBe(false);
  });
});
