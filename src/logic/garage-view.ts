import { todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { dayGoalText } from "./day-goal";
import { createListeners } from "./device";
import { dayChoice } from "./drawings";
import { pomodoroRun } from "./pomodoro";
import { pickProject, pictureNow, shownOf, type Now } from "./progress-animation";
import { movesOnLog, progressInCorner, progressInFocus, progressInPomodoro, type Switch } from "./switches";

/**
 * A progress animation in the large (DESIGN.md §8.11): which project's is open over the app, and what is asked of its
 * camera and its story. It is no view of the dock (user, 25 Dec 2026), so it isn't kept: a reload closes it.
 */
/** `replay`: play it from the start, or stop that. */
export type GarageAsk = "walk" | "story" | "replay";
export interface GarageView {
  /** its id, or a List day's `dayKey` */
  project: string;
  /** the last thing asked of the picture, by its number: the same can be asked again */
  asked: { what: GarageAsk; n: number } | null;
}
let view: GarageView | null = null;
let asks = 0;
const { subscribe, changed } = createListeners();
export const onGarageView = subscribe;
export const garageView = () => view;
export function openGarageView(project: string, ask?: GarageAsk) {
  view = { project, asked: ask ? { what: ask, n: ++asks } : view?.project === project ? view.asked : null };
  changed();
}
export function closeGarageView() {
  if (!view) return;
  view = null;
  changed();
}

/** The places that show the picture, each with a switch to be without it. */
export const PLACES: Record<"focus" | "pomodoro", { name: string; shows: Switch }> = {
  focus: { name: "Focus", shows: progressInFocus },
  pomodoro: { name: "Pomodoro", shows: progressInPomodoro },
};

/** Now, for progress-animation.ts. */
export function nowFor(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], t = Date.now()): Now {
  const d = new Date(t);
  return { inputs, sched, log, run: pomodoroRun(), today: todayISO(d), minute: d.getHours() * 60 + d.getMinutes(), now: t, onLog: movesOnLog.on(), goal: dayGoalText(), days: dayChoice() };
}

const ASKED: Record<string, GarageAsk | undefined> = { "garage-walk": "walk", "garage-story": "story", "garage-replay": "replay" };
/** `garage-open`, `-walk`, `-story`, `-replay`: on the given or selected task's project, else the one already open, else the one Focus shows. */
export function runGarage(id: string, { now, target, given, say }: { now: Now; target: string | null; given: boolean; say?: (text: string) => void }) {
  const own = target ? shownOf(now, target)?.project : null;
  const project = given ? own : (view?.project ?? own ?? pictureNow(now));
  if (!project) return say?.(given ? "That project has no progress animation. Pick one in its panel." : "Today has no work planned, so there is no progress to show. A project can have an animation too: pick one in its panel.");
  const ask = ASKED[id];
  // only the garage is a place to walk in
  if ((ask === "walk" || ask === "story") && shownOf(now, project)?.animation !== "car") return say?.("Only the car's garage can be walked in.");
  openGarageView(project, ask);
}

/** `animation-show-project`, `-day`: whose picture Focus, Pomodoro and the corner show. `target`: a project's id. */
export function showPictureOf(target: string | null, now: Now, say?: (text: string) => void) {
  if (!target) return pickProject(null);
  const s = shownOf(now, target);
  if (!s) return say?.("That project has no progress animation. Pick one in its panel.");
  pickProject(target);
  say?.(`Focus shows the progress of “${s.name}” instead of the day's.`);
}

// ───────────────────────── in the corner ─────────────────────────

/** The projects and days whose log plays in the corner, one after another: there was no picture of them in sight. */
let corner: string[] = [];
const corners = createListeners();
export const onCorner = corners.subscribe;
export const cornerNow = () => corner[0] ?? null;
export function playInCorner(projects: string[]) {
  const next = [...corner, ...projects.filter((p) => !corner.includes(p))];
  if (next.length === corner.length) return;
  corner = next;
  corners.changed();
}
export function cornerDone(project: string) {
  if (!corner.includes(project)) return;
  corner = corner.filter((p) => p !== project);
  corners.changed();
}
/** The animation is on somewhere: with it off in Focus and in Pomodoro, nothing comes up in a corner either (user, 27 Dec 2026). */
export const cornerWanted = () => movesOnLog.on() && progressInCorner.on() && Object.values(PLACES).some((p) => p.shows.on());
