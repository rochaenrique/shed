import { createListeners, kept } from "./device";

/**
 * Review "by area": whether hours on repeating tasks and on what events make are counted in their area, or said
 * apart (the default). Kept on this device; the switch in Review and the palette's command are the same setting.
 */
const KEY = "shed-review-together";
const { subscribe, changed } = createListeners();
export const onReviewTogetherChange = subscribe;
export const reviewTogether = () => kept.get(KEY) === "1";

export function toggleReviewTogether() {
  if (reviewTogether()) kept.remove(KEY);
  else kept.set(KEY, "1");
  changed();
}
