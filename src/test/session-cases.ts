import { expect, it, vi } from "vitest";
import { acceptEntry } from "@/core/accept";
import * as H from "@/core/history";
import { entry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import type { ReplanRequest } from "@/core/replan";
import { scheduleStaged, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { Engine } from "@/logic/host";
import type { createSession, SessionView } from "@/logic/session";
import { dayFile } from "@/test/day-plan";

/**
 * What the session promises (docs/app-layer-plan.md, steps 0 and 3): what counts as one step of undo, when it plans
 * again, and whose changes win. Written against the React hook it was; now run twice, on the session alone
 * (logic/session.test.ts) and on the hook over it (components/planner/session.test.tsx). The engine answers when the
 * test says so; the storage is in memory.
 */
export interface Opened {
  current: SessionView & Omit<ReturnType<typeof createSession>, "start" | "subscribe" | "view">;
}
/** How a run opens the session, does something in one turn (with all it causes), and sends the app away. */
export interface Rig {
  open(): Opened;
  act(f: () => Promise<void>): Promise<void>;
  leave(): void;
}
let rig: Rig;
const act = (f: () => Promise<void>) => rig.act(f);

interface Job {
  req: ReplanRequest;
  /** the instant plan, while the solver works on */
  first: (s?: Schedule) => Promise<void>;
  /** the final plan */
  done: (s?: Schedule) => Promise<void>;
  fail: (why: string) => Promise<void>;
}
const jobs: Job[] = [];
const saves: PlanFile[] = [];
const disk = { file: null as PlanFile | null, outside: (() => {}) as (f: PlanFile) => void, merged: null as PlanFile | null };

const planOf = async (r: ReplanRequest) => (await scheduleStaged(r.inputs, null as never, r.log, { now: r.now })).first;

export const engine: Engine = {
  cached: () => undefined,
  run: (req, o) =>
    new Promise<Schedule>((resolve, reject) =>
      jobs.push({
        req,
        first: async (s) => act(async () => o?.onFirst?.(s ?? (await planOf(req)))),
        done: async (s) => act(async () => resolve(s ?? (await planOf(req)))),
        fail: async (why) => act(async () => reject(new Error(why))),
      }),
    ),
  dispose() {},
  takeProf: () => ({}),
};
export const storage = async () => ({
  kind: "browser" as const,
  load: async () => disk.file,
  save: async (f: PlanFile) => {
    saves.push(f);
    const m = disk.merged;
    disk.merged = null;
    return m;
  },
  watch: async (_: string, on: (f: PlanFile) => void) => ((disk.outside = on), () => {}),
});
export const freeChecker = () => ({ run: async () => null, dispose() {} });

/** Before each test. */
export function newDay(r: Rig) {
  rig = r;
  vi.useFakeTimers({ now: new Date("2026-12-09T10:05:00") });
  jobs.length = saves.length = 0;
  disk.file = dayFile();
  disk.merged = null;
}

/** Time goes by in pieces, with what each causes rendered (a night in pieces of a minute). */
async function pass(ms: number) {
  const piece = ms > 60_000 ? 60_000 : 50;
  for (let left = ms; left > 0; left -= piece) await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(piece, left))));
}
/** The session with its plan loaded and planned. */
async function open() {
  const s = rig.open();
  await pass(200);
  await last().done();
  return s;
}
const last = () => jobs[jobs.length - 1];
const hours = (p: PlanInput | null, id: string) => (p!.work.find((w) => w.id === id)!.demand as { hours: number }).hours;
const setHours = (h: number, id = "taxes") => (d: PlanInput) => void ((d.work.find((w) => w.id === id)!.demand as { hours: number }).hours = h);
const rename = (name: string) => (d: PlanInput) => void (d.work.find((w) => w.id === "taxes")!.name = name);
const versions = (s: Opened) => Object.keys(s.current.tree!.nodes).length;
const checkin = (hours: number) => entry({ kind: "checkin", workId: "taxes", date: "2026-12-09", hours, block: "day", outcome: "done" });

export function sessionPromises() {
  it("several changes made together are one step of undo, log and plan alike", async () => {
    const s = await open();
    const log = s.current.log.length;
    await act(async () => {
      s.current.update(setHours(3));
      s.current.record([checkin(1)]);
      s.current.update(setHours(2, "super"));
    });
    await pass(10);
    expect([hours(s.current.inputs, "taxes"), hours(s.current.inputs, "super")]).toEqual([3, 2]);
    await act(async () => s.current.undo());
    expect([hours(s.current.inputs, "taxes"), hours(s.current.inputs, "super")]).toEqual([1, 1.25]);
    // the log only grows: the check-in is taken back by a removal
    expect(s.current.log.slice(log).map((e) => e.kind)).toEqual(["checkin", "remove"]);
    expect(s.current.canUndo).toBe(false);
    await act(async () => s.current.redo());
    expect([hours(s.current.inputs, "taxes"), hours(s.current.inputs, "super")]).toEqual([3, 2]);
  });

  it("changes made one after the other are undone one at a time", async () => {
    const s = await open();
    await act(async () => s.current.update(setHours(3)));
    await pass(10);
    await act(async () => s.current.update(setHours(4)));
    await pass(10);
    await act(async () => s.current.undo());
    expect(hours(s.current.inputs, "taxes")).toBe(3);
    await act(async () => s.current.undo());
    expect(hours(s.current.inputs, "taxes")).toBe(1);
  });

  it("typing is one version while it goes on, and another after a pause", async () => {
    const s = await open();
    for (const n of ["T", "Ta", "Tax"]) {
      await act(async () => s.current.update(rename(n), "name-taxes"));
      await pass(300);
    }
    expect(versions(s)).toBe(2);
    await pass(H.COALESCE_MS + 100);
    await act(async () => s.current.update(rename("Taxes"), "name-taxes"));
    expect(versions(s)).toBe(3);
  });

  it("a change that changes nothing is no version and no step", async () => {
    const s = await open();
    await act(async () => s.current.update(setHours(1)));
    expect(versions(s)).toBe(1);
    expect(s.current.canUndo).toBe(false);
  });

  it("undo shows the plan as it was shown, without planning again, however late it is", async () => {
    const s = await open();
    const was = s.current.sched!;
    await act(async () => s.current.update(setHours(3)));
    await pass(200);
    await last().done();
    expect(s.current.sched).not.toEqual(was);
    await pass(60 * 60_000);
    const asked = jobs.length;
    await act(async () => s.current.undo());
    await pass(1000);
    expect(jobs.length).toBe(asked);
    expect(s.current.sched!.days).toEqual(was.days);
  });

  it("a rename shows at once and plans nothing", async () => {
    const s = await open();
    const asked = jobs.length;
    await act(async () => s.current.update(rename("Declare the taxes")));
    await pass(1000);
    expect(jobs.length).toBe(asked);
    expect(s.current.sched!.buckets.find((b) => b.id === "taxes")!.name).toBe("Declare the taxes");
  });

  it("changes in a row are planned once, and an answer to an older plan is dropped", async () => {
    const s = await open();
    const asked = jobs.length;
    await act(async () => s.current.update(setHours(3)));
    await pass(100);
    await act(async () => s.current.update(setHours(4)));
    await pass(200);
    expect(jobs.length).toBe(asked + 1);
    const old = last();
    await act(async () => s.current.update(setHours(5)));
    await pass(200);
    await last().done();
    const shown = s.current.sched;
    await old.done();
    expect(s.current.sched).toBe(shown);
    expect(hours(last().req.inputs, "taxes")).toBe(5);
  });

  it("the instant plan shows while the solver goes on; what fails is said, and the plan on screen stays", async () => {
    const s = await open();
    await act(async () => s.current.update(setHours(3)));
    await pass(200);
    expect([s.current.solving, s.current.refining]).toEqual([true, false]);
    await last().first();
    expect([s.current.solving, s.current.refining]).toEqual([false, true]);
    const shown = s.current.sched;
    await last().fail("no luck");
    expect([s.current.solving, s.current.refining, s.current.solveError]).toEqual([false, false, "no luck"]);
    expect(s.current.sched).toBe(shown);
  });

  it("Accept while the solver refines waits for the final plan, and accepts that one", async () => {
    const s = await open();
    await act(async () => s.current.update(setHours(3)));
    await pass(200);
    const job = last();
    await job.first();
    const log = s.current.log.length;
    await act(async () => s.current.record([acceptEntry(s.current.sched!, "2026-12-09")]));
    expect(s.current.log.length).toBe(log);
    // the solver's plan is another one
    const solved = await planOf({ ...job.req, inputs: { ...job.req.inputs, work: job.req.inputs.work.map((w) => (w.id === "taxes" ? { ...w, demand: { kind: "fixed" as const, hours: 2 } } : w)) } });
    const plan = { ...solved, solverStatus: "Optimal" };
    await job.done(plan);
    const added = s.current.log.slice(log);
    expect(added.map((e) => e.kind)).toEqual(["accept"]);
    expect(added[0]).toMatchObject({ alloc: (acceptEntry(plan, "2026-12-09") as { alloc: unknown }).alloc });
  });

  it("Accept while it refines, then a change: what was on screen is accepted, before the new plan", async () => {
    const s = await open();
    await act(async () => s.current.update(setHours(3)));
    await pass(200);
    await last().first();
    const shown = acceptEntry(s.current.sched!, "2026-12-09") as { alloc: unknown };
    await act(async () => s.current.record([acceptEntry(s.current.sched!, "2026-12-09")]));
    await act(async () => s.current.update(setHours(4)));
    await pass(10);
    expect(s.current.log.at(-1)).toMatchObject({ kind: "accept", alloc: shown.alloc });
  });

  const outsideEdit = async (f: PlanFile, name: string) => {
    await act(async () => disk.outside({ ...f, tree: H.commit(f.tree, { ...H.headNode(f.tree).inputs, name }) }));
    await pass(10);
  };

  it("a change from outside, with none of yours meanwhile, is taken, and is no step to undo", async () => {
    const s = await open();
    await outsideEdit(structuredClone({ tree: s.current.tree!, log: s.current.fullLog }), "From outside");
    expect(s.current.inputs!.name).toBe("From outside");
    expect(Object.keys(s.current.tree!.branches)).toEqual(["main"]);
    await act(async () => s.current.record([checkin(1)]));
    await act(async () => s.current.undo());
    expect(s.current.inputs!.name).toBe("From outside");
  });

  it("a change from outside during one of yours: the newer is the plan, the other a branch, and undo leaves theirs", async () => {
    const s = await open();
    const before = structuredClone({ tree: s.current.tree!, log: s.current.fullLog });
    await act(async () => s.current.update(setHours(3)));
    await pass(10);
    await outsideEdit(before, "From outside");
    expect([s.current.inputs!.name, hours(s.current.inputs, "taxes")]).toEqual(["From outside", 1]);
    const { nodes, branches } = s.current.tree!;
    expect(Object.keys(branches)).toEqual(["main", "outside edit"]);
    expect(hours(nodes[branches["outside edit"]].inputs, "taxes")).toBe(3);
    await act(async () => s.current.undo());
    expect(s.current.inputs!.name).toBe("From outside");
  });

  it("what the storage merged while saving is what the app shows, and is no step to undo", async () => {
    const s = await open();
    await act(async () => s.current.update(setHours(3)));
    await pass(10);
    const cur = { tree: s.current.tree!, log: s.current.fullLog };
    disk.merged = { ...cur, tree: H.commit(cur.tree, { ...H.headNode(cur.tree).inputs, name: "Merged" }) };
    await pass(400);
    expect([s.current.inputs!.name, hours(s.current.inputs, "taxes")]).toEqual(["Merged", 3]);
  });

  it("saves once after a pause, and at once when the page goes away", async () => {
    const s = await open();
    await pass(1000);
    const n = saves.length;
    await act(async () => s.current.update(setHours(3)));
    await pass(100);
    await act(async () => s.current.update(setHours(4)));
    expect(saves.length).toBe(n);
    await pass(400);
    expect(saves.length).toBe(n + 1);
    await act(async () => s.current.update(setHours(5)));
    await act(async () => rig.leave());
    expect(saves.length).toBe(n + 2);
    expect(hours(H.headNode(saves.at(-1)!.tree).inputs, "taxes")).toBe(5);
  });

  it("at midnight a plan with a rolling end grows by a day, and that is no version", async () => {
    const s = await open();
    await act(async () => s.current.update((d) => void (d.horizon.rolling = true)));
    await pass(200);
    await last().done();
    const [end, n, asked] = [s.current.inputs!.horizon.end, versions(s), jobs.length];
    // two minutes to midnight, and on
    vi.setSystemTime(new Date("2026-12-09T23:58:00"));
    await pass(4 * 60_000);
    const day = 86_400_000;
    expect(Date.parse(s.current.inputs!.horizon.end) - Date.parse(end)).toBe(day);
    expect(versions(s)).toBe(n);
    expect(jobs.length).toBeGreaterThan(asked);
    expect(jobs[jobs.length - 1].req.now).toMatchObject({ date: "2026-12-10" });
  }, 30_000); // a rolling end makes it a plan of months

  it("another plan opened is one step: undo brings the first back with its log", async () => {
    const s = await open();
    const [name, log] = [s.current.inputs!.name, s.current.fullLog];
    await act(async () => s.current.replacePlan(H.createTree({ ...s.current.allInputs!, name: "Another" }), []));
    await pass(10);
    expect([s.current.inputs!.name, s.current.fullLog.length]).toEqual(["Another", 0]);
    await act(async () => s.current.undo());
    expect([s.current.inputs!.name, s.current.fullLog]).toEqual([name, log]);
  });
}
