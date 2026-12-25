import type { ISODate } from "@/core/dates";
import type { CheckedPlan, FreeCheck } from "@/core/free-check";
import type { PlanFile } from "@/core/plan-file";
import type { ReplanRequest } from "@/core/replan";
import type { RefineDetail, Schedule, StartPlan } from "@/core/schedule";

/**
 * What the session (session.ts) is given to run on: storage, the engine, timers. The app's are in src/lib, put together
 * by lib/session-host.ts; a test or another UI gives its own.
 */
export interface SessionHost {
  storage(): Promise<PlanStore>;
  /** none while the page is prerendered */
  engine: Engine | null;
  freeChecker(): FreeChecker;
  clock: Clock;
  /** Saves with `save` a moment after a change, and at once when the app goes away, `settle` called first: a change just made counts. */
  saver(save: (f: PlanFile) => Promise<void>, settle: () => void): PlanSaver;
  /** the solver's limits here (a phone stops sooner), read for each plan */
  solve(): ReplanRequest["solve"];
}

/** Timers. Each returns how to stop. */
export interface Clock {
  after(ms: number, f: () => void): () => void;
  every(ms: number, f: () => void): () => void;
  /** when nothing else is going on; `more` says whether there is time left */
  idle(f: (more: () => boolean) => void): () => void;
}

export interface PlanSaver {
  change(f: PlanFile): void;
  /** saves what waits, and saves no more */
  stop(): void;
}

/** Where plans are kept: lib/plan-store.ts. */
export interface PlanStore {
  kind: "browser" | "file";
  /** the last plan, or null on a first run */
  load(): Promise<PlanFile | null>;
  /**
   * Saves. If the file changed outside the app since it was last read or
   * written, the two are merged first and the merged plan is saved and
   * returned (the app takes it); otherwise returns null.
   */
  save(file: PlanFile): Promise<PlanFile | null>;
  /** called with the plan when its file changed outside the app; returns a stop function */
  watch(planId: string, onChange: (file: PlanFile) => void): Promise<() => void>;
  /** the folder the files are in (file store only) */
  where?: string;
}

/** The re-plan engine: lib/engine-client.ts. */
export interface Engine {
  /** the plan for a request seen before (undo, redo, no change), on the spot */
  cached(req: ReplanRequest): Schedule | undefined;
  /** plans it; only the newest request matters: an older one still waiting is rejected with "cancelled" */
  run(req: ReplanRequest, o?: RunOptions): Promise<Schedule>;
  dispose(): void;
  /** the worker's stage timings for the last plan (profiling on), then cleared */
  takeProf(): Record<string, number>;
}
export interface RunOptions {
  /** plan now with the heuristic, refine with the solver behind it */
  instant?: boolean;
  /** the plan on screen, where the heuristic starts */
  start?: StartPlan;
  /** the instant plan, as soon as it's there (not called when the final one comes first) */
  onFirst?: (s: Schedule) => void;
  /** how the refinement went (measuring) */
  onRefined?: (d: RefineDetail) => void;
}

/** What the free time check is asked: the request the plan on screen answers, that plan's hours, and the deadlines to ask about. */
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
