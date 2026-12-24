import type { PlanInput, Work } from "@/core/schema";

/** Edits of a reminder on weekdays, made in its row. One that's no longer there changes nothing. */
function edit(d: PlanInput, id: string, fn: (w: Work) => void) {
  const w = d.work.find((x) => x.id === id);
  if (w) fn(w);
}
export const renameReminder = (d: PlanInput, id: string, name: string) => edit(d, id, (w) => void (w.name = name));
/** The minutes it takes off its days; none: it takes no time. */
export const setReminderMinutes = (d: PlanInput, id: string, minutes: number) => edit(d, id, (w) => void (w.reminder = Math.round(minutes) > 0 ? { minutes: Math.round(minutes) } : {}));
export const setReminderDays = (d: PlanInput, id: string, weekdays: number[]) => edit(d, id, (w) => void (w.repeat = { ...w.repeat!, every: 7, weekdays }));
