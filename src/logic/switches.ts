import { createListeners, kept, onChangedOutside } from "./device";

/**
 * Settings of this device that are on or off: about how the app shows things and moves, not about the plan. Only what
 * isn't the usual value is kept, so changing what is usual reaches everyone who never touched it.
 */
export interface Switch {
  on(): boolean;
  set(on: boolean): void;
  /** changed here or in another tab */
  subscribe(l: () => void): () => void;
  usual: boolean;
}

function createSwitch(key: string, usual: boolean): Switch {
  const { subscribe, changed } = createListeners();
  const other = usual ? "off" : "on";
  return {
    usual,
    on() {
      try {
        return (kept.get(key) === other) !== usual;
      } catch {
        return usual;
      }
    },
    set(on) {
      try {
        if (on === usual) kept.remove(key);
        else kept.set(key, other);
      } catch {
        // no storage: the setting stays as it was
      }
      changed();
    },
    subscribe(l) {
      const stop = subscribe(l);
      const stopOutside = onChangedOutside((k) => k === key && l());
      return () => {
        stop();
        stopOutside();
      };
    },
  };
}

/**
 * "Graph follows selection" (the graph's toolbar, and the palette): selecting a task pans (and, if need be, zooms) the
 * graph to it.
 */
export const graphFollows = createSwitch("shed.graphFollows", true);
/** How far a List day's tasks are as percentages, "50% → 75%" (the list, Focus and Peek; the palette). Off, as time: "2h of 4h done". */
export const listPercents = createSwitch("shed.listPercents", false);
/**
 * How far a task is, on its row: the ring of what you marked, and its time as a light tint behind (DESIGN §8.12). In
 * Today, Focus and the small window; and in Tasks (each view's ring button; the palette).
 */
export const progressInToday = createSwitch("shed.progressInToday", true);
export const progressInTasks = createSwitch("shed.progressInTasks", true);
/** The two graphs of a task's pace, unfolded, in every panel and in Review: what is done by the time worked, and how many an hour. */
export const paceLine = createSwitch("shed.paceLine", true);
export const paceSpeeds = createSwitch("shed.paceSpeeds", true);
/** The timer on Timeline days too: to try out (docs/list-days-plan.md §4). Off, it is for List days. */
export const timerOnTimeline = createSwitch("shed.timerOnTimeline", false);
/**
 * A pomodoro started while the timer is on: its first focus counts the time already on it (Today, Pomodoro and the
 * palette). Off, it begins with a focus of its own.
 */
export const pomodoroCounts = createSwitch("shed.pomodoroCounts", true);
/**
 * "Marked blocks follow the selection" (the marks' bar, and the palette): selecting another task shows its blocks
 * instead. Off, what was asked for stays while you select others.
 */
export const marksFollow = createSwitch("shed.marksFollow", false);
/**
 * "Instant plan" (Settings → Horizon, and the palette): on a change, show the heuristic's plan at once and let the
 * solver refine it in the background (planning/speed/README.md §6).
 */
export const instantPlan = createSwitch("shed.instantPlan", true);
/**
 * "Show completed reminders" (Today's reminders list, and the palette): off, a ticked reminder leaves the list; on, the
 * ones ticked that day stay at its end.
 */
export const completedReminders = createSwitch("shed.completedReminders", false);
/**
 * A project's progress animation behind Focus (the car beside its title, and the palette): off, Focus is as without one.
 * In Pomodoro (its fold button): off, only the line under the picture shows. Nothing is drawn meanwhile.
 */
export const progressInFocus = createSwitch("shed.progressInFocus", true);
export const progressInPomodoro = createSwitch("shed.progressInPomodoro", true);
/**
 * What moves a progress animation (its menu, and the palette; user, 27 Dec 2026). On: work logged, and only that, and
 * each log plays its part of the story. Off: the hours as they go by, the timer's too, and a step plays when it's reached.
 */
export const movesOnLog = createSwitch("shed.progressOnLog", true);
/** With it on: what is logged with no picture in sight plays in one in the corner, which goes by itself. */
export const progressInCorner = createSwitch("shed.progressInCorner", true);
/** "Remind me of exams with no work linked" (Today; Settings and the palette; user, 1 Jan 2027): logic/exam-work.ts. */
export const remindExamWork = createSwitch("shed.remindExamWork", true);
/**
 * The desktop app (Desktop settings, and the palette). A notification when a task's time for the day, a block or a List
 * day's hours are over (now-on.ts); and the small window with what is on now, over the other windows.
 */
export const tellWhenOver = createSwitch("shed.tellWhenOver", true);
export const smallWindow = createSwitch("shed.smallWindow", true);
/**
 * The large number of the timer's card and of the small window (now-on.ts): what's left, or the time worked; and of the
 * task on now (its time that day, or its block), or of the whole day. A press on it goes round the four.
 */
export const numberLeft = createSwitch("shed.smallWindowLeft", true);
export const numberDay = createSwitch("shed.numberDay", false);

/** How much of what is behind the small window shows through it, in percent (Desktop settings, the palette). Its text stays solid. */
const SEE_KEY = "shed.smallWindowSee";
export const SEE = { usual: 25, max: 70, step: 5 };
const seeing = createListeners();
export const smallWindowSee = {
  get(): number {
    try {
      const v = Number(kept.get(SEE_KEY) ?? SEE.usual);
      return Number.isFinite(v) ? Math.min(SEE.max, Math.max(0, v)) : SEE.usual;
    } catch {
      return SEE.usual;
    }
  },
  set(v: number) {
    try {
      kept.set(SEE_KEY, String(Math.min(SEE.max, Math.max(0, Math.round(v)))));
    } catch {
      // no storage: it stays as it was
    }
    seeing.changed();
  },
  subscribe(l: () => void) {
    const stop = seeing.subscribe(l);
    const stopOutside = onChangedOutside((k) => k === SEE_KEY && l());
    return () => (stop(), stopOutside());
  },
};
