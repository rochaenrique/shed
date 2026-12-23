import { useEffect, useState } from "react";
import type { ISODate } from "@/core/dates";
import type { FreeCheck } from "@/core/free-check";
import { doneOn, freeAsks, freeTime } from "@/core/free-time";
import { viewLog, type LogEntry } from "@/core/log";
import { planNow, type ReplanRequest } from "@/core/replan";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createFreeChecker, type FreeChecker } from "@/lib/free-client";

/** Edits in a row ask once: the check waits this long after the last plan. */
const WAIT_MS = 500;

/** The solver's word on free time: `fresh` when it is about the plan on screen, else it is the last one's. */
export interface FreeAnswer {
  check: FreeCheck | null;
  fresh: boolean;
}

/** `ready`: the plan on screen is final (nothing solving or refining). */
export function useFreeCheck({ inputs, log, sched, ready, today, planId, coarse }: { inputs: PlanInput | null; log: LogEntry[]; sched: Schedule | null; ready: boolean; today: ISODate; planId?: string; coarse: (p: PlanInput) => ReplanRequest["coarse"] }): FreeAnswer {
  const [got, setGot] = useState<{ check: FreeCheck; sched: Schedule; log: LogEntry[]; today: ISODate; planId?: string } | null>(null);
  const [checker, setChecker] = useState<FreeChecker | null>(null);
  useEffect(() => {
    const c = createFreeChecker();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- made and disposed with the mount
    setChecker(c);
    return () => c.dispose();
  }, []);
  const same = !!got && got.sched === sched && got.log === log && got.today === today;
  useEffect(() => {
    if (!checker || !inputs || !sched || !ready || same || sched.status === "failed" || !sched.days.length) return;
    let live = true;
    const h = setTimeout(() => {
      const t = new Date();
      const minute = t.getHours() * 60 + t.getMinutes();
      const asks = freeAsks(freeTime(inputs, sched, doneOn(viewLog(log).actuals, today), { date: today, minute }));
      const far = coarse(inputs);
      checker
        .run({
          req: { inputs, log, now: planNow(today, minute), ...(far && { coarse: far }) },
          plan: { days: sched.days.map((d) => ({ date: d.date })), buckets: sched.buckets.map((b) => ({ id: b.id })), alloc: sched.alloc },
          today,
          asks,
        })
        .then((check) => live && check && setGot({ check, sched, log, today, planId }))
        .catch((e: Error) => {
          // the estimate stays, and says it is one
          if (e.message !== "cancelled") console.warn("shed: free time couldn't be checked", e.message);
        });
    }, WAIT_MS);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [checker, inputs, log, sched, ready, same, today, planId, coarse]);
  return got && got.planId === planId && got.today === today ? { check: got.check, fresh: same } : { check: null, fresh: false };
}
