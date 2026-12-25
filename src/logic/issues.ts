import type { Schedule } from "@/core/schedule";

/** What is wrong with the plan, as its banner shows it: too much work for the time, with what it stands for folded under it, then the rest. */
export function planIssues(sched: Schedule | null, solveError: string | null) {
  const all = [...(solveError ? [{ severity: "error" as const, message: `Could not schedule: ${solveError}` }] : []), ...(sched?.issues ?? [])];
  const oc = sched?.overcommit ?? null;
  return {
    oc,
    folded: oc ? all.filter((i) => "folded" in i && i.folded) : [],
    issues: oc ? all.filter((i) => !("folded" in i && i.folded)) : all,
  };
}
