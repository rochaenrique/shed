import { createListeners } from "./device";

/**
 * How the Calendar shows the dates: "month" (days) or "week" (one week at clock times). A store outside React,
 * so the palette's commands can set it.
 */
export type DatesShape = "month" | "week";

let shape: DatesShape = "month";
const { subscribe, changed } = createListeners();
export const onDatesShapeChange = subscribe;

export const datesShape = () => shape;
export function setDatesShape(s: DatesShape) {
  if (shape === s) return;
  shape = s;
  changed();
}
