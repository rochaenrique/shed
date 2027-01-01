import { overText, sureShort } from "@/core/overcommit";
import type { Schedule } from "@/core/schedule";

/** What is wrong with the plan, as its banner shows it: too much work for the time, with what it stands for folded under it, then the rest. */
export function planIssues(sched: Schedule | null, solveError: string | null) {
  const all = [...(solveError ? [{ severity: "error" as const, message: `Could not schedule: ${solveError}` }] : []), ...(sched?.issues ?? [])];
  const oc = sched?.overcommit ?? null;
  const sure = sureShort(oc) > 0;
  return {
    oc,
    /** surely too much, not only what an unfinished plan left out: then nothing is said of which tasks are short */
    sure,
    /** what the banner and the bottom line say of it */
    text: oc ? overText(oc) : null,
    folded: sure ? all.filter((i) => "folded" in i && i.folded) : [],
    issues: oc ? all.filter((i) => !("folded" in i && i.folded)) : all,
  };
}
