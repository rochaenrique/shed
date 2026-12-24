import type { ISODate } from "@/core/dates";
import type { FreeCheck } from "@/core/free-check";
import { doneOn, freeAsks, freeTime } from "@/core/free-time";
import { viewLog, type LogEntry } from "@/core/log";
import { planNow, type ReplanRequest } from "@/core/replan";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { Clock, FreeChecker } from "./host";

/** Edits in a row ask once: the check waits this long after the last plan. */
const WAIT_MS = 500;

/** The solver's word on free time: `fresh` when it is about the plan on screen, else it is the last one's. */
export interface FreeAnswer {
  check: FreeCheck | null;
  fresh: boolean;
}

/** What is on screen. `ready`: the plan is final (nothing solving or refining). */
export interface FreeOf {
  inputs: PlanInput | null;
  log: LogEntry[];
  sched: Schedule | null;
  ready: boolean;
  today: ISODate;
  planId?: string;
}

type Got = { check: FreeCheck; sched: Schedule; log: LogEntry[]; today: ISODate; planId?: string };

/** Keeps asking the solver about the free time of the plan on screen: `look` after each change, `changed` when an answer is in. */
export function createFreeWatch({ clock, coarse, changed }: { clock: Clock; coarse: (p: PlanInput) => ReplanRequest["coarse"]; changed: () => void }) {
  let got: Got | null = null;
  let checker: FreeChecker | null = null;
  let seen: (FreeOf & { same: boolean }) | null = null;
  let stopAsking = () => {};
  const isSame = (o: FreeOf) => !!got && got.sched === o.sched && got.log === o.log && got.today === o.today;

  return {
    start(c: FreeChecker) {
      checker = c;
    },
    stop() {
      stopAsking();
      stopAsking = () => {};
      seen = null;
      checker?.dispose();
      checker = null;
    },
    answer: (o: FreeOf): FreeAnswer => (got && got.planId === o.planId && got.today === o.today ? { check: got.check, fresh: isSame(o) } : { check: null, fresh: false }),
    look(o: FreeOf) {
      if (!checker) return;
      const same = isSame(o);
      if (seen && seen.inputs === o.inputs && seen.log === o.log && seen.sched === o.sched && seen.ready === o.ready && seen.same === same && seen.today === o.today && seen.planId === o.planId) return;
      stopAsking();
      stopAsking = () => {};
      seen = { ...o, same };
      const { inputs, log, sched, ready, today, planId } = o;
      if (!inputs || !sched || !ready || same || sched.status === "failed" || !sched.days.length) return;
      const ask = checker;
      let live = true;
      const stopWaiting = clock.after(WAIT_MS, () => {
        const t = new Date();
        const minute = t.getHours() * 60 + t.getMinutes();
        const asks = freeAsks(freeTime(inputs, sched, doneOn(viewLog(log).actuals, today), { date: today, minute }));
        const far = coarse(inputs);
        ask
          .run({
            req: { inputs, log, now: planNow(today, minute), ...(far && { coarse: far }) },
            plan: { days: sched.days.map((d) => ({ date: d.date })), buckets: sched.buckets.map((b) => ({ id: b.id })), alloc: sched.alloc },
            today,
            asks,
          })
          .then((check) => {
            if (!live || !check) return;
            got = { check, sched, log, today, planId };
            changed();
          })
          .catch((e: Error) => {
            // the estimate stays, and says it is one
            if (e.message !== "cancelled") console.warn("shed: free time couldn't be checked", e.message);
          });
      });
      stopAsking = () => {
        live = false;
        stopWaiting();
      };
    },
  };
}
