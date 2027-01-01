import { score, ranked } from "@/core/palette";
import { createListeners, onDesktop } from "./device";

/**
 * Every setting there is, in one list (user, 31 Dec 2026): what it's called, more words to find it by, and where it is.
 * The palette finds them here and goes to one; the search of Settings and of Desktop settings narrows them by it. Each
 * is on screen inside a `<Setting id>` (components/planner/setting.tsx): a test goes through both, so neither is without
 * the other.
 */
export interface Setting {
  id: string;
  name: string;
  /** more words it's found by */
  words: string;
  /** its heading there */
  group: string;
  /** the Settings view, or the desktop app's own dialog */
  where: "settings" | "desktop";
  /** Settings has it, and Desktop settings too */
  both?: true;
  /** settings with a place of their own: the command that goes there, which the palette has already */
  go?: string;
}

const HOW = "How it plans";
const DATES = "Dates of the plan";
const DAYS = "Days and names";
const ROUGH = "Approximate";
const SHOWN = "What is shown";
const TIMING = "Timer and pomodoro";
const PICTURES = "Progress animations";
const ELSE = "In places of their own";
const TELL = "Notifications";
const WINDOWS = "Windows";
const ASSISTANTS = "Assistants";
const APP = "The app";

const of = (where: Setting["where"], group: string, list: [id: string, name: string, words: string, more?: Pick<Setting, "both" | "go">][]): Setting[] => list.map(([id, name, words, more]) => ({ id, name, words, group, where, ...more }));

export const SETTINGS: Setting[] = [
  ...of("settings", HOW, [
    ["buffer", "Buffer", "spare time slack unplanned room unexpected margin percent"],
    ["ramp-up", "Ramp-up", "deadline more later strength pace curve"],
    ["review-time", "Review", "revising revise before the deadline extra time days last"],
    ["mixing", "Mixing", "blocks mixed sessions several things a day focus"],
    ["min-session", "Min session", "minimum shortest session block length minutes"],
  ]),
  ...of("settings", DATES, [
    ["plan-start", "Start of the plan", "horizon dates from begin first day"],
    ["plan-end", "End of the plan", "horizon dates until to last day semester extend"],
    ["rolling-end", "Rolling end", "horizon two years ahead always fixed date"],
    ["past-days", "Plan past days too", "what-if horizon before today try"],
    ["far-days", "Far days by week", "horizon long plan slow speed coarse weeks"],
    ["archive-after", "Archive finished work", "done old days never hide"],
    ["stale-after", "List untouched tasks", "going stale old forgotten days remind list review never"],
    ["instant-plan", "Instant plan", "quick at once solver refine speed"],
  ]),
  ...of("settings", DAYS, [
    ["usual-day", "Usual kind of day", "list timeline days hours clock times default"],
    ["keep-hours", "Keep me to my hours", "list day behind more tomorrow catch up"],
    ["generated-names", "Generated task names", "repeat repeating date week number ↻ occurrence event"],
  ]),
  ...of("settings", ROUGH, [["approximate", "Approximate rules", "events not known when share percent of days full rest dinners"]]),
  ...of("settings", SHOWN, [
    ["day-percent", "How far tasks are as percentages", "percent % done today focus peek time", { both: true }],
    ["progress-today", "How far a task is, on its row in Today", "ring tint progress focus small window"],
    ["progress-tasks", "How far a task is, on its row in Tasks", "ring tint progress tree"],
    ["reminders-completed", "Show completed reminders", "today checklist ticked checked done"],
    ["exam-work", "Remind me of exams with no work linked", "today study task test final link require"],
    ["day-sort", "Sort of a List day", "order best next priority deadline today"],
    ["show-done", "Show done tasks", "finished completed hide tasks graph tree"],
    ["graph-follow", "Graph follows selection", "pan zoom dependencies"],
    ["marks-follow", "Marked blocks follow the selection", "highlight every block of a task"],
    ["pace-line", "Pace: done by the time worked", "graph chart line review panel unfolded"],
    ["pace-speeds", "Pace: how many an hour", "graph chart speed review panel unfolded"],
    ["review-together", "Count repeating tasks in their areas, in Review", "hours apart recurring together"],
    ["search-mode", "How a search reads its words", "exact any order close spelling find match"],
  ]),
  ...of("settings", TIMING, [
    ["timer-number", "The timer's large number", "left worked task whole day countdown small window card"],
    ["timer-timeline", "Timer on Timeline days", "try out blocks clock experiment"],
    ["pomodoro-counts", "Pomodoro's first focus counts the time already on the timer", "include before session"],
    ["pomodoro-notify", "Notify when a pomodoro's focus or rest ends", "notification alert timer rest", { both: true }],
  ]),
  ...of("settings", PICTURES, [
    ["animation-focus", "Behind Focus", "progress animation car garage picture backdrop"],
    ["animation-pomodoro", "In Pomodoro", "progress animation car garage picture"],
    ["animation-moves", "Moves only when I log work", "progress animation car garage live timer as I work"],
    ["animation-corner", "In the corner when I log", "progress animation car garage popup small"],
  ]),
  ...of("settings", ELSE, [
    ["keys", "Keyboard shortcuts", "keys hotkeys bindings vim emacs text box", { go: "keys" }],
    ["week-hours", "Work time of each weekday, and at most how much", "typical week routine hours free time window available calendar", { go: "open-routine" }],
    ["routines", "Routines and the dates that follow them", "trip semester week default", { go: "open-routines" }],
    ["places", "Places and travel times", "home commute", { go: "open-places" }],
    ["colours", "Colours of events", "color rules kind calendar", { go: "jump-colours" }],
    ["pomodoro-lengths", "Pomodoro lengths", "focus rest minutes long break preset", { go: "pomodoro-lengths" }],
    ["events-give", "Events that can give time", "skip shorter gym meals review", { go: "give-configure" }],
    ["sync", "Sync", "account devices passphrase sign in", { go: "sync" }],
    ["desktop", "Desktop settings", "tray notifications small window start at login assistants solver", { go: "settings" }],
  ]),
  ...of("desktop", TELL, [
    ["notify-blocks", "Notify when a block starts", "notification alert"],
    ["notify-before", "When to notify about a block", "notification minutes before as it starts"],
    ["notify-over", "Notify when a task's time, a block or the day's hours are over", "notification alert finished end timer"],
    ["notify-reminders", "Reminders due, once a day", "notification alert"],
    ["notify-reminders-at", "Time of the reminders' notification", "at hour when"],
  ]),
  ...of("desktop", WINDOWS, [
    ["peek-place", "Peek today opens", "tray middle center where window"],
    ["small-window", "Small window with what is on now", "timer always on top"],
    ["small-window-size", "Size of the small window", "resize usual larger smaller drag edges reset"],
    ["small-window-see", "See-through small window", "transparent opacity glass"],
  ]),
  ...of("desktop", ASSISTANTS, [
    ["assistants-allow", "Assistants change the plan without asking", "mcp ai claude permission"],
    ["assistants-read-only", "Assistants can only read", "mcp ai claude read only permission block"],
  ]),
  ...of("desktop", APP, [
    ["start-login", "Start at login", "startup boot windows tray autostart"],
    ["solver", "Planner's solver", "highs native wasm shed engine"],
  ]),
];

const BY_ID = new Map(SETTINGS.map((s) => [s.id, s]));
export const setting = (id: string) => BY_ID.get(id);
export const settingsIn = (where: Setting["where"]) => SETTINGS.filter((s) => s.where === where || s.both);
/** Those that work here: Desktop settings are the desktop app's. */
const here = (s: Setting) => onDesktop() || (s.where !== "desktop" && s.id !== "desktop");

const text = (s: Setting): [string, string] => [s.name, `${s.words} ${s.group}`];
/** The ids a search leaves, among those of a place; null: nothing is searched, so all. */
export function settingsFound(query: string, where: Setting["where"]): ReadonlySet<string> | null {
  const q = query.trim();
  return q ? new Set(settingsIn(where).filter((s) => here(s) && score(q, ...text(s)) > 0).map((s) => s.id)) : null;
}
/** Desktop settings that match a search in Settings: it offers to go to them. */
export const desktopFound = (query: string) => (query.trim() && onDesktop() ? ranked(SETTINGS.filter((s) => s.where === "desktop"), query.trim(), text) : []);
/** The palette's: by name or by its words. Those with a place of their own are commands already. */
export const findSettings = (query: string, limit = Infinity, byName = false) => ranked(SETTINGS.filter((s) => !s.go && here(s)), query, byName ? (s) => [s.name] : text, limit);

// ---- going to one: asked here, and done by its place once it shows (settings-box.tsx)

export interface Asked {
  where: Setting["where"];
  /** the setting to go to; null: only every setting back on screen (a section is gone to) */
  id: string | null;
  /** changes each time, so the same one can be asked for again */
  n: number;
}
let asked: Asked | null = null;
let n = 0;
const { subscribe, changed } = createListeners();
export const onAskedSetting = subscribe;
export const askedSetting = () => asked;
export function askSetting(where: Setting["where"], id: string | null) {
  asked = { where, id, n: ++n };
  changed();
}
/** Its place has it. */
export function settingReached(a: Asked) {
  if (asked !== a) return;
  asked = null;
  changed();
}
