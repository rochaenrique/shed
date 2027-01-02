import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDrawing, partOf, type DrawingEvents, type DrawingTold } from "./client";
import type { ToDrawing } from "./messages";

class FakeWorker {
  static all: FakeWorker[] = [];
  said: ToDrawing[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  ended = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: ToDrawing) {
    this.said.push(m);
  }
  terminate() {
    this.ended = true;
  }
  last = <T extends ToDrawing["type"]>(type: T) => this.said.filter((m) => m.type === type).at(-1) as Extract<ToDrawing, { type: T }> | undefined;
}
const events = () => ({ drawn: vi.fn(), played: vi.fn(), cursor: vi.fn(), replaying: vi.fn(), failed: vi.fn() }) satisfies DrawingEvents;
const canvas = () => ({ transferControlToOffscreen: () => ({}) }) as unknown as HTMLCanvasElement;
const told = (more: Partial<DrawingTold> = {}): DrawingTold => ({ project: "p", scene: "fig", colour: "#60a5fa", seed: 1, percent: 40, done: false, working: false, ...more });
let focused = true;
function shown(more: Partial<DrawingTold> = {}, place: "project" | "focus" = "project") {
  const on = events();
  const h = openDrawing(canvas(), place, on);
  h.see(true);
  h.tell(told(more));
  h.size(300);
  return { on, h, w: FakeWorker.all.at(-1)! };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  FakeWorker.all = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a drawing in the page", () => {
  it("moves for a while and then stands still, and goes on while the timer runs", () => {
    const { h, w } = shown();
    expect(w.last("pace")!.fps).toBeGreaterThan(0);
    vi.advanceTimersByTime(20_000);
    expect(w.last("pace")!.fps).toBe(0);
    h.touch({ do: "move", x: 1, y: 1, kind: "mouse", time: 0 });
    expect(w.last("pace")!.fps).toBeGreaterThan(0);
    vi.advanceTimersByTime(20_000);
    expect(w.last("pace")!.fps).toBe(0);
    h.tell(told({ working: true }));
    expect(w.last("pace")!.fps).toBe(20);
    // behind other windows it stands still
    focused = false;
    window.dispatchEvent(new Event("blur"));
    expect(w.last("pace")!.fps).toBe(0);
    h.close();
  });
  it("is one at a time in the whole app", () => {
    const a = shown({}, "focus");
    const b = shown({ project: "q" });
    expect(a.w.last("pace")!.fps).toBe(0);
    expect(b.w.last("pace")!.fps).toBeGreaterThan(0);
    b.h.close();
    expect(a.w.last("pace")!.fps).toBeGreaterThan(0);
    a.h.close();
  });
  it("plays what was logged from where it was, and says when it has", () => {
    const { h, w, on } = shown({ from: 10 });
    const to = w.last("to")!;
    expect([to.from, to.progress]).toEqual([partOf(10, false), partOf(40, false)]);
    expect(to.over).toBeGreaterThan(1000);
    w.onmessage!({ data: { type: "arrived", progress: to.progress } });
    expect(on.played).toHaveBeenCalledWith("p");
    h.close();
  });
  it("keeps the ending for the project marked done", () => {
    expect(partOf(100, false)).toBeLessThan(1);
    expect(partOf(100, true)).toBe(1);
  });
  it("says nothing any more once it is closed, as one ended while it loads would", () => {
    const { h, w, on } = shown();
    h.close();
    expect(w.ended).toBe(true);
    w.onerror!({ message: "importScripts failed" });
    expect(on.failed).not.toHaveBeenCalled();
  });
});
