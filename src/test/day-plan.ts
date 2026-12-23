import { dailyExample, remindersExample, routinesExample } from "@/core/examples";
import { createTree } from "@/core/history";
import type { LogEntry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import type { PlanInput } from "@/core/schema";

const MONDAY = "2026-12-07";

/** A plan with one of everything a command acts on: a group and its parts, a repeating task, waits-for, a set block, reminders, events that make tasks, a marker, an inbox and a backlog. */
export function dayPlan(): PlanInput {
  const [day, dates, weeks] = [dailyExample(MONDAY), remindersExample(MONDAY), routinesExample(MONDAY)];
  return {
    ...day,
    name: "Test days",
    horizon: { start: MONDAY, end: "2026-12-20" },
    events: [...day.events, weeks.events[0]],
    markers: [dates.markers[0]],
    reminders: [dates.reminders[0]],
    work: [
      ...day.work,
      { id: "letters", parent: "admin", name: "Send the letters", color: "#fbbf24", after: ["taxes"], demand: { kind: "fixed", hours: 1 } },
      { id: "plants", name: "Water the plants", color: "#a3e635", repeat: { every: 3 }, demand: { kind: "fixed", hours: 0.5 } },
      ...dates.work.filter((w) => w.id === "cal"),
    ],
  };
}

const at = Date.parse("2026-12-08T18:00:00Z");
/** A plan accepted on Monday: of Tuesday, one task was done and the other wasn't. */
const log: LogEntry[] = [
  { id: "log-0", at: at - 86_400_000, kind: "accept", from: MONDAY, to: "2026-12-20", alloc: [{ workId: "proposal", date: "2026-12-08", hours: 1 }, { workId: "reviews", date: "2026-12-08", hours: 1.5 }] },
  { id: "log-1", at, kind: "checkin", workId: "proposal", date: "2026-12-08", hours: 1, block: "day", outcome: "done" },
];

export const dayFile = (): PlanFile => ({ tree: { ...createTree(dayPlan(), at), planId: "test-days" }, log });
