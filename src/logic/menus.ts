import { EXAMPLES } from "@/core/examples";
import { type Command, runCommand } from "./commands";
import { VIEWS } from "./dock";
import { chooseLayout, LAYOUT_KEYS } from "./layouts";

/**
 * The menus (File, Edit, View, Layout, Task, Help). Every item is a command of the palette (commands.ts), under the
 * same name with the same keys (keymap.ts), but for the layouts themselves. "-" is a line between items.
 */
type Item = string | "-" | { label: string; run: () => void; keys?: string; checked?: boolean; disabled?: boolean };
export type MenuDef = { name: string; tour?: string; items: (state: MenuState) => Item[] };
export type MenuState = { target: string | null; canUndo: boolean; canRedo: boolean; layouts: { id: string; name: string }[]; current: string; edited: boolean; missing: boolean };

export const MENUS: MenuDef[] = [
  {
    name: "File",
    tour: "file",
    items: () => [
      "import",
      "export",
      "-",
      "plan-text",
      "ics",
      "ics-in",
      "notion",
      "-",
      ...EXAMPLES.map((x) => `example-${x.id}`),
      "-",
      "plan-hours-only",
      "plan-clear",
      "-",
      "sync",
      "settings",
      "-",
      "window-hide",
      "quit",
    ],
  },
  { name: "Edit", tour: "history", items: () => ["undo-plan", "redo-plan", "-", "add", "project-new", "tasks-text", "replan", "-", "branches"] },
  {
    name: "View",
    items: () => [
      ...VIEWS.filter((v) => v.id !== "branches" && v.id !== "keys").map((v) => `open-${v.id}`),
      "-",
      "area-next",
      "area-prev",
      "area-topbar",
      "panel-split-right",
      "panel-split-down",
      "panel-close-others",
      "-",
      "tab-new",
      "tab-close",
      "tab-next",
      "tab-prev",
      "tab-move-next",
      "tab-move-prev",
    ],
  },
  {
    name: "Layout",
    items: (s) => [
      ...s.layouts.map((l, i): Item => ({ label: l.name, run: () => chooseLayout(l.id), keys: LAYOUT_KEYS[i], checked: l.id === s.current })),
      "-",
      "layout-next",
      "layout-prev",
      "-",
      "layout-save",
      "layout-reset",
      "-",
      "layout-new",
      "layout-duplicate",
      "layout-rename",
      "layout-remove",
      ...(s.missing ? ["-", "layout-defaults"] : []),
    ],
  },
  {
    name: "Day",
    items: () => [
      "day-list",
      "day-timeline",
      "day-hours",
      "day-week-hours",
      "day-usual",
      "-",
      "day-have",
      "timer-toggle",
      "timer-pause",
      "timer-fix",
      "timer-unsure",
      "pomodoro-toggle",
      "-",
      "day-add",
      "day-did",
      "day-finish",
      "day-up",
      "day-down",
      "-",
      "day-sort-best",
      "day-sort-priority",
      "day-sort-deadline",
      "day-own-order",
      "-",
      "plan-days-list",
      "plan-days-timeline",
    ],
  },
  {
    name: "Task",
    items: (s) => [
      // what these act on: the selection (or name another task in the palette: "project of thesis")
      { label: s.target ? `On: ${s.target}` : "Select a task first", run: () => {}, disabled: true },
      "-",
      "task-open",
      "task-details",
      "task-rename",
      "task-done",
      "task-done-today",
      "task-essential",
      "-",
      "task-set-deadline",
      "task-deadline-week",
      "task-set-start",
      "task-set-length",
      "task-set-priority",
      "task-set-when",
      "task-set-minSession",
      "task-set-maxPerDay",
      "task-set-waitPart",
      "task-start-now",
      "task-free-next",
      "task-step-add",
      "task-step-bar",
      "task-step-mark",
      "task-step-split",
      "task-repeat-stop",
      "-",
      "task-status-next",
      "task-status-inbox",
      "task-status-backlog",
      "task-status-dropped",
      "-",
      "task-move-up",
      "task-move-down",
      "task-nest",
      "task-unnest",
      "task-group",
      "task-add-below",
      "task-add-part",
      "task-move-to",
      "task-fold",
      "tasks-fold-all",
      "task-find",
      "task-project",
      "-",
      "task-delete",
      "-",
      "block-done",
      "block-partial",
      "block-skip",
      "block-longer",
      "block-shorter",
      "block-fix",
      "-",
      "pomodoro-start",
      "pomodoro-now",
      "pomodoro-pause",
      "pomodoro-skip",
      "pomodoro-stop",
      "pomodoro-lengths",
      "-",
      "marks-task",
      "marks-series",
      "marks-project",
      "marks-next",
      "marks-prev",
    ],
  },
  {
    name: "Help",
    items: () => [{ label: "Find tasks and commands", run: () => runCommand("search"), keys: "palette-open" }, "keys", "tutorial"],
  },
];

/** Menu wording: the palette's title, shorter where the menu's name says it ("Task → Rename" for "Rename the task"). */
const SHORT: Record<string, string> = {
  "undo-plan": "Undo",
  "redo-plan": "Redo",
  "tab-new": "New tab",
  "tab-close": "Close tab",
  "tab-next": "Next tab",
  "tab-prev": "Previous tab",
  "tab-move-next": "Move tab to next panel",
  "tab-move-prev": "Move tab to previous panel",
  "panel-split-right": "Split right",
  "panel-split-down": "Split down",
  "panel-close-others": "Close other panels",
  "layout-save": "Save",
  "layout-reset": "Restore",
  "layout-new": "New",
  "layout-duplicate": "Duplicate",
  "layout-rename": "Rename…",
  "layout-remove": "Remove",
  "task-open": "Open",
  "task-details": "Open with details",
  "task-rename": "Rename",
  "task-done": "Finish (or reopen)",
  "task-done-today": "Reminder: done for today",
  "task-essential": "Essential",
  "task-deadline-week": "Deadline in a week",
  "task-set-deadline": "Deadline…",
  "task-set-start": "Start…",
  "task-set-length": "Length…",
  "task-set-priority": "Priority…",
  "task-set-when": "Time of day…",
  "task-set-minSession": "Min session…",
  "task-set-maxPerDay": "Max per day…",
  "task-set-waitPart": "Waits for only part…",
  "task-start-now": "Start now, without waiting",
  "task-free-next": "Let what waits for it start now",
  "task-step-add": "Checklist item…",
  "task-step-bar": "Progress bar",
  "task-step-mark": "Mark how far…",
  "task-step-split": "Items as subtasks…",
  "task-status-next": "Status: planned",
  "task-status-inbox": "Status: inbox",
  "task-status-backlog": "Status: backlog",
  "task-status-dropped": "Status: dropped",
  "task-move-up": "Move up",
  "task-move-down": "Move down",
  "task-nest": "Nest under the one above",
  "task-unnest": "Un-nest",
  "task-group": "Group in a new group",
  "task-fold": "Fold or unfold",
  "tasks-fold-all": "Fold or unfold every group",
  "task-add-below": "Add a task below",
  "task-add-part": "Add a part",
  "task-move-to": "Move to…",
  "task-find": "Show in Projects",
  "task-project": "Open its project",
  "task-delete": "Delete",
  "plan-text": "Plan as text",
  import: "Import…",
  export: "Export…",
  ics: "Send to calendar (.ics)…",
  "ics-in": "Import a calendar (.ics)…",
  notion: "Import from Notion…",
  sync: "Sync…",
  "settings": "Settings…",
};

export type MenuRow = { label: string; run: () => void; keys?: string; checked?: boolean; disabled?: boolean } | "-";

/** A menu's items as they are now: a command that isn't here is left out, one with nothing to do is disabled. */
export function menuRows(def: MenuDef, s: MenuState, cmds: Map<string, Command>): MenuRow[] {
  const rows: MenuRow[] = [];
  for (const it of def.items(s)) {
    if (it === "-") {
      if (rows.length && rows[rows.length - 1] !== "-") rows.push("-");
      continue;
    }
    if (typeof it !== "string") {
      rows.push(it);
      continue;
    }
    const c = cmds.get(it);
    if (!c) continue; // not here (the desktop app's own, in a browser)
    const label = SHORT[it] ?? (it.startsWith("open-") ? c.title.replace(/^Open /, "") : it.startsWith("example-") ? c.title.replace(/^Load example: /, "Example: ") : c.title);
    const disabled = (it === "undo-plan" && !s.canUndo) || (it === "redo-plan" && !s.canRedo) || ((it === "layout-save" || it === "layout-reset") && !s.edited) || (it === "layout-remove" && s.layouts.length < 2);
    rows.push({ label, run: () => runCommand(it), keys: `cmd:${it}`, disabled });
  }
  while (rows.at(-1) === "-") rows.pop();
  return rows;
}
