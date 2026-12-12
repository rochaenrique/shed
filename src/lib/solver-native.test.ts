import { describe, expect, it, vi } from "vitest";
import { highsOptions, type LPResult, type LPSolver } from "@/core/solver";
import { nativeRelay, withFallback, type NativeAsk } from "./solver-native";

const result = (objective: number): LPResult => ({ status: "Optimal", objective, values: { x: objective } });
const fixed = (name: string, objective: number): LPSolver => ({ name, solve: vi.fn(async () => result(objective)) });
const broken = (name: string): LPSolver => ({
  name,
  solve: vi.fn(async () => {
    throw new Error("not built in");
  }),
});

describe("the native solver's relay", () => {
  it("asks with the same HiGHS options as WASM, and answers each solve by its id", async () => {
    const asked: NativeAsk[] = [];
    const relay = nativeRelay((m) => asked.push(m));
    const a = relay.solver("highs").solve("lp a", { mipAbsGap: 45 });
    const b = relay.solver("shed").solve("lp b");
    expect(asked.map((m) => [m.native.lp, m.native.engine])).toEqual([
      ["lp a", "highs"],
      ["lp b", "shed"],
    ]);
    expect(asked[0].native.options).toEqual(highsOptions({ mipAbsGap: 45 }));
    // answers can come in any order
    relay.receive({ rid: asked[1].native.rid, result: result(2) });
    relay.receive({ rid: asked[0].native.rid, error: "HiGHS couldn't read the model" });
    await expect(b).resolves.toEqual(result(2));
    await expect(a).rejects.toThrow("couldn't read");
    // a late or repeated answer is ignored
    relay.receive({ rid: asked[1].native.rid, result: result(3) });
  });
});

describe("a solver with a fallback", () => {
  it("uses the first while it works", async () => {
    const s = withFallback(fixed("native", 1), fixed("wasm", 2));
    expect(await s.solve("lp")).toEqual(result(1));
    expect(s.name).toBe("native");
    expect(s.failed).toBe(false);
  });

  it("redoes a failed solve with the second, and stays with it", async () => {
    const native = broken("native");
    const wasm = fixed("wasm", 2);
    const told = vi.fn();
    const s = withFallback(native, wasm, told);
    expect(await s.solve("lp 1")).toEqual(result(2));
    expect(await s.solve("lp 2")).toEqual(result(2));
    expect(native.solve).toHaveBeenCalledTimes(1);
    expect(wasm.solve).toHaveBeenCalledTimes(2);
    expect(told).toHaveBeenCalledOnce();
    expect(s.name).toBe("wasm");
  });
});
