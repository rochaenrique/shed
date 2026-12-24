import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, vi } from "vitest";
import * as cases from "@/test/session-cases";

// the session through React, as the planner uses it, with the app's own timers and saving (test/session-cases.ts)
vi.mock("@/lib/engine-client", async (original) => ({ ...(await original<object>()), createEngine: () => cases.engine }));
vi.mock("@/lib/free-client", () => ({ createFreeChecker: cases.freeChecker }));
vi.mock("@/lib/plan-store", async (original) => ({ ...(await original<object>()), getPlanStore: cases.storage }));

let usePlanner: typeof import("./use-planner").usePlanner;
beforeAll(async () => void ({ usePlanner } = await import("./use-planner")), 60_000);
beforeEach(() => cases.newDay({ open: () => renderHook(() => usePlanner()).result, act, leave: () => void window.dispatchEvent(new Event("pagehide")) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

cases.sessionPromises();
