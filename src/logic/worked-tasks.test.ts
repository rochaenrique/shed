import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import { schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { newTimer, onNow } from "@/core/timer";
import { stopRun } from "@/core/pomodoro";
import { setDevice } from "./device";
import { listView } from "./list-day";
import { listItems } from "./task-list";
import { findWorkedTasks, onSheet, workedTasks } from "./worked-tasks";

const D = "2026-12-07"; // Monday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${D}T10:00:00`), toFake: ["Date"] });
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
});
afterEach(() => void vi.useRealTimers());

async function stopped(change: (p: PlanInput) => void = () => {}, log: LogEntry[] = []) {
  const inputs = emptyPlan(D);
  inputs.horizon.end = "2026-12-20";
  inputs.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
  inputs.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 4 }];
  inputs.work = [w("essay", 2, { deadline: "2026-12-08", priority: 2 }), w("slides", 1, { deadline: D }), w("later", 2, { start: "2026-12-14" }), w("attic", 1, { status: "dropped" }), w("invoice", 1)];
  change(inputs);
  const all = [entry({ kind: "done", workId: "invoice", date: "2026-12-04" }), ...log];
  const sched = await schedule(structuredClone(inputs), createNodeSolver(), all, { now: { date: D, minute: 600 } });
  const now = Date.now();
  const run = stopRun(newTimer({ id: "r", ids: ["essay"], names: { essay: "essay" }, style: "open", date: D, minute: 570, now: now - 30 * 60_000 }), now);
  expect(onNow(run)).toBeDefined();
  const t = workedTasks(inputs, sched, all, D, onSheet(run, inputs, sched, all, now), now);
  return { inputs, sched, log: all, t, find: (q: string) => findWorkedTasks(t, q, "words", inputs).map((r) => r.w.id) };
}

describe("which task time went to", () => {
  it("the day's list first, in its order, without what the card has; then the others", async () => {
    const s = await stopped((p) => void p.work.push(w("read", 20, { priority: 0.5 })));
    const list = listView(s.inputs, s.sched, s.log, D, 600, "best")!.rows.map((r) => r.workId).filter((id) => id !== "essay");
    expect(list).toContain("slides");
    expect(s.t.heading).toBe("Today's list");
    expect([...s.t.day]).toEqual(list);
    expect(s.find("").slice(0, list.length)).toEqual(list);
    expect(s.find("")).toContain("later");
    expect(s.find("")).not.toContain("essay");
  });
  it("finished and dropped ones only when searched for; what was finished that day stays with the day", async () => {
    const s = await stopped(undefined, [entry({ kind: "done", workId: "slides", date: D })]);
    expect(s.find("")).not.toContain("invoice");
    expect(s.find("")).not.toContain("attic");
    expect(s.find("invoice")).toEqual(["invoice"]);
    expect(s.find("attic")).toEqual(["attic"]);
    expect(s.t.day.has("slides")).toBe(true);
  });
  it("tasks, not the groups they are in, also those in the inbox", async () => {
    const s = await stopped((p) => void p.work.push(w("thesis", 0), w("chapter", 1, { parent: "thesis" }), w("form", 1, { status: "inbox" })));
    expect(s.find("")).toEqual(expect.arrayContaining(["chapter", "form"]));
    expect(s.find("")).not.toContain("thesis");
  });
  it("a Timeline day has its blocks there", async () => {
    const s = await stopped((p) => delete p.dayKinds);
    expect(s.t.heading).toBe("Today's plan");
    expect(s.t.day.has("slides")).toBe(true);
    expect(s.t.day.has("later")).toBe(false);
  });
  it("a repeat due that day is a row of its own; its other dates are folded", async () => {
    const s = await stopped((p) => void p.work.push(w("gym", 0.5, { repeat: { every: 1 } })));
    const items = listItems(findWorkedTasks(s.t, "", "words", s.inputs), (r) => !s.t.day.has(r.w.id));
    const first = items.slice(0, s.t.day.size);
    expect(first.every((x) => x.kind === "task")).toBe(true);
    expect(first.some((x) => x.kind === "task" && x.row.w.id === `gym@${D}`)).toBe(true);
    expect(items.some((x) => x.kind === "series" && x.group.name === "gym")).toBe(true);
  });
});
