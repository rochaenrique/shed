import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { parsePlanText, planToText } from "../../src/core/plan-text";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/real-copy.shed.json`, "utf8"), { trusted: true });
const base = headNode(f.tree).inputs;
let n = 0;
const r = parsePlanText(planToText(base), { base, palette: ["#60a5fa"], newId: () => `new${n++}` });
console.log(r.ok ? "round trip ok" : r.errors.join("\n"));
// adding one holiday with the same category as an existing one: does it keep its own id?
const t2 = planToText(base).replace("2026-12-08 no class: Imaculada\n", "2026-12-08 no class: Imaculada\n2026-12-21..2027-01-06 no class: Christmas\n").replace(/^# event changes[\s\S]*?(?=^# )/m, "").replace(/^# pins[\s\S]*$/m, "");
const r2 = parsePlanText(t2, { base, palette: ["#60a5fa"], newId: () => `new${n++}` });
if (r2.ok) console.log("holidays", r2.value.holidays.map((h) => `${h.id} ${h.label}`).join(" | "));
else console.log(r2.errors.slice(0, 3).join("\n"));
if (r.ok) {
  const v = r.value;
  for (const k of ["events", "eventChanges", "locks", "holidays", "markers", "series"] as const) {
    const a = JSON.stringify(base[k]), b = JSON.stringify(v[k]);
    console.log(k, a === b ? "same" : `DIFF ${a.length} vs ${b.length}`);
  }
  console.log("work", JSON.stringify(base.work.map((w) => w.id)) === JSON.stringify(v.work.map((w) => w.id)) ? "same ids" : "ids differ");
}
if (r.ok) {
  const v = r.value;
  const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, JSON.stringify(x)]));
  const diff = <T extends { id: string }>(name: string, a: T[], b: T[]) => {
    const A = byId(a), B = byId(b);
    const out = [...A].filter(([id, j]) => B.get(id) !== j).map(([id, j]) => `${name} ${id}: ${j}\n   -> ${B.get(id)}`);
    console.log(out.length ? out.slice(0, 4).join("\n") : `${name}: same by id`, out.length);
  };
  diff("ev", base.events, v.events);
  diff("ch", base.eventChanges, v.eventChanges);
  diff("se", base.series, v.series);
  diff("wk", base.work, v.work);
  const lk = (l: { workId: string; date: string; hours: number; start?: string }) => `${l.date} ${l.start ?? ""} ${l.hours} ${l.workId}`;
  const A = new Set(base.locks.map(lk)), B = new Set(v.locks.map(lk));
  console.log("locks lost", [...A].filter((x) => !B.has(x)), "added", [...B].filter((x) => !A.has(x)));
}
if (r.ok) {
  const canon = (x: unknown): unknown => Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])])) : x;
  for (const k of ["events", "eventChanges", "series", "work", "capacity", "places", "reminders", "checklist", "modifiers"] as const) {
    const A = new Map(((Array.isArray(base[k]) ? base[k] : [base[k]]) as { id?: string }[]).map((x, i) => [x?.id ?? i, JSON.stringify(canon(x))]));
    const B = new Map(((Array.isArray(r.value[k]) ? r.value[k] : [r.value[k]]) as { id?: string }[]).map((x, i) => [x?.id ?? i, JSON.stringify(canon(x))]));
    const d = [...A].filter(([id, j]) => B.get(id) !== j);
    console.log("canon", k, d.length ? d.map(([id, j]) => `${id}\n  ${j}\n  ${B.get(id)}`).join("\n") : "same");
  }
}
