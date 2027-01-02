import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FromDrawing, ToDrawing } from "./messages";
import { play } from "./player";
import type { Scene, SceneOptions } from "./scene";

const options: SceneOptions = { colour: "#60a5fa", style: null, seed: 1, calm: false, size: 300 };
function started(moves = true, unfinished?: () => boolean) {
  const at: number[] = [];
  const frames = { n: 0 };
  const said: FromDrawing[] = [];
  const scene: Scene = { to: (p) => void at.push(p), size() {}, frame: () => (frames.n++, moves), touch: (t) => (t.x < 350 ? "grab" : ""), close() {}, unfinished };
  const port = { postMessage: (m: FromDrawing) => void said.push(m), onmessage: null as ((e: MessageEvent<ToDrawing>) => void) | null };
  play(port, async () => ({ open: () => scene }));
  const tell = (m: ToDrawing) => port.onmessage!({ data: m } as MessageEvent<ToDrawing>);
  tell({ type: "open", scene: "x", canvas: {} as OffscreenCanvas, options, progress: 0.2 });
  return { at, frames, said, tell };
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a drawing's worker", () => {
  it("goes from one progress to another over a while, never back, and says when it is there", async () => {
    const d = started();
    // (what is said before the drawing has come waits for it)
    d.tell({ type: "to", from: 0.2, progress: 0.6, over: 1000 });
    await wait(500);
    const half = d.at.at(-1)!;
    expect(half).toBeGreaterThan(0.25);
    expect(half).toBeLessThan(0.55);
    await wait(700);
    expect(d.at.at(-1)).toBe(0.6);
    expect(d.at.every((x, i) => !i || x >= d.at[i - 1])).toBe(true);
    expect(d.said).toContainEqual({ type: "drawn" });
    expect(d.said.filter((m) => m.type === "arrived")).toEqual([{ type: "arrived", progress: 0.6 }]);
  });
  it("stands still at a pace of 0: it finishes what changed, and then costs nothing", async () => {
    const d = started();
    d.tell({ type: "pace", fps: 0 });
    await wait(2000);
    const was = d.frames.n;
    expect(was).toBeLessThan(40);
    await wait(60_000);
    expect(d.frames.n).toBe(was);
    d.tell({ type: "to", progress: 0.5, over: 4000 });
    await wait(200);
    expect(d.at.at(-1)).toBe(0.5);
    await wait(60_000);
    expect(d.frames.n).toBeLessThan(was + 20);
  });
  it("finishes its picture before it stands still", async () => {
    let left = 50;
    const d = started(true, () => left-- > 0);
    d.tell({ type: "pace", fps: 0 });
    await wait(10_000);
    expect(left).toBeLessThan(0);
    const was = d.frames.n;
    await wait(10_000);
    expect(d.frames.n).toBe(was);
  });
  it("rests when its drawing says nothing moves", async () => {
    const d = started(false);
    await wait(10_000);
    expect(d.frames.n).toBe(1);
  });
  it("says what cursor a place on it has, once", async () => {
    const d = started();
    await wait(100);
    for (const x of [10, 20, 600]) d.tell({ type: "touch", touch: { do: "move", x, y: 1, kind: "mouse", time: 0 } });
    expect(d.said.filter((m) => m.type === "cursor")).toEqual([{ type: "cursor", cursor: "grab" }, { type: "cursor", cursor: "" }]);
  });
  it("says why when it gives up", async () => {
    const port = { postMessage: vi.fn(), onmessage: null as ((e: MessageEvent<ToDrawing>) => void) | null };
    play(port, async () => Promise.reject(new Error("no such drawing")));
    port.onmessage!({ data: { type: "open" } } as MessageEvent<ToDrawing>);
    await wait(10);
    expect(port.postMessage).toHaveBeenCalledWith({ type: "failed", why: "no such drawing" });
  });
});
