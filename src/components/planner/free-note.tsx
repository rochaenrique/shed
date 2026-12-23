import { addDays, formatShort, type ISODate } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { isExamCategory } from "@/core/project-link";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { freeHours, tightDate } from "@/core/today";

/**
 * The status bar's room left: the hours no task has, from today to the plan's end (`freeTo`: four weeks of a rolling
 * one). When a deadline is tight, the room before it comes first and the rest is "after".
 */
export function FreeNote({ inputs, sched, today, freeTo, onClick }: { inputs: PlanInput; sched: Schedule; today: ISODate; freeTo?: ISODate; onClick: () => void }) {
  const free = freeHours(sched, today, freeTo);
  const tight = tightDate(sched, today);
  const end = formatShort(freeTo ?? sched.days.at(-1)?.date ?? today);
  const within = freeTo ? " in 4 weeks" : "";
  let text = `${fmtH(free)} free${within}`;
  let title = `Hours available from today to ${end} that no task has: room for what was missed, or for more. Opens Review.`;
  if (tight) {
    const next = addDays(tight.date, 1);
    // work for an exam is due the day before: name the exam's day
    const exam = !tight.time && (inputs.markers.some((m) => m.kind === "exam" && m.date === next) || !!sched.days.find((d) => d.date === next)?.events.some((e) => isExamCategory(e.category)));
    const when = exam ? `before ${formatShort(next)}` : tight.date === today ? (tight.time ? `by ${tight.time} today` : "by today") : `by ${withTime(formatShort(tight.date), tight.time)}`;
    const after = free - tight.room;
    text = `${fmtH(tight.room)} free ${when}${after >= 0.25 ? ` · ${fmtH(after)} after${within}` : ""}`;
    title = `At most ${fmtH(tight.room)} more work due ${when} would fit; ${fmtH(free)} free in all to ${end}. Opens Review.`;
  }
  return (
    <button type="button" data-testid="free" onClick={onClick} title={title} className={`${tight ? "text-amber-200/90 hover:text-amber-100" : "text-emerald-300/90 hover:text-emerald-200"} tabular-nums`}>
      {text}
    </button>
  );
}
