import { COMMANDS as DESKTOP_COMMANDS } from "@/logic/commands";
import { sendMenu } from "@/lib/desktop-events";
import { isListCommand } from "./list-commands";

/**
 * Every command the palette offers (task browser, `>`), by id. Running one
 * sends its id on the same channel as the desktop app's menus (MENU_EVENT):
 * the planner and the header carry them out, so a command and its menu item
 * are the same code. Jumps ("jump-…") land on a `data-jump` section.
 */
export interface Command {
  id: string;
  title: string;
  group: "Go to" | "Do";
  /** other words it's found by */
  keywords?: string;
  shortcut?: string;
}

export const COMMANDS: Command[] = [
  { id: "view-today", title: "Today", group: "Go to", keywords: "day agenda hoy" },
  { id: "view-plan", title: "Plan", group: "Go to", keywords: "plan projects timeline" },
  { id: "view-schedule", title: "Schedule", group: "Go to", keywords: "dates calendar classes holidays" },
  { id: "view-review", title: "Review", group: "Go to", keywords: "week review inbox backlog" },
  { id: "area-next", title: "Next area (header, view, sidebar, panel)", group: "Go to", keywords: "focus pane section cycle f6" },
  { id: "area-prev", title: "Previous area", group: "Go to", keywords: "focus pane section cycle f6" },
  { id: "go-plan-weeks", title: "Plan → Weeks", group: "Go to", keywords: "weekly bars" },
  { id: "go-plan-calendar", title: "Plan → Calendar", group: "Go to", keywords: "week view blocks" },
  { id: "go-plan-days", title: "Plan → Days", group: "Go to", keywords: "heatmap" },
  { id: "go-plan-explain", title: "Plan → Explanation", group: "Go to", keywords: "why issues warnings explain" },
  { id: "go-plan-graph", title: "Plan → Graph", group: "Go to", keywords: "dependencies waits for" },
  { id: "go-schedule-dates", title: "Schedule → Dates", group: "Go to", keywords: "calendar month holidays" },
  { id: "go-schedule-week", title: "Schedule → Week", group: "Go to", keywords: "routine timetable typical week grid" },
  { id: "go-side-projects", title: "Sidebar → Projects", group: "Go to", keywords: "tasks outline tree" },
  { id: "go-side-schedule", title: "Sidebar → Schedule", group: "Go to", keywords: "availability hours" },
  { id: "jump-horizon", title: "Horizon", group: "Go to", keywords: "plan dates start end" },
  { id: "jump-typical-week", title: "Typical week", group: "Go to", keywords: "hours weekday capacity" },
  { id: "jump-recurring", title: "Recurring", group: "Go to", keywords: "classes series rules generates" },
  { id: "jump-places", title: "Places", group: "Go to", keywords: "travel commute home uni" },
  { id: "jump-events", title: "Events", group: "Go to", keywords: "routines meetings classes" },
  { id: "jump-markers", title: "Markers", group: "Go to", keywords: "exam dates milestones" },
  { id: "jump-known-changes", title: "Known changes", group: "Go to", keywords: "exceptions trip day off hours windows" },
  { id: "jump-approximate", title: "Approximate", group: "Go to", keywords: "stat rules dinners" },
  { id: "undo-plan", title: "Undo", group: "Do", keywords: "deshacer back", shortcut: "Ctrl+Z" },
  { id: "redo-plan", title: "Redo", group: "Do", keywords: "rehacer", shortcut: "Ctrl+Shift+Z" },
  { id: "add", title: "Add a task", group: "Do", keywords: "new create capture", shortcut: "Ctrl+Enter" },
  { id: "replan", title: "Re-plan from now", group: "Do", keywords: "replan refresh solve" },
  { id: "task-move-up", title: "Move the task up", group: "Do", keywords: "reorder order before tree", shortcut: "Alt+Up" },
  { id: "task-move-down", title: "Move the task down", group: "Do", keywords: "reorder order after tree", shortcut: "Alt+Down" },
  { id: "task-nest", title: "Nest the task under the one above", group: "Do", keywords: "indent part child tree", shortcut: "Alt+Shift+Right" },
  { id: "task-unnest", title: "Un-nest the task", group: "Do", keywords: "outdent parent tree", shortcut: "Alt+Shift+Left" },
  { id: "task-move-to", title: "Move the task to…", group: "Do", keywords: "parent project place tree position" },
  // on the selected task (selection.ts): the row in Plan → Projects, the open panel, the palette's row
  { id: "task-rename", title: "Rename the task", group: "Do", keywords: "name edit title", shortcut: "F2" },
  { id: "task-open", title: "Open the task's panel", group: "Do", keywords: "edit details" },
  { id: "task-done", title: "Mark the task done (or reopen it)", group: "Do", keywords: "finish complete tick check" },
  { id: "task-big3", title: "Today's Big 3: add or remove the task", group: "Do", keywords: "star today focus three" },
  { id: "task-essential", title: "Essential on or off for the task", group: "Do", keywords: "must important cut" },
  { id: "task-find", title: "Show the task in Projects", group: "Do", keywords: "find locate reveal tree" },
  { id: "task-project", title: "Open the task's project", group: "Do", keywords: "parent group" },
  { id: "task-delete", title: "Delete the task", group: "Do", keywords: "remove trash" },
  { id: "task-status-next", title: "Status of the task: planned", group: "Do", keywords: "next plan schedule active" },
  { id: "task-status-inbox", title: "Status of the task: inbox", group: "Do", keywords: "triage later unsorted" },
  { id: "task-status-backlog", title: "Status of the task: backlog", group: "Do", keywords: "someday later park" },
  { id: "task-status-dropped", title: "Status of the task: dropped", group: "Do", keywords: "cancel abandon drop" },
  { id: "task-deadline-week", title: "Deadline of the task: a week from today", group: "Do", keywords: "due date next week" },
  { id: "block-done", title: "Current block: done", group: "Do", keywords: "today now check in finished" },
  { id: "block-partial", title: "Current block: partly done", group: "Do", keywords: "today now check in some minutes" },
  { id: "block-skip", title: "Current block: skipped", group: "Do", keywords: "today now check in missed" },
  { id: "block-fix", title: "Current block: fix its time", group: "Do", keywords: "today now move pin set time" },
  // List days and the timer: the desktop's own (list-commands.ts carries them out)
  ...DESKTOP_COMMANDS.filter((c) => isListCommand(c.id) && c.id !== "open-today").map((c): Command => ({ id: c.id, title: c.title, group: "Do", keywords: c.keywords })),
  { id: "branches", title: "Branches", group: "Do", keywords: "versions history compare" },
  { id: "sync", title: "Sync", group: "Do", keywords: "account devices passphrase" },
  { id: "sync-override", title: "Clean sync and override from this device", group: "Do", keywords: "sync stuck error fails repair fix reset upload again bad piece" },
  { id: "plan-text", title: "Plan as text", group: "Do", keywords: "copy paste text format" },
  { id: "import", title: "Import a plan", group: "Do", keywords: "open file json" },
  { id: "export", title: "Export the plan", group: "Do", keywords: "save download file json backup" },
  { id: "ics", title: "Send to calendar (.ics)", group: "Do", keywords: "google calendar export ics" },
  { id: "notion", title: "Import from Notion", group: "Do", keywords: "csv notion" },
  { id: "toggle-sidebar", title: "Fold or unfold the sidebar", group: "Do", keywords: "hide show panel" },
  { id: "tutorial", title: "Tour", group: "Do", keywords: "tutorial help guide" },
  { id: "keys", title: "Keyboard shortcuts", group: "Do", keywords: "keybindings hotkeys keymap keys bind" },
];

/** Runs a command: the planner, the header and the desktop bridge listen for it. */
export const runCommand = sendMenu;

const RECENT_KEY = "shed.palette.recent";

/** Commands used last on this device, most recent first. */
export function recentCommands(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function noteRecent(id: string) {
  localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentCommands().filter((x) => x !== id)].slice(0, 6)));
}

/** A section the palette can jump to: `data-jump` on it (commands "jump-<id>"). */
export const JUMP_SIDEBAR = ["horizon", "typical-week", "recurring", "places", "events", "markers", "known-changes", "approximate"] as const;
