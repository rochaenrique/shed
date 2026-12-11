import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { ReplanRequest } from "@/core/replan";
import { createEngine } from "./engine-client";

// a stand-in for the planner's worker: records what it's asked, answers only when told to
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  jobs: number[] = [];
  dead = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: { id?: number }) {
    if (m.id !== undefined) this.jobs.push(m.id);
  }
  terminate() {
    this.dead = true;
  }
  answer(id: number) {
    this.onmessage?.({ data: { id, sched: { status: "ok" } } } as MessageEvent);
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
});
