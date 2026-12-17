import { emptyPlan } from "../../src/core/examples";
import { parsePlanText, planToText } from "../../src/core/plan-text";
const p = emptyPlan("2026-12-07");
p.work = [{ id: "bike", name: "Clean the bike", color: "#888", demand: { kind: "fixed", hours: 6 }, where: ["home"] }];
const t = planToText(p);
console.log(t.split("\n").filter((l) => /bike|where/.test(l)));
const b = parsePlanText(t, { palette: ["#888"], newId: () => "n" });
console.log(b.ok ? b.value.work : b.errors);
