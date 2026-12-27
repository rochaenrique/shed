/**
 * The car's story, as steps: each has a name and the share of the project's hours (in percent) it comes at.
 * The words in the app and the picture (src/lib/garage) both go by this list. The last one, driving away, waits for
 * the project to be marked done.
 */
export const CAR_STEPS = [
  { name: "Bare shell", at: 0 },
  { name: "Engine arrives", at: 15 },
  { name: "Engine in", at: 30 },
  { name: "Panels and wheels", at: 45 },
  { name: "Glass", at: 60 },
  { name: "Up on the lift", at: 75 },
  { name: "Paint and touch-ups", at: 90 },
] as const;

/** The step after the last: the car drives away. */
export const CAR_AWAY = CAR_STEPS.length;

/** Past all the hours, in percent: the car has driven away. */
export const AWAY_AT = 101;

/** The step a project is at. */
export function carStep(percent: number, done: boolean): number {
  if (done) return CAR_AWAY;
  let step = 0;
  while (step + 1 < CAR_STEPS.length && percent >= CAR_STEPS[step + 1].at) step++;
  return step;
}
