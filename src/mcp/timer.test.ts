import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectExample, studentExample } from "../core/examples";
import * as H from "../core/history";
import { isListDay, kindOn } from "../core/day-kind";
import { viewLog } from "../core/log";
import type { PlanFile } from "../core/plan-file";
import { createNodeSolver } from "../core/solver-node";
import { parseTimerFile } from "../logic/timer-file";
import * as T from "./tools";

// each step plans the day again
vi.setConfig({ testTimeout: 30_000 });

const START = "2026-12-07";
const solver = createNodeSolver();
const at = (h: number, m = 0) => new Date(2026, 11, 7, h, m);
const now = (): T.Now => ({ date: START, minute: new Date().getHours() * 60 + new Date().getMinutes(), ms: Date.now() });

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: at(9) }));
afterEach(() => void vi.useRealTimers());

/** The plan and the timer's file, as the server finds them at each call. */
async function world(list = true) {
  const w = { file: { tree: H.createTree(studentExample(START), 1), log: [] } as PlanFile, timer: {} as Record<string, string> };
  const plan = async () => ({ file: w.file, ...(await T.solve(w.file, now(), solver)) });
  const keep = (r: { text: string; file?: PlanFile; timer?: string }) => {
    if (r.file) w.file = r.file;
    if (r.timer) w.timer = parseTimerFile(r.timer)!;
    return r.text;
  };
  const press = async (a: T.TimerAction, task?: string, pomodoro?: boolean) => {
    const p = await plan();
    const f = task ? T.findTask(p.input, p.sched, p.log, task, START) : null;
    if (f && "error" in f) throw new Error(f.error);
    return keep(T.timerDo(p, w.timer, a, f?.row ?? null, pomodoro));
  };
  if (list) {
    const p = await plan();
    keep(T.setDays(p.file, p.input, p.sched, p.log, START, START, "list", 5, now()));
  }
  const p = await plan();
  const tasks = p.sched.days[0].list?.map((x) => p.sched.buckets[x.bucketIndex].id) ?? p.sched.days[0].sessions.map((x) => p.sched.buckets[x.bucketIndex].id);
  tasks.push(...p.sched.buckets.map((b) => b.id));
  return { w, plan, press, keep, tasks: [...new Set(tasks)], says: async () => T.timerNow(await plan(), w.timer) };
}

describe("the timer, with the app closed", () => {
  it("starts on a task, pauses, and at stop logs the time once", async () => {
    const { w, press, says, tasks } = await world();
    expect(await says()).toBe("The timer isn't on.");
    expect(await press("start", tasks[0])).toMatch(/^The timer is on: “/);
    vi.setSystemTime(at(9, 30));
    expect(await says()).toContain("30m worked in all");
    expect(await press("pause")).toContain("The timer is on, paused");
    vi.setSystemTime(at(10));
    expect(await press("pause")).toBe("The timer is paused already.");
    await press("resume");
    vi.setSystemTime(at(10, 15));
    expect(await press("stop")).toMatch(/^Stopped, and logged: .* 45m\.$/);
    expect(viewLog(w.file.log).actuals).toEqual([{ workId: tasks[0], date: START, hours: 0.75 }]);
    expect(await press("stop")).toBe("Nothing was changed: the timer isn't on.");
    expect(viewLog(w.file.log).actuals).toHaveLength(1);
    expect(await says()).toBe("The timer isn't on.");
  });

  it("goes from task to task, and each gets its own time", async () => {
    const { w, press, tasks } = await world();
    await press("start", tasks[0]);
    vi.setSystemTime(at(9, 20));
    await press("start", tasks[1]);
    vi.setSystemTime(at(9, 50));
    await press("stop");
    expect(Object.fromEntries(viewLog(w.file.log).actuals.map((a) => [a.workId, Math.round(a.hours * 60)]))).toEqual({ [tasks[0]]: 20, [tasks[1]]: 30 });
  });

  it("let go, nothing is logged; on a Timeline day only a pomodoro starts", async () => {
    const { w, press, says, tasks } = await world(false);
    expect(await press("start", tasks[0])).toMatch(/^Nothing was started\. The timer is for List days/);
    expect(w.timer).toEqual({});
    expect(await press("start", tasks[0], true)).toContain("a pomodoro, 25m left of this focus");
    vi.setSystemTime(at(9, 10));
    expect(await says()).toContain("10m worked in all");
    expect(await press("discard")).toContain("not logged");
    expect(w.file.log).toEqual([]);
    expect(await says()).toBe("The timer isn't on.");
  });
});

describe("switching a day", () => {
  it("to a List day with hours and back; Undo takes it back, and the day shows it", async () => {
    const { w, plan, keep } = await world(false);
    const p = await plan();
    expect(keep(T.setDays(p.file, p.input, p.sched, p.log, "2026-12-08", "2026-12-08", "list", 3, now()))).toBe("Tue Dec 8: a List day, 3h. Undo in the app takes it back.");
    const q = await plan();
    const shown = T.today(q.input, q.sched, q.log, "2026-12-08", now());
    expect(shown).toContain("List day, about ");
    expect(shown).toMatch(/\d+% → \d+% of the task/);
    const inputs = () => H.headNode(w.file.tree).inputs;
    expect(isListDay(inputs(), "2026-12-08")).toBe(true);
    expect(isListDay(H.headNode(T.undo(w.file).file!.tree).inputs, "2026-12-08")).toBe(false);
    expect(keep(T.setDays(w.file, q.input, q.sched, q.log, "2026-12-08", "2026-12-08", "timeline", undefined, now()))).toContain("a Timeline day");
    expect(kindOn(inputs(), "2026-12-08")).toMatchObject({ kind: "timeline", hours: 3 });
  });

  it("changes nothing that is over, outside the plan, or as it was", async () => {
    const { plan } = await world(false);
    const p = await plan();
    const set = (from: string, to: string, kind: "list" | "timeline", h?: number) => T.setDays(p.file, p.input, p.sched, p.log, from, to, kind, h, now());
    for (const r of [set("2026-12-08", "2026-12-08", "timeline"), set("2031-01-01", "2031-01-01", "list"), set("2026-12-09", "2026-12-08", "list"), set("2026-12-08", "2026-12-08", "timeline", 3)]) {
      expect(r.file).toBeUndefined();
      expect(r.text).toMatch(/^Noth/);
    }
  });
});

it("a project with hours of its own is found by its id and its name, and its block can be skipped", async () => {
  const file: PlanFile = { tree: H.createTree(projectExample(START), 1), log: [] };
  const { id, name } = { id: "app", name: "App v2 launch" };
  const { input, log, sched } = await T.solve(file, now(), solver);
  const f = T.findTask(input, sched, log, id, START);
  expect(f).toMatchObject({ row: { w: { id } } });
  expect(T.findTask(input, sched, log, name, START)).toEqual(f);
  const day = sched.days.find((d) => d.sessions.some((s) => sched.buckets[s.bucketIndex].id === id))!;
  const s = day.sessions.find((x) => sched.buckets[x.bucketIndex].id === id)!;
  const { row } = f as Extract<typeof f, { row: unknown }>;
  const hhmm = `${String(Math.floor(s.start)).padStart(2, "0")}:${String(Math.round((s.start % 1) * 60)).padStart(2, "0")}`;
  expect(T.checkIn(file, row, 1, day.date, hhmm, "done", sched, now()).file).toBeDefined();
  expect(T.checkIn(file, row, 0, day.date, hhmm, "skipped", sched, now()).text).toMatch(/^Skipped /);
  expect(T.fixTaskBlock(file, sched, row, day.date, "18:00", 1, now()).file).toBeDefined();
});
