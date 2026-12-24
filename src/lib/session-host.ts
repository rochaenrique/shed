import type { PlanFile } from "@/core/plan-file";
import type { Clock, SessionHost } from "@/logic/host";
import "./device";
import { createEngine } from "./engine-client";
import { createFreeChecker } from "./free-client";
import { getPlanStore, inDesktopApp } from "./plan-store";
import { createSaver, saveOnLeave } from "./save-now";

/** What the session (logic/session.ts) runs on in a browser and in the desktop app's window. */
export const sessionHost = (): SessionHost => ({
  // IndexedDB in a browser, files in the desktop app
  storage: getPlanStore,
  // a worker, with caches
  engine: typeof window === "undefined" ? null : createEngine({ eager: true }),
  freeChecker: createFreeChecker,
  clock,
  saver(save, settle) {
    const s = createSaver<PlanFile>(save);
    return { change: s.change, stop: saveOnLeave<PlanFile>({ change: s.change, flush: () => (settle(), s.flush()) }) };
  },
  solve: solveOptions,
});

const clock: Clock = {
  after(ms, f) {
    const h = setTimeout(f, ms);
    return () => clearTimeout(h);
  },
  every(ms, f) {
    const h = setInterval(f, ms);
    return () => clearInterval(h);
  },
  idle(f) {
    if (typeof requestIdleCallback === "function") {
      const h = requestIdleCallback((d) => f(() => d.timeRemaining() > 2));
      return () => cancelIdleCallback(h);
    }
    const h = setTimeout(() => {
      const end = performance.now() + 8;
      f(() => performance.now() < end);
    }, 50);
    return () => clearTimeout(h);
  },
};

/**
 * On a phone (narrow screen) the solver stops sooner and accepts a slightly
 * looser plan (TODO P6): a good plan in a few seconds beats a proven-best one
 * after a long wait. The status says when it stopped early. Not in the desktop app, whose window can be
 * as narrow: its "shed" engine starts from the last plan, and within a relative gap that plan can come
 * straight back, with no time for a new task (planning/warm-start.md, Correctness).
 */
export function solveOptions() {
  if (typeof window === "undefined" || inDesktopApp() || window.innerWidth >= 768) return undefined;
  return { timeLimitSec: 4, mipRelGap: 0.03 };
}
