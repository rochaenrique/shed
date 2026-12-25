import { hasChildren } from "@/core/work";
import { todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { leaveRisk, makeRoom, riskToday, setKeepHours } from "@/logic/behind";
import { takeCommandTarget } from "@/logic/commands";
import { daysAsUsual, daysOn, makeListDays, makeTimelineDays, setListSort, type ListSort } from "@/logic/list-day";
import type { AskFor } from "@/logic/questions";
import { selectedTask } from "@/logic/selection";
import { listPercents } from "@/logic/switches";
import { pending, runTimer, timerRun } from "@/logic/timer";
import type { Mutator, RecordLog } from "./use-planner";

/** What the commands of List days and the timer need of the planner. */
export interface ListCommandCtx {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  resolve: () => void;
  ask: AskFor;
  /** a line about what happened, or why nothing did */
  say: (text: string) => void;
  /** Today in sight */
  show: () => void;
  /** a command the list itself carries out, in Today */
  today: (id: string) => void;
  /** a task's panel */
  open: (workId: string) => void;
}

export const isListCommand = (id: string) => id === "open-today" || /^(day|timer)-/.test(id);

/**
 * The commands of List days and the timer (`day-*`, `timer-*`), as the desktop's logic/run-command.ts has them: which kind
 * a day is, its hours and the timer are done here; what is about the list itself goes to Today.
 */
export function runListCommand(id: string, c: ListCommandCtx) {
  const { inputs, sched, log, update, record, resolve } = c;
  if (id === "open-today") return c.show();
  const n = new Date();
  const today = todayISO(n);
  if (id.startsWith("timer-")) {
    const given = takeCommandTarget();
    const target = given ?? (/^timer-(toggle|add|start|focus|open)$/.test(id) ? selectedTask() : null);
    const name = (x: string) => sched?.buckets.find((b) => b.id === x)?.name ?? inputs.work.find((w) => w.id === x)?.name ?? "a task";
    return runTimer(id, { inputs, sched, log, record, update, resolve, name, target: target && !hasChildren(inputs.work, target) ? target : null, show: c.show, say: c.say });
  }
  if (id.startsWith("day-sort-")) return setListSort(id.slice(9) as ListSort);
  if (id === "day-percent-on" || id === "day-percent-off") return listPercents.set(id === "day-percent-on");
  if (id === "day-keep-on" || id === "day-keep-off") return update((d) => setKeepHours(d, id === "day-keep-on"));
  const p = { inputs, sched, log, update, resolve, ask: c.ask, today, now: n.getHours() * 60 + n.getMinutes(), onTimer: pending(timerRun(), log, today, n.getTime())?.hours };
  const dates = daysOn(inputs, today);
  if (id === "day-list" || id === "day-hours") return void makeListDays(p, dates);
  if (id === "day-timeline") return makeTimelineDays(p, dates);
  if (id === "day-usual") return daysAsUsual(p, dates);
  if (id.startsWith("day-risk-")) {
    const risk = riskToday(p);
    if (!risk) return c.say("No deadline is at risk today.");
    if (id === "day-risk-leave") return leaveRisk(risk.workId, today);
    if (id === "day-risk-deadline") return c.open(risk.workId.split("@")[0]);
    return void (makeRoom(p, risk) || c.say("Today is too short for that: move the deadline, or other days get more."));
  }
  c.today(id);
}
