import { afterEach, beforeEach, vi } from "vitest";
import * as cases from "@/test/session-cases";
import type { Clock } from "./host";
import { createSession } from "./session";

// the session alone: no page, no React (test/session-cases.ts)
const clock: Clock = {
  after: (ms, f) => ((h) => () => clearTimeout(h))(setTimeout(f, ms)),
  every: (ms, f) => ((h) => () => clearInterval(h))(setInterval(f, ms)),
  idle: (f) => clock.after(50, () => f(() => true)),
};
const turn = () => vi.advanceTimersByTimeAsync(0);
let stop = () => {};
let leave = () => {};

beforeEach(() =>
  cases.newDay({
    open() {
      const session = createSession({
        storage: cases.storage,
        engine: cases.engine,
        freeChecker: cases.freeChecker,
        clock,
        // a moment after the last change, or on leaving
        saver(save, settle) {
          let waiting: Parameters<typeof save>[0] | null = null;
          let still = () => {};
          const now = () => {
            settle();
            still();
            if (waiting) void save(waiting);
            waiting = null;
          };
          leave = now;
          return { change: (f) => ((waiting = f), still(), (still = clock.after(300, now))), stop: now };
        },
        solve: () => undefined,
      });
      stop = session.start();
      return {
        get current() {
          return { ...session.view(), ...session };
        },
      };
    },
    async act(f) {
      await f();
      await turn();
    },
    leave: () => leave(),
  }),
);
afterEach(() => {
  stop();
  vi.useRealTimers();
});

cases.sessionPromises();
