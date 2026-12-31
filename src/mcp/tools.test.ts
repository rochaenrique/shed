import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { acceptEntry } from "../core/accept";
import { EXAMPLES, remindersExample, studentExample } from "../core/examples";
import * as H from "../core/history";
import { viewLog } from "../core/log";
import { exportPlanJSON, type PlanFile } from "../core/plan-file";
import { fmtH } from "../core/schedule";
import { createNodeSolver } from "../core/solver-node";
import { readCurrentPlan, writePlan } from "./plan-files";
import { toClock } from "../core/events";
import * as T from "./tools";

const START = "2026-12-07";
const now: T.Now = { date: START, minute: 9 * 60, ms: Date.UTC(2026, 11, 7, 9) };
const fresh = (): PlanFile => ({ tree: H.createTree(studentExample(START), 1), log: [] });
const solver = createNodeSolver();

describe("MCP tools", () => {
  it("reads the day, the days, why, and searches", async () => {
    const f = fresh();
    const { input, log, sched } = await T.solve(f, now, solver);
    expect(T.today(input, sched, log, START, now)).toMatch(/^Mon Dec 7 \(today, now 09:00\): /);
    expect(T.days(sched, START, 2).split("\n")[0]).toMatch(/^Mon Dec 7: /);
    expect(T.explain(sched)).toMatch(/^Status: /);
    const name = input.work.find((w) => !input.work.some((x) => x.parent === w.id))!.name;
    expect(T.searchTasks(input, sched, log, `"${name}"`, START)).toContain(name);
    expect(T.searchTasks(input, sched, log, "zzzz-nothing", START)).toMatch(/^No tasks match/);
  });

  it("insights: Review's numbers as text, reading only", async () => {
    const f = fresh();
    const { input, log, sched } = await T.solve(f, now, solver);
    const week = { from: START, to: "2026-12-13" };
    const none = T.insights(f, input, sched, log, week, now);
    expect(none).toMatch(/^Week of Dec 7 – Dec 13: not enough logged yet/);
    expect(none).toContain("Room before deadlines, from today:");
    expect(none).toMatch(/Where the hours ahead go, Dec 7 to Dec 13, today as a whole:\n {2}Hours set: [\s\S]*\n {2}Nothing planned, after the whole plan: /);
    // the day's first block ticked as planned, in the plan as accepted
    const s = sched.days[0].sessions[0];
    const block = toClock(Math.round(s.start * 60));
    const workId = sched.buckets[s.bucketIndex].id;
    const done = [acceptEntry(sched, START), { id: "c", at: now.ms, kind: "checkin" as const, workId, date: START, hours: s.duration, block, outcome: "done" as const }];
    const text = T.insights(f, input, sched, done, week, { ...now, minute: Math.round((s.start + s.duration) * 60) });
    expect(text).toContain(`${fmtH(s.duration)} of ${fmtH(s.duration)}, 100%, done as planned`);
    expect(text).toContain(`[id ${workId}]`);
  });

  it("adds a task as a commit (undo takes it back), and a reminder in one line", () => {
    const f = fresh();
    const r = T.addTask(f, "Call the bank 30m due Fri", now);
    const after = H.headNode(r.file!.tree).inputs.work;
    expect(after.find((w) => w.name === "Call the bank")).toMatchObject({ demand: { kind: "fixed", hours: 0.5 }, deadline: "2026-12-11" });
    expect(r.file!.tree.head).not.toBe(f.tree.head);
    const u = T.undo(r.file!);
    expect(H.headNode(u.file!.tree).inputs.work.some((w) => w.name === "Call the bank")).toBe(false);
    const rem = T.addTask(f, "Change aligners every 10 days reminder", now);
    expect(H.headNode(rem.file!.tree).inputs.work.find((w) => w.name === "Change aligners")).toMatchObject({ reminder: {}, repeat: { every: 10 } });
  });

  it("finds a task by id, name or words, and says when a search is ambiguous", async () => {
    const f = T.addTask(T.addTask(fresh(), "Read chapter one 1h", now).file!, "Read chapter two 1h", now).file!;
    const input = H.headNode(f.tree).inputs;
    const one = input.work.find((w) => w.name === "Read chapter one")!;
    expect(T.findTask(input, null, [], one.id, START)).toMatchObject({ row: { w: { id: one.id } } });
    expect(T.findTask(input, null, [], "read chapter one", START)).toMatchObject({ row: { w: { id: one.id } } });
    expect(T.findTask(input, null, [], "read chapter", START)).toMatchObject({ error: expect.stringContaining("matches 2 tasks") });
  });

  it("checks in time and marks done as log entries", () => {
    const f = T.addTask(fresh(), "Essay 3h", now).file!;
    const input = H.headNode(f.tree).inputs;
    const row = (T.findTask(input, null, [], "Essay", START) as { row: Parameters<typeof T.checkIn>[1] }).row;
    const c = T.checkIn(f, row, 1.5, START, "10:00", "done", null, now);
    expect(viewLog(c.file!.log).actuals).toEqual([{ workId: row.w.id, date: START, hours: 1.5 }]);
    expect(c.file!.tree).toBe(f.tree);
    const d = T.markDone(c.file!, row, START, false);
    expect(viewLog(d.file!.log).done.has(row.w.id)).toBe(true);
    expect(T.markDone(d.file!, row, START, false).file).toBeUndefined();
    expect(viewLog(T.markDone(d.file!, row, START, true).file!.log).done.has(row.w.id)).toBe(false);
  });

  it("changes the calendar in the command box's words", () => {
    const f = fresh();
    const r = T.scheduleCommand(f, "Dec 12 19:00-23:00 Dinner", now);
    expect(r.text).toMatch(/^Done: /);
    expect(H.headNode(r.file!.tree).inputs.events.length).toBe(H.headNode(f.tree).inputs.events.length + 1);
    expect(T.scheduleCommand(f, "blah blah", now).file).toBeUndefined();
  });

  it("fixes a block at a time, and removes it", async () => {
    const f = T.addTask(fresh(), "Essay 3h due Dec 18", now).file!;
    const { input, log, sched } = await T.solve(f, now, solver);
    const row = (T.findTask(input, sched, log, "Essay", START) as { row: Parameters<typeof T.checkIn>[1] }).row;
    const fx = T.fixTaskBlock(f, sched, row, "2026-12-09", "18:00", 1, now);
    expect(H.headNode(fx.file!.tree).inputs.locks).toContainEqual(expect.objectContaining({ workId: row.w.id, date: "2026-12-09", start: "18:00", hours: 1 }));
    const un = T.fixTaskBlock(fx.file!, sched, row, "2026-12-09", undefined, 0, now);
    expect(H.headNode(un.file!.tree).inputs.locks.some((l) => l.workId === row.w.id && l.date === "2026-12-09")).toBe(false);
    expect(T.fixTaskBlock(f, sched, row, "2026-12-09", undefined, 1, now).file).toBeUndefined();
  });
});

describe("MCP tools say what happened", () => {
  type Row = Parameters<typeof T.checkIn>[1];
  const rowOf = (s: Awaited<ReturnType<typeof T.solve>>, ref: string) => (T.findTask(s.input, s.sched, s.log, ref, START) as { row: Row }).row;

  it("marking a repeating reminder done ticks it for that day, as Today does", async () => {
    const f: PlanFile = { tree: H.createTree(remindersExample(START), 1), log: [] };
    const s = await T.solve(f, now, solver);
    const row = rowOf(s, "aligner");
    const shown = (log: PlanFile["log"], date = START) => T.today(s.input, s.sched, log, date, now);
    const r = T.markDone(f, row, START, false);
    expect(r.text).toMatch(/^Ticked Change aligners/);
    expect(shown(r.file!.log)).toContain("[x] Change aligners");
    expect(shown(r.file!.log, "2026-12-17")).toContain("[ ] Change aligners");
    expect(viewLog(r.file!.log).done.size).toBe(0);
    expect(T.markDone(r.file!, row, START, false).file).toBeUndefined();
    expect(shown(T.markDone(r.file!, row, START, true).file!.log)).toContain("[ ] Change aligners");
    expect(T.markDone(f, row, START, true).file).toBeUndefined();
    // checking it in is the same tick; there is no time to skip
    expect(shown(T.checkIn(f, row, 0, START, undefined, "done", s.sched, now).file!.log)).toContain("[x] Change aligners");
    expect(T.checkIn(f, row, 0, START, undefined, "skipped", s.sched, now).file).toBeUndefined();
  });

  it("skipping at a time with no block of the task saves nothing, and says when it is", async () => {
    const f = fresh();
    const s = await T.solve(f, now, solver);
    const block = s.sched.days[0].sessions[0];
    const row = rowOf(s, s.sched.buckets[block.bucketIndex].id);
    const r = T.checkIn(f, row, 0, START, "03:00", "skipped", s.sched, now);
    expect(r.file).toBeUndefined();
    expect(r.text).toContain("Nothing was skipped");
    expect(r.text).toContain(toClock(Math.round(block.start * 60)));
    // time done where nothing was planned is still logged
    expect(T.checkIn(f, row, 1, START, "03:00", "done", s.sched, now).file).toBeDefined();
  });

  it.each(EXAMPLES.map((e) => [e.label, e] as const))("every block shown can be skipped: %s", async (_, e) => {
    const f: PlanFile = { tree: H.createTree(e.make(START), 1), log: [] };
    const s = await T.solve(f, now, solver);
    for (const d of s.sched.days.slice(0, 7)) {
      const at = [...d.sessions.map((x) => ({ i: x.bucketIndex, start: Math.round(x.start * 60) })), ...(d.list ?? []).flatMap((x) => (x.at === undefined ? [] : [{ i: x.bucketIndex, start: x.at }]))];
      // (a project's own hours have no row to find: TODO, the assistant's tools)
      const tasks = at.filter((x) => !s.input.work.some((w) => w.parent === s.sched.buckets[x.i].id));
      for (const x of tasks) expect(T.checkIn(f, rowOf(s, s.sched.buckets[x.i].id), 0, d.date, toClock(x.start), "skipped", s.sched, now).file).toBeDefined();
    }
  });
});

describe("plan files from Node", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "shed-mcp-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("reads the plan meta.json names, and writes it back in one step", () => {
    const f = fresh();
    writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ lastPlanId: f.tree.planId }));
    writeFileSync(path.join(dir, `${f.tree.planId}.shed.json`), exportPlanJSON(f));
    const open = readCurrentPlan(dir);
    expect(open.file.tree.planId).toBe(f.tree.planId);
    const changed = T.addTask(open.file, "Buy milk 15m", now).file!;
    writePlan(open.path, changed);
    expect(readCurrentPlan(dir).file.tree.head).toBe(changed.tree.head);
    expect(JSON.parse(readFileSync(open.path, "utf8")).format).toBe("shed-tree");
  });

  it("says where to start when there's no plan", () => {
    expect(() => readCurrentPlan(path.join(dir, "nothing-here"))).toThrow(/No plan in/);
  });

  it("skipping a planned block sends its time to later, as Skip in the app", async () => {
    const f = T.addTask(fresh(), "Essay 3h due Dec 18", now).file!;
    const { input, log, sched } = await T.solve(f, now, solver);
    const row = (T.findTask(input, sched, log, "Essay", START) as { row: Parameters<typeof T.checkIn>[1] }).row;
    const mine = (x: typeof sched, date?: string) => x.days.filter((d) => !date || d.date === date).flatMap((d) => d.sessions.filter((s) => x.buckets[s.bucketIndex].id === row.w.id).map((s) => ({ date: d.date, start: s.start })));
    const day = mine(sched)[0];
    const at = toClock(Math.round(day.start * 60));
    const r = T.checkIn(f, row, 0, day.date, at, "skipped", sched, now);
    expect(r.file!.log.at(-1)).toMatchObject({ kind: "checkin", outcome: "skipped", block: at, until: expect.any(String) });
    const again = await T.solve(r.file!, now, solver);
    expect(mine(again.sched, day.date).some((s) => s.start === day.start)).toBe(false);
    expect(mine(again.sched).length).toBeGreaterThan(0);
  });
});
