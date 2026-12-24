import { describe, expect, it } from "vitest";
import { dayPlan } from "@/test/day-plan";
import { addRule, projectSetup, ruleWindow, seriesFor, setKindsByWeek, setRuleKind, setRuleWindow } from "./project-rules";

describe("a project's rules", () => {
  it("makes the project's setup once, on the first change", () => {
    const d = dayPlan();
    expect(projectSetup(d, "Calculus")).toMatchObject({ series: undefined, hasEvents: false, kinds: [], category: "" });
    const s = seriesFor(d, "Calculus");
    expect(seriesFor(d, "Calculus")).toBe(s);
    setKindsByWeek(s, " theory, ,lab ");
    expect(projectSetup(d, "Calculus").kinds).toEqual(["theory", "lab"]);
    setKindsByWeek(s, "");
    expect("byPosition" in s).toBe(false);
  });

  it("a window up to the next of this kind follows the rule's kind", () => {
    const s = seriesFor(dayPlan(), "Calculus");
    addRule(s, ["lab"]);
    const [r] = s.rules;
    expect(r.kind).toBe("lab");
    expect(ruleWindow(r).value).toBe("after2");
    setRuleWindow(r, "dueSame");
    expect(r.generates).toMatchObject({ from: 0, to: 7, until: { kind: "lab", on: true } });
    setRuleKind(r, "theory");
    expect(r.generates.until).toEqual({ kind: "theory", on: true });
    // for each one there is no "this kind"
    setRuleKind(r, "");
    expect(ruleWindow(r).value).toBe("dueAny");
    expect(ruleWindow(r).choices.map((c) => c.key)).not.toContain("dueSame");
  });

  it("keeps any other window, in words", () => {
    const s = seriesFor(dayPlan(), "Calculus");
    addRule(s, []);
    s.rules[0].generates = { name: "prep", hours: 1, from: -5, to: -2 };
    expect(ruleWindow(s.rules[0])).toMatchObject({ value: "custom", choices: [{ key: "custom", label: "2-5 days before" }, { key: "before1" }, {}, {}, {}, {}, {}, {}, {}] });
  });
});
