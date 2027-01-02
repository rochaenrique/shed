import { createListeners } from "./device";

/** "Open the task's details" (task-details) asks the panel open now or next to put the keys on its first setting; it says when it did. */
let asked = false;
const { subscribe, changed } = createListeners();
export const onSettingsAsked = subscribe;
export const settingsAsked = () => asked;
export function setSettingsAsked(to: boolean) {
  if (asked === to) return;
  asked = to;
  changed();
}
