import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import { schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { blockProgress } from "./block-progress";
import { dayAgenda, progressText } from "./today-rows";

const [D, NEXT] = ["2026-12-07", "2026-12-08"];
const task = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours: 4 }, ...extra }) as Work;

async function day(log: LogEntry[], date: string, minute: number | null) {
  const p: PlanInput = { ...emptyPlan(D), work: [task("essay", { deadline: NEXT }), task("read", { demand: { kind: "share", weight: 1 } })] };
  p.locks = [
    { workId: "essay", date: D, hours: 1, start: "09:00" },
    { workId: "essay", date: D, hours: 1, start: "14:00" },
    { workId: "essay", date: NEXT, hours: 2, start: "09:00" },
    { workId: "read", date: D, hours: 1, start: "11:00" },
  ];
  const s = await schedule(p, createNodeSolver(), log, { now: { date: D, minute: 480 } });
  const { rows, progress } = dayAgenda(p, s, log, date, minute, D);
  const ways = blockProgress(p, s, log, date, minute, rows);
  return { rows: rows.flatMap((r) => (r.kind === "session" ? [`${r.workId} ${r.start / 60} ${ways.get(r)?.text ?? "–"}`] : [])), ways: [...ways.values()], text: progressText(progress.get("essay")!, [...ways.values()][0]?.text) };
}

it("each block of a Timeline day starts where the one before ends, and the next day's after them", async () => {
  const d = await day([], D, 480);
  expect(d.rows).toEqual(["essay 9 0% → 25%", "read 11 –", "essay 14 25% → 50%"]);
  expect(d.ways[1].title).toBe("0m of 4h done. Its time here, 1h, takes it from 1h to 2h (+25%). Counted in hours logged of its length.");
  expect(d.text).toBe("0% → 25% · due Dec 8");
  expect((await day([], NEXT, null)).rows).toEqual(["essay 9 50% → 100%", "read 11 –"]);
});

it("one checked in says where the task is, and the next goes on from there", async () => {
  const log = [entry({ kind: "checkin", workId: "essay", date: D, hours: 0.5, block: "09:00", outcome: "partial" })];
  const d = await day(log, D, 610);
  expect(d.rows).toEqual(["essay 9 13%", "essay 9.5 13% → 25%", "read 11 –", "essay 14 25% → 50%"]);
  expect(d.ways[0].title).toBe("30m of 4h done. Counted in hours logged of its length.");
});
