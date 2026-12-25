import { createListeners } from "./device";

/** More settings of the task panel stays as you last left it, for every task (one Selection, 13 Dec 2026). */
let more = false;
const { subscribe, changed } = createListeners();
export const onMoreSettings = subscribe;
export const moreSettings = () => more;
/** Unfold (or fold) it in the panel open now or next: "Open the task's details" (task-details). */
export function setMoreSettings(open: boolean) {
  if (more === open) return;
  more = open;
  changed();
}
