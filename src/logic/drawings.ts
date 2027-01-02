import { CAR_STEPS } from "./car-steps";
import { createListeners, kept, onChangedOutside } from "./device";

/**
 * The pictures a project's or a day's progress can have (DESIGN.md §8.11): the car in its garage, and the drawings of lib/drawings. What each tells, in
 * words, and which one the day has.
 */
export type AnimationId = "car" | "man" | "moon" | "sundial" | "samauma" | "fig";
export interface Animation {
  id: AnimationId;
  name: string;
  /** with its article, in the middle of a sentence */
  the: string;
  about: string;
  /** what has just come, and at how many percent of the hours. The ending isn't among them */
  steps: readonly { name: string; at: number }[];
  /** the ending, which waits for the project to be marked done: "The car drives away" */
  ends: string;
}

export const ANIMATIONS: readonly Animation[] = [
  { id: "car", name: "Car", the: "the car", about: "A mechanic puts a car back together. It drives away at the end.", steps: CAR_STEPS, ends: "The car drives away" },
  {
    id: "man",
    name: "Man in the clock",
    the: "the man in the clock",
    about: "A jointed figure goes round his circle with the time, and where his hand has passed, the page turns into a working clock.",
    steps: [
      { name: "He stands in his circle", at: 0 },
      { name: "The first wheel, in pen", at: 12 },
      { name: "The first wheel is in", at: 22 },
      { name: "The clay wheel comes in", at: 30 },
      { name: "The balance beats", at: 42 },
      { name: "The right half is done", at: 50 },
      { name: "The mainspring is in", at: 70 },
      { name: "The last big wheel is in", at: 85 },
    ],
    ends: "His hand is at twelve, and the whole clock lights up",
  },
  {
    id: "moon",
    name: "Moon over the lake",
    the: "the moon over the lake",
    about: "A moon over a lake that wanes as the time goes, and someone in a boat who has a night of their own. Its light is what is left.",
    steps: [
      { name: "The full moon", at: 0 },
      { name: "The boat has crossed the light", at: 13 },
      { name: "Fishing", at: 25 },
      { name: "Looking into the water", at: 39 },
      { name: "Half a moon", at: 50 },
      { name: "The boat goes into the mist", at: 65 },
      { name: "A thin crescent", at: 75 },
      { name: "The boat comes out of the mist", at: 81 },
      { name: "A hair of light", at: 92 },
    ],
    ends: "The moon is dark under the Milky Way",
  },
  {
    id: "sundial",
    name: "Sundial",
    the: "the sundial",
    about: "A carved stone dial on a cliff by the sea: the shadow goes round, the hours gone turn to gold, and a grey morning becomes a red evening.",
    steps: [
      { name: "The shadow is on six", at: 0 },
      { name: "The first hour in gold", at: 10 },
      { name: "A quarter in gold", at: 25 },
      { name: "The sky grows bright", at: 40 },
      { name: "Noon", at: 50 },
      { name: "The sun between the clouds", at: 65 },
      { name: "The cliffs turn red", at: 75 },
      { name: "A long shadow", at: 90 },
    ],
    ends: "All the hours are gold in the last sun",
  },
  {
    id: "samauma",
    name: "Samaúma",
    the: "the samaúma",
    about: "The tall tree of the flooded forest grows over one day, with a flat crown and walls of roots that rise out of the water.",
    steps: [
      { name: "A seedling before dawn", at: 0 },
      { name: "The first root", at: 12 },
      { name: "It stands on its roots", at: 30 },
      { name: "The egret has come", at: 40 },
      { name: "The crown fills out", at: 50 },
      { name: "Lianas hang down", at: 62 },
      { name: "The crown closes, the lilies open", at: 75 },
      { name: "The first pods open", at: 85 },
      { name: "The caiman's eyes", at: 93 },
    ],
    ends: "The pods are white under the stars",
  },
  {
    id: "fig",
    name: "Fig",
    the: "the fig",
    about: "A fig tree grows in the Atlantic forest and lets roots down until they become its trunk.",
    steps: [
      { name: "The first two leaves", at: 0 },
      { name: "A seedling with large leaves", at: 10 },
      { name: "The first limb", at: 25 },
      { name: "Roots come down the trunk", at: 40 },
      { name: "The crown opens", at: 50 },
      { name: "The toucan comes", at: 66 },
      { name: "Hanging roots and figs", at: 75 },
      { name: "The roots are one trunk", at: 90 },
    ],
    ends: "The crown is full, under the stars",
  },
];
const byId = new Map(ANIMATIONS.map((a) => [a.id, a]));
export const animationNamed = (id: AnimationId): Animation => byId.get(id)!;
/** A word from a plan or the device: null when this app doesn't know it (a newer app's). */
export const knownAnimation = (id: string | null | undefined): AnimationId | null => byId.get(id as AnimationId)?.id ?? null;

/** The step after the last: the ending. */
export const endOf = (id: AnimationId) => animationNamed(id).steps.length;
/** The step a project or a day is at. */
export function stepAt(id: AnimationId, percent: number, done: boolean): number {
  const { steps } = animationNamed(id);
  if (done) return steps.length;
  let step = 0;
  while (step + 1 < steps.length && percent >= steps[step + 1].at) step++;
  return step;
}

/** A number that is always the same for the same text, and far apart for texts that are nearly the same. */
export function numberOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** One at random, never the one it has. `dice`: 0 to 1. */
export function randomAnimation(but: AnimationId | null, dice: number): AnimationId {
  const from = ANIMATIONS.filter((a) => a.id !== but);
  return from[Math.min(from.length - 1, Math.floor(dice * from.length))].id;
}

// ───────────────────────── the day's ─────────────────────────

/** All of them in an order that changes each time round, so that days in a row never have the same. */
function round(n: number): AnimationId[] {
  const ids = ANIMATIONS.map((a) => a.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = numberOf(`${n} ${i}`) % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}
/** "A different one each day": by the date, so it stays the same all day and on every device. */
export function animationByDate(date: string): AnimationId {
  const day = Math.floor(Date.parse(date) / 86_400_000);
  const n = Math.floor(day / ANIMATIONS.length);
  const now = round(n);
  const before = round(n - 1).at(-1);
  if (now[0] === before) [now[0], now[1]] = [now[1], now[0]];
  return now[day % ANIMATIONS.length];
}

export const EACH_DAY = "random";
export type DayChoice = AnimationId | typeof EACH_DAY;
/** The day's picture, on this device: one of them, or a different one each day. */
const KEY = "shed.progressDay";
const { subscribe, changed } = createListeners();
export function dayChoice(): DayChoice {
  try {
    const x = kept.get(KEY);
    return x === EACH_DAY ? x : (knownAnimation(x) ?? "car");
  } catch {
    return "car";
  }
}
export function chooseForDays(to: DayChoice) {
  try {
    kept.set(KEY, to);
  } catch {
    // no storage: it stays the car
  }
  changed();
}
export function onDayChoice(l: () => void): () => void {
  const stop = subscribe(l);
  const stopOutside = onChangedOutside((k) => (k === null || k === KEY) && l());
  return () => {
    stop();
    stopOutside();
  };
}
export const dayAnimation = (date: string, choice: DayChoice): AnimationId => (choice === EACH_DAY ? animationByDate(date) : choice);
