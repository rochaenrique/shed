/**
 * Tasks made just now with no name yet ("Add a task below"): Esc or Enter on the still empty name takes one back,
 * instead of leaving an unnamed 2h task in the plan. A task that ever had a name is never taken back this way.
 */
const made = new Set<string>();
export const markJustMade = (id: string) => void made.add(id);
/** Whether `id` is one; asking settles it (its naming is over). */
export const takeJustMade = (id: string) => made.delete(id);
