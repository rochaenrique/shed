import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { dayGoalText, settleGoal } from "./day-goal";
import { nowFor } from "./garage-view";
import { takeLogged } from "./logged-here";
import { animationOf, canAnimate, dayKey, pickedNow, playsFrom, reachOf, setPlaysFrom, shownOf, toPlay, type Now } from "./progress-animation";

/**
 * What a log plays (DESIGN.md §8.11): the plan as it was and as it is now, and what is new in the log between them.
 * Work logged here moves the day's story and its project's, from where they were; what is taken back, or comes from
 * another device, only changes where they stand.
 */
export type Here = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[] };

/** Time that was worked, or something finished: a skip, an accepted plan or a removal moves nothing. */
const isWork = (e: LogEntry) => e.kind === "done" || (e.kind === "checkin" && e.outcome !== "skipped" && e.hours > 0);

/** Returns whose picture should be seen now: the picked project's or the day's, and the day's too when this finished it. */
export function sawLog(was: Here | null, here: Here, t = Date.now()): string[] {
  let now = nowFor(here.inputs, here.sched, here.log, t);
  const had = new Set(was?.log.map((e) => e.id));
  const mine = was && was.log !== here.log ? takeLogged(here.log.filter((e) => !had.has(e.id))) : [];
  const worked = mine.some(isWork);
  settleGoal(was, here, { any: mine.length > 0, worked }, now.today, now.minute);
  if (!now.onLog) return [];
  now = { ...now, goal: dayGoalText() };
  // it went back to before what was still to play, or the plan changed under it
  for (const [id, from] of toPlay()) {
    const s = shownOf(now, id);
    if (s && from >= reachOf(s)) setPlaysFrom(id, null);
  }
  if (!was || !worked) return [];
  const before: Now = { ...now, ...was };
  const day = dayKey(now.today);
  const moved: string[] = [];
  for (const id of [day, ...here.inputs.work.filter((w) => animationOf(w) && canAnimate(here.inputs.work, w)).map((w) => w.id)]) {
    const s = shownOf(now, id);
    const from = reachOf(shownOf(before, id));
    if (!s || reachOf(s) <= from) continue;
    setPlaysFrom(id, Math.min(playsFrom(id) ?? from, from));
    moved.push(id);
  }
  const first = pickedNow(now) ?? day;
  const finished = moved.includes(day) && shownOf(now, day)?.done === true;
  return moved.filter((id) => id === first || (id === day && finished)).sort((a) => (a === first ? -1 : 1));
}
