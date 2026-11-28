import { runHighs, type LPSolver } from "./solver";

/** HiGHS in-process (Node: tests, scripts). Browser code uses the worker adapter instead. */
export function createNodeSolver(): LPSolver {
  let instance: Promise<Parameters<typeof runHighs>[0]> | null = null;
  return {
    name: "highs-node",
    async solve(lp, options) {
      instance ??= (await import("highs")).default() as unknown as Promise<Parameters<typeof runHighs>[0]>;
      return runHighs(await instance, lp, options);
    },
  };
}
