import { refOf, refText } from "@/core/date-ref";
import { fixedBlocksOf } from "@/core/fixed";
import { viewLog, type LogEntry } from "@/core/log";
import { isProject, projectOf } from "@/core/projects";
import type { Schedule } from "@/core/schedule";
import type { Lock, PlanInput, Work } from "@/core/schema";
import { isTimed } from "@/core/set-time";
import { plannedBlocks, type PlannedBlock } from "@/core/task-rows";
import { ancestors, inherited, type Inheritable } from "@/core/work";

/** What a task is in the plan, looked up the same way from its row in Tasks and from its panel. `isGroup` (task-edits.ts): whether it has parts. */

/** The project a task is in (itself, for a project or a loose task). */
export const projectOfTask = (work: Work[], id: string): Work | undefined => projectOf(work, id);
/** Every project of the plan, in its order. */
export const projectsOf = (work: Work[]) => work.filter((w) => isProject(work, w));
/** The groups a task is in, the nearest first and its project last. */
export const groupsOf = (work: Work[], id: string) => ancestors(work, id);
/** Whether a group it is in repeats, and so the task with it. */
export const inRepeatingGroup = (work: Work[], id: string) => ancestors(work, id).some((a) => a.repeat);
/** What it gets from the groups it is in where it says nothing itself: dates, priority, session rules. */
export const fromGroups = (work: Work[], id: string): Inheritable => inherited(work, id, true);
/** "the day before Exam": what its deadline or start follows, or null for a plain date. */
export function followsText(inputs: PlanInput, w: Work, field: "deadline" | "start"): string | null {
  const ref = refOf(w, field);
  return ref ? refText(ref, inputs) : null;
}

/** Its planned blocks (a group's: its parts') from a day on, in time order, without the done ones. */
export const blocksFrom = (sched: Schedule | null, work: Work[], id: string, from: string): PlannedBlock[] => plannedBlocks(sched, work, id, from);
/** Its blocks held at a day (and time), soonest first; 0h holds are bookkeeping and left out. */
export const fixedBlocks = (locks: Lock[], id: string): Lock[] => fixedBlocksOf(locks, id);
/** The time logged on it, each with its day. */
export const loggedOn = (log: LogEntry[], id: string) => viewLog(log).actuals.filter((a) => a.workId === id);
/** It happens at a set time that is still to be picked (its day or its time is missing). */
export const timeToPick = (w: Work) => !!w.setTime && !isTimed(w);
