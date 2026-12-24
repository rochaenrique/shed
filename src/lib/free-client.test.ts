import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFreeChecker } from "./free-client";
import { type FreeAsk } from "@/logic/host";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  ids: number[] = [];
  dead = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: { id: number }) {
    this.ids.push(m.id);
  }
  terminate() {
    this.dead = true;
  }
  answer(m: object) {
    this.onmessage?.({ data: m } as MessageEvent);
  }
}
const ask = {} as FreeAsk;
const answer = { today: 1, by: {}, off: [] };

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

it("starts a worker at the first question, and keeps it for the next", async () => {
  const c = createFreeChecker();
  expect(FakeWorker.all).toHaveLength(0);
  for (let i = 0; i < 2; i++) {
    const p = c.run(ask);
    const w = FakeWorker.all[0];
    w.answer({ id: w.ids.at(-1), free: answer });
    expect(await p).toBe(answer);
  }
  expect(FakeWorker.all).toHaveLength(1);
});

it("a newer question stops the one running; an answer to an old one is dropped", async () => {
  const c = createFreeChecker();
  const old = c.run(ask).catch((e: Error) => e.message);
  const next = c.run(ask);
  expect(await old).toBe("cancelled");
  const [a, b] = FakeWorker.all;
  expect(a.dead).toBe(true);
  a.answer({ id: b.ids[0], free: null });
  b.answer({ id: b.ids[0], free: answer });
  expect(await next).toBe(answer);
});

it("an error is passed on, and the next question still works", async () => {
  const c = createFreeChecker();
  const p = c.run(ask);
  const w = FakeWorker.all[0];
  w.answer({ id: w.ids[0], error: "no solver" });
  await expect(p).rejects.toThrow("no solver");
  const q = c.run(ask);
  w.answer({ id: w.ids[1], free: null });
  expect(await q).toBeNull();
  c.dispose();
  expect(w.dead).toBe(true);
});
