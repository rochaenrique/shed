import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaver } from "./save-now";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the saver", () => {
  it("saves the latest once, after the pause", async () => {
    const save = vi.fn(async () => {});
    const s = createSaver<number>(save);
    s.change(1);
    s.change(2);
    await vi.advanceTimersByTimeAsync(299);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save.mock.calls).toEqual([[2]]);
  });

  it("flush saves at once and not again after the pause; with nothing waiting it does nothing", async () => {
    const save = vi.fn(async () => {});
    const s = createSaver<number>(save);
    await s.flush();
    s.change(1);
    const done = s.flush();
    expect(save.mock.calls).toEqual([[1]]);
    await done;
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush waits for a save already running, and the later one comes after it", async () => {
    const ends: (() => void)[] = [];
    const wrote: number[] = [];
    const s = createSaver<number>((v) => new Promise<void>((ok) => ends.push(() => (wrote.push(v), ok()))));
    s.change(1);
    await vi.advanceTimersByTimeAsync(300);
    s.change(2);
    let done = false;
    void s.flush().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(1);
    ends[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    ends[1]();
    await vi.advanceTimersByTimeAsync(0);
    expect([done, wrote]).toEqual([true, [1, 2]]);
  });

  it("goes on after a save that failed", async () => {
    const save = vi.fn(async (v: number) => {
      if (v === 1) throw new Error("disk full");
    });
    const s = createSaver<number>(save);
    s.change(1);
    await s.flush();
    s.change(2);
    await s.flush();
    expect(save.mock.calls).toEqual([[1], [2]]);
  });
});
