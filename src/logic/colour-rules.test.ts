import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { RULE_COLORS } from "./colors";
import { addColourRule, changeColourRule, removeColourRule, swapColourRules } from "./colour-rules";

it("rules take the colours in turn, change places, and leave nothing behind", () => {
  const d = emptyPlan("2026-12-07");
  addColourRule(d, "a");
  addColourRule(d, "b");
  changeColourRule(d, "b", { by: "title", match: "SO" });
  swapColourRules(d, 0, 1);
  expect(d.colorRules).toEqual([
    { id: "b", by: "title", match: "SO", color: RULE_COLORS[1][1] },
    { id: "a", by: "kind", match: "exam", color: RULE_COLORS[0][1] },
  ]);
  removeColourRule(d, "a");
  removeColourRule(d, "b");
  expect("colorRules" in d).toBe(false);
});
