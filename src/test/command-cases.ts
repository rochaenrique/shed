import { ANIMATIONS } from "@/logic/drawings";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { changes, closeApp, loadApp, openApp, pass, pick, run, snapshot } from "./app";
import { dayFile } from "./day-plan";

/**
 * What every command does to a fixed plan, saved from the code of 23 Dec 2026 (docs/app-layer-plan.md, step 0): when
 * code moves, it must do the same. A new command, or one meant to do something else now: run the files again with
 * `-u`, and read what changed in the snapshots before committing them. In CI a command without a saved result fails.
 */

/** Not run, and why. */
export const LEFT_OUT: Record<string, string> = {
  settings: "a window of the desktop app",
  "assistants-allow": "opens Desktop settings",
  "assistants-read-only": "opens Desktop settings",
  "window-hide": "the desktop app's window",
  "small-window-hide": "the desktop app's small window",
  "small-window-usual": "the desktop app's small window",
  quit: "the desktop app",
};
/** They act on what is selected: also run with nothing selected. */
const ON_SELECTION = /^(timer-add$|timer-start$|task|block|range|pomodoro|marks|list|event)-/;
/** They act on what was done before. */
const PAST = /undo|redo|branch|version|history/;

/** What comes first, where the command has nothing to do from the usual start: a task to pick, commands to run (`task:x` picks one between them, `wait` lets two minutes pass), what the device remembers. */
const FIRST: Record<string, { task?: string; run?: string[]; device?: Record<string, string> }> = {
  ...Object.fromEntries(["list-edit", "list-delete", "list-show", "list-text", "list-pick-all"].map((id) => [id, { run: ["open-events"] }])),
  // the list's own commands: every day a List day
  ...Object.fromEntries(["day-timeline", "plan-days-timeline", "day-did", "day-finish", "day-up", "day-down"].map((id) => [id, { run: ["plan-days-list"] }])),
  "day-usual": { run: ["plan-days-list", "day-timeline"] },
  "day-own-order": { run: ["plan-days-list", "day-up"] },
  "day-keep-off": { run: ["day-keep-on"] },
  // the timer is for List days
  ...Object.fromEntries(["day-have", "timer-toggle", "timer-start", "timer-unsure"].map((id) => [id, { run: ["plan-days-list"] }])),
  ...Object.fromEntries(["timer-add", "timer-pause", "timer-still", "timer-stop", "timer-log", "timer-discard", "timer-another", ...Array.from({ length: 9 }, (_, i) => [`timer-${i + 1}`, `timer-add-${i + 1}`]).flat()].map((id) => [id, { run: ["plan-days-list", "timer-unsure", "wait", ...(["timer-log", "timer-discard", "timer-another"].includes(id) ? ["timer-stop"] : [])] }])),
  ...Object.fromEntries([5, 10, 15, 30].map((m) => [`timer-ago-${m}`, { run: ["plan-days-list"] }])),
  // the timer with a stretch of its own first
  "pomodoro-toggle": { run: ["plan-days-list", "timer-start", "wait"] },
  "pomodoro-counts-on": { run: ["plan-days-list", "pomodoro-counts-off", "timer-start", "wait", "pomodoro-toggle"] },
  "pomodoro-counts-off": { run: ["plan-days-list", "timer-start", "wait", "pomodoro-toggle"] },
  "pomodoro-lengths-classic": { run: ["pomodoro-lengths-long"] },
  "timer-both": { run: ["plan-days-list", "timer-1", "timer-start", "timer-add-2"] },
  "timer-share": { run: ["plan-days-list", "timer-start", "timer-add-2", "timer-both"] },
  "timer-timeline-off": { run: ["timer-timeline-on"] },
  "day-percent-off": { run: ["day-percent-on"] },
  "progress-today-on": { run: ["progress-today-off"] },
  "progress-tasks-on": { run: ["progress-tasks-off"] },
  "pace-line-on": { run: ["pace-line-off"] },
  "pace-speeds-on": { run: ["pace-speeds-off"] },
  // a bar on it first
  ...Object.fromEntries(["mark", "next", "again", "clear", "times", "share", "fit", "length"].map((x) => [`task-step-${x}`, { run: ["task-step-bar"] }])),
  "task-step-split": { run: ["task-step-bar", "task-step-bar"] },
  "day-sort-best": { run: ["day-sort-priority"] },
  "far-days-auto": { run: ["far-days-off"] },
  "graph-follow-on": { run: ["graph-follow-off"] },
  "instant-plan-on": { run: ["instant-plan-off"] },
  "reminders-completed-off": { run: ["reminders-completed-on"] },
  "show-done-off": { run: ["show-done-on"] },
  "small-window-on": { run: ["small-window-off"] },
  "small-window-left": { run: ["small-window-worked"] },
  "timer-number-task": { run: ["timer-number-day"] },
  "exam-work-on": { run: ["exam-work-off"] },
  "notify-over-on": { run: ["notify-over-off"] },
  "marks-follow-off": { run: ["marks-follow-on"] },
  "marks-off": { run: ["marks-task"] },
  "pomodoro-split": { run: ["pomodoro-whole"] },
  // asked first: another pomodoro is on
  "pomodoro-keep": { run: ["task:reviews", "pomodoro-start", "wait", "task:proposal", "pomodoro-start"] },
  "open-selection": { run: ["panel-close-others"] },
  "open-week": { run: ["tab-next"] },
  "view-plan": { run: ["view-today"] },
  "tab-4": { run: ["view-schedule"] },
  "tab-1": { run: ["tab-next"] },
  "layout-reset": { run: ["panel-split-right"] },
  "layout-save": { run: ["panel-split-right"] },
  "layout-defaults": { run: ["layout-remove"] },
  "routine-show-all": { device: { "shed.routineHidden": '["sport"]' } },
  // only a project has a progress animation
  ...Object.fromEntries(["random", ...ANIMATIONS.map((a) => a.id)].map((x) => [`task-animation-${x}`, { task: "letters" }])),
  "animation-day-car": { run: ["animation-day-moon"] },
  ...Object.fromEntries(["task-animation-none", "garage-open", "garage-walk", "garage-story", "garage-replay"].map((id) => [id, { task: "letters", run: ["task-animation-car"] }])),
  "animation-moves-log": { run: ["animation-moves-live"] },
  "animation-show-project": { task: "letters", run: ["task-animation-car"] },
  "animation-show-day": { task: "letters", run: ["task-animation-car", "animation-show-project"] },
  ...Object.fromEntries(["focus", "pomodoro", "corner"].map((x) => [`animation-${x}-on`, { run: [`animation-${x}-off`] }])),
  "task-move-up": { task: "reviews" },
  "task-nest": { task: "reviews" },
  "task-unnest": { task: "letters" },
  "task-project": { task: "letters" },
  "task-fold": { task: "letters" },
  "task-status-next": { task: "course" },
  "task-repeat-cut": { task: "plants@2026-12-13" },
  "task-repeat-last": { task: "plants@2026-12-13" },
  "task-done-today": { task: "cal" },
  "task-did-earlier": { task: "reviews" },
};
/** Nothing to see here even so, and why. A command that does nothing and isn't here fails. */
const NOTHING: Record<string, string> = {
  "task-step-times": "shows the times in the rows of the checklist (steps-split.test.tsx)",
  "dates-today": "scrolls the dates, and nothing has a height here (date-nav.test.tsx)",
  "dates-month-prev": "scrolls the dates, and nothing has a height here (date-nav.test.tsx)",
  "dates-month-next": "scrolls the dates, and nothing has a height here (date-nav.test.tsx)",
  "find-match": "needs a search typed in the view (view-find.test.tsx)",
  "graph-relayout": "the graph's layout isn't worked out in these tests (graph-layout.test.ts)",
  "routine-marker": "needs an event picked by hand in Routine (routine-filter.test.tsx)",
};

export const PARTS = 4;
export function commandCases(part: number) {
  beforeAll(loadApp, 120_000);
  afterEach(closeApp);
  describe("what each command does", async () => {
    const { COMMANDS } = await import("@/logic/commands");
    const ids = COMMANDS.map((c) => c.id).filter((id) => !(id in LEFT_OUT));
    // dealt out in turns, so each part has some of every kind
    for (const id of ids.filter((_, i) => i % PARTS === part)) {
      it(id, async () => {
        const first = FIRST[id] ?? {};
        const start = () => (first.task ? pick(first.task) : pick("proposal", { date: "2026-12-09", start: 660, end: 795 }));
        await openApp(dayFile(), first.device);
        if (PAST.test(id)) {
          // an edit to undo, and one to redo
          await run("project-new", 500);
          await run("project-new", 500);
          await run("undo-plan", 500);
        }
        // a task picked by its block today
        await start();
        for (const c of first.run ?? []) await (c === "wait" ? pass(120_000, 10_000) : c.startsWith("task:") ? pick(c.slice(5)) : run(c, 500));
        if (first.run) await start();
        const before = snapshot();
        await run(id);
        const did = changes(before, snapshot());
        expect(did).toMatchSnapshot();
        expect(did.length > 0, NOTHING[id] ? "it does something now: take it off NOTHING" : "nothing changed: start it from where it does something (FIRST)").toBe(!(id in NOTHING));
      }, 30_000);
      if (ON_SELECTION.test(id))
        it(`${id}, nothing selected`, async () => {
          await openApp(dayFile());
          const before = snapshot();
          await run(id);
          expect(changes(before, snapshot())).toMatchSnapshot();
        }, 30_000);
    }
  });
}
