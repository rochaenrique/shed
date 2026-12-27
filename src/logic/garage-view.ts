import { todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createListeners } from "./device";
import { pomodoroRun } from "./pomodoro";
import { animatedNow, dayKey, shownDay, shownOf, stepSeen, type Now } from "./progress-animation";
import { progressInFocus, progressInPomodoro, type Switch } from "./switches";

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
  return { inputs, sched, log, run: pomodoroRun(), today: todayISO(d), minute: d.getHours() * 60 + d.getMinutes(), now: t };
}

const ASKED: Record<string, GarageAsk | undefined> = { "garage-walk": "walk", "garage-story": "story", "garage-replay": "replay" };
/** `garage-open`, `-walk`, `-story`, `-replay`: on the given or selected task's project, else the one already open, else the List day's, else the one worked on now. */
export function runGarage(id: string, { now, target, given, say }: { now: Now; target: string | null; given: boolean; say?: (text: string) => void }) {
  const own = target ? shownOf(now, target)?.project : null;
  const project = given ? own : (view?.project ?? own ?? (shownDay(now, now.today) ? dayKey(now.today) : animatedNow(now, stepSeen)));
  if (!project) return say?.(given ? "That project has no progress animation. Pick one in its panel." : "No project has a progress animation yet. Pick one in a project's panel.");
  openGarageView(project, ASKED[id]);
}
