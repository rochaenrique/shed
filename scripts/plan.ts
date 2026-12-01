// Prints the schedule for a plan given as whole-plan text (or a .shed.json export).
// Usage: npm run plan -- path/to/plan.txt [--days]
import { readFileSync } from "node:fs";
import { parsePlanText } from "../src/core/plan-text";
import { fmtH, schedule } from "../src/core/schedule";
import { createNodeSolver } from "../src/core/solver-node";
import { validatePlan } from "../src/core/plan-file";
import { headNode } from "../src/core/history";
import type { LogEntry } from "../src/core/log";
import type { PlanInput } from "../src/core/schema";

const PALETTE = ["#60a5fa", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#22d3ee", "#fb923c", "#a3e635"];

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("usage: npm run plan -- plan.txt [--days]");
    process.exit(2);
  }
  const text = readFileSync(file, "utf8");
  let plan: PlanInput;
  let log: LogEntry[] = [];
  if (file.endsWith(".json")) {
    const raw = JSON.parse(text);
    const f = validatePlan(raw.tree, raw.log);
    plan = headNode(f.tree).inputs;
    log = f.log;
  } else {
    let n = 0;
    const r = parsePlanText(text, { palette: PALETTE, newId: () => `w${++n}` });
    if (!r.ok) {
      console.error(r.errors.join("\n"));
      process.exit(1);
    }
    plan = r.value;
  }
  const s = await schedule(plan, createNodeSolver(), log);
  console.log(`status: ${s.status} (${s.solverStatus}, ${Math.round(s.solveMs)} ms)`);
  for (const w of s.weeks) console.log(`week of ${w.start}: ${fmtH(w.hours.reduce((a, b) => a + b, 0))} of ${fmtH(w.capacity)}`);
  if (s.overcommit) {
    const oc = s.overcommit;
    console.log(`\n${fmtH(oc.total)} more than you have${oc.byWhen ? `, first by ${oc.byWhen}` : ""}`);
    for (const g of oc.groups) console.log(`  ${fmtH(g.short)} from ${g.name}`);
    for (const sg of oc.suggestions) console.log(`  fix: ${sg.text}`);
  }
  const issues = s.issues.filter((i) => !i.folded);
  if (issues.length) console.log(`\nissues:\n${issues.map((i) => `  [${i.severity}] ${i.message}`).join("\n")}`);
  console.log(`\nexplanation:\n${s.explanation.map((l) => `  ${l}`).join("\n")}`);
  if (args.includes("--days"))
    for (const d of s.days) {
      const clock = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
      const parts = [
        ...d.events.map((e) => ({ at: e.start / 60, text: `[${clock(e.start / 60)}-${clock(e.end / 60)} ${e.title}]` })),
        ...d.sessions.map((x) => ({ at: x.start, text: `${clock(x.start)} ${s.buckets[x.bucketIndex].label} ${fmtH(x.duration)}${x.pinned ? " (pinned)" : ""}${x.outside ? " (outside)" : ""}` })),
      ]
        .sort((a, b) => a.at - b.at)
        .map((p) => p.text);
      console.log(`${d.date} ${fmtH(d.allocated)}/${fmtH(d.capacity)}  ${parts.join(", ")}`);
    }
}

main();
