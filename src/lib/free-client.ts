import type { CheckedPlan, FreeCheck } from "@/core/free-check";
import type { ISODate } from "@/core/dates";
import type { ReplanRequest } from "@/core/replan";

/** What the check is asked: the request the plan on screen answers, that plan's hours, and the deadlines to ask about. */
export interface FreeAsk {
  req: ReplanRequest;
  plan: CheckedPlan;
  today: ISODate;
  asks: { date: ISODate; time?: string }[];
}

export interface FreeChecker {
  /** the solver's answer; a newer question stops the one running ("cancelled") */
  run(ask: FreeAsk): Promise<FreeCheck | null>;
  dispose(): void;
}

/**
 * Asks the solver about free time (core/free-check.ts) in a worker of its own, so a check never holds up the next
 * edit's plan. It is started at the first question, and stopped with a check nobody waits for any more.
 */
export function createFreeChecker(): FreeChecker {
  let worker: Worker | null = null;
  let seq = 0;
  let job: { id: number; resolve: (c: FreeCheck | null) => void; reject: (e: Error) => void } | null = null;
  const end = (why: string) => {
    worker?.terminate();
    worker = null;
    const j = job;
    job = null;
    j?.reject(new Error(why));
  };
  return {
    run(ask) {
      if (job) end("cancelled");
      if (!worker) {
        const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
        w.onmessage = (e: MessageEvent<{ id: number; free?: FreeCheck | null; error?: string }>) => {
          if (w !== worker || !job || e.data.id !== job.id) return;
          const j = job;
          job = null;
          if (e.data.error !== undefined) j.reject(new Error(e.data.error));
          else j.resolve(e.data.free ?? null);
        };
        w.onerror = (e) => w === worker && end(e.message || "the free time check crashed");
        worker = w;
      }
      const id = ++seq;
      const p = new Promise<FreeCheck | null>((resolve, reject) => (job = { id, resolve, reject }));
      worker.postMessage({ id, free: ask });
      return p;
    },
    dispose: () => end("cancelled"),
  };
}
