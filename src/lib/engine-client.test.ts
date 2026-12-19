import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { ReplanRequest } from "@/core/replan";
import { createEngine, type NativeBridge } from "./engine-client";

// a stand-in for the planner's worker: records what it's asked, answers only when told to
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  jobs: number[] = [];
  sent: unknown[] = [];
  dead = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: { id?: number }) {
    this.sent.push(m);
    if (m.id !== undefined) this.jobs.push(m.id);
  }
  /** the worker asks the page for a native solve */
  ask(rid: number, lp: string) {
    this.onmessage?.({ data: { native: { rid, lp, options: {}, engine: "highs" } } } as MessageEvent);
  }
  terminate() {
    this.dead = true;
  }
  answer(id: number) {
    this.onmessage?.({ data: { id, sched: { status: "ok" } } } as MessageEvent);
  }
  /** an instant plan, then (later) the solver's verdict */
  first(id: number, tag: string) {
    this.onmessage?.({ data: { id, stage: "first", sched: { status: "ok", solverStatus: "Instant", tag } } } as MessageEvent);
  }
  final(id: number, tag?: string) {
    this.onmessage?.({ data: { id, stage: "final", ...(tag ? { sched: { status: "ok", solverStatus: "Optimal", tag } } : { keep: true }) } } as MessageEvent);
  }
}

const req = (n: number): ReplanRequest => ({ inputs: { ...emptyPlan("2026-12-07"), name: `v${n}` }, log: [] });

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal("Worker", FakeWorker);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the re-plan engine (TODO 'Before more days' C1)", () => {
  it("after stopping a long solve for a newer edit, warms the next spare at once", async () => {
    const e = createEngine({ killAfterMs: 400 });
    void e.run(req(1)).catch(() => {});
    const first = FakeWorker.all[0];
    first.answer(first.jobs[0]);
    await vi.advanceTimersByTimeAsync(1000); // the spare after the first plan
    expect(FakeWorker.all).toHaveLength(2);
    const [worker, spare] = FakeWorker.all;
    void e.run(req(2)).catch(() => {});
    vi.setSystemTime(Date.now() + 1000);
    await vi.advanceTimersByTimeAsync(500);
    // a long solve, and a newer edit: the worker is stopped, the spare takes the edit
    void e.run(req(3)).catch(() => {});
    expect(worker.dead).toBe(true);
    expect(spare.jobs).toHaveLength(1);
    // and a third worker is already warming, so the next edit isn't a cold start
    expect(FakeWorker.all).toHaveLength(3);
    expect(FakeWorker.all[2].dead).toBe(false);
    e.dispose();
  });

  it("sends each plan the solver the settings name, and relays native solves to the app", async () => {
    let backend: "native" | "wasm" = "native";
    const solved: string[] = [];
    const native: NativeBridge = {
      solve: async (_job, lp, _options, engine) => (solved.push(`${engine}: ${lp}`), { status: "Optimal", objective: 1, values: {} }),
      cancel: () => {},
    };
    const e = createEngine({ backend: () => backend, native });
    void e.run(req(1)).catch(() => {});
    const w = FakeWorker.all[0];
    expect(w.sent[0]).toMatchObject({ warm: true, backend: "native" });
    expect(w.sent[1]).toMatchObject({ id: w.jobs[0], backend: "native" });
    w.ask(7, "the model");
    await vi.advanceTimersByTimeAsync(0);
    expect(solved).toEqual(["highs: the model"]);
    expect(w.sent.at(-1)).toEqual({ nativeResult: { rid: 7, result: { status: "Optimal", objective: 1, values: {} } } });
    // switched back: the next plan goes to WASM, with no restart
    w.answer(w.jobs[0]);
    backend = "wasm";
    void e.run(req(2)).catch(() => {});
    expect(w.sent.at(-1)).toMatchObject({ id: w.jobs[1], backend: "wasm" });
    e.dispose();
  });

  it("cancels a stopped worker's native solves", async () => {
    const cancelled: number[] = [];
    const native: NativeBridge = { solve: () => new Promise(() => {}), cancel: (job) => void cancelled.push(job) };
    const e = createEngine({ killAfterMs: 400, backend: () => "native", native });
    void e.run(req(1)).catch(() => {});
    const w = FakeWorker.all[0];
    w.ask(1, "a long model");
    await vi.advanceTimersByTimeAsync(500);
    void e.run(req(2)).catch(() => {});
    expect(w.dead).toBe(true);
    expect(cancelled).toHaveLength(1);
    e.dispose();
  });

  describe("instant plans (planning/speed/README.md §6)", () => {
    it("asks for one with the start, shows the first plan, settles with the solver's when it wins", async () => {
      const e = createEngine();
      const firsts: unknown[] = [];
      const start = { ids: ["a"], dates: ["2026-12-07"], hours: { "a|2026-12-07": 1 } };
      const p = e.run(req(1), { instant: true, start, onFirst: (s) => firsts.push(s) });
      const w = FakeWorker.all[0];
      expect(w.sent[1]).toMatchObject({ id: w.jobs[0], instant: true, start });
      w.first(w.jobs[0], "heuristic");
      expect(firsts).toEqual([{ status: "ok", solverStatus: "Instant", tag: "heuristic" }]);
      w.final(w.jobs[0], "mip");
      expect(await p).toMatchObject({ tag: "mip" });
      // the final plan is what the cache answers
      expect(e.cached(req(1))).toMatchObject({ tag: "mip" });
      e.dispose();
    });

    it("keep: settles with the first plan, the same object", async () => {
      const e = createEngine();
      let first: unknown = null;
      const p = e.run(req(1), { instant: true, onFirst: (s) => (first = s) });
      const w = FakeWorker.all[0];
      w.first(w.jobs[0], "heuristic");
      w.final(w.jobs[0]);
      expect(await p).toBe(first);
      e.dispose();
    });

    it("an edit while it refines stops that worker at once; the spare plans the edit", async () => {
      const e = createEngine({ killAfterMs: 400 });
      const p1 = e.run(req(1), { instant: true });
      const w = FakeWorker.all[0];
      w.first(w.jobs[0], "heuristic");
      await vi.advanceTimersByTimeAsync(1000); // a spare is warm
      const spare = FakeWorker.all[1];
      // a quick edit (well under killAfterMs since the job started is not what decides: it's refining)
      void e.run(req(2), { instant: true }).catch(() => {});
      await expect(p1).rejects.toThrow("cancelled");
      expect(w.dead).toBe(true);
      expect(spare.jobs).toHaveLength(1);
      e.dispose();
    });
  });
});
