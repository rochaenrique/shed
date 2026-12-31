import { comboOf, hasCommandModifier, normalizeCombo, toAccelerator, worksWhileTyping, type Combo } from "@/core/keys";
import type { Key, ModeDef } from "@/core/text-modes";
import { COMMANDS } from "./commands";
import { createListeners, kept, onChangedOutside, onDesktop } from "./device";

/**
 * The app's keyboard shortcuts: each action, where it works, and its keys. The defaults
 * are below; changes are kept on this device, so the desktop app and a
 * browser can each have their own. Edited in the Keyboard shortcuts dialog (keys-dialog.tsx).
 *
 * Where an action works:
 * - global: anywhere in the app. Keys without Ctrl or Alt (single letters) are ignored while typing in a field; F-keys still work.
 * - list: in a search list (Ctrl+K, "Waits for"…), with the cursor in its box.
 * - find: in the box of Find in this view (view-find.tsx).
 * - palette: the task browser (Ctrl+K) on top of the list keys.
 * - outline: a task's name in Tasks.
 * - desktop: anywhere on the computer, while the desktop app runs.
 * - grid: a grid with a cursor cell (Setup → Routine's week; later the timeline and the calendar).
 * - text: in any text box (core/text-edit.ts, core/text-modes.ts, components/text-keys.tsx). None by
 *   default; the Emacs and Vim presets give them keys, and there they win over the app's keys while
 *   you type. Text keys are per mode (`text:<action>@<mode>`), and may be chords ("G G").
 */
export type KeyScope = "global" | "list" | "find" | "palette" | "outline" | "desktop" | "text" | "grid";

/** A key pressed: a browser's event, or any object that says as much. `target`: what had the focus, for the keys a text box keeps. */
export type KeyPress = Parameters<typeof comboOf>[0] & { target?: unknown };
export type TextTarget = { tagName?: string; isContentEditable?: boolean } | null | undefined;

export interface KeyAction {
  id: string;
  label: string;
  scope: KeyScope;
  defaults: Combo[];
  /** keys a text-box preset gives it (instead of `defaults`) */
  presets?: Partial<Record<TextPreset, Combo[]>>;
  /** in a browser: the preset's keys instead of ones the browser keeps for itself (Ctrl+W closes the tab) */
  inBrowser?: Partial<Record<TextPreset, Combo[]>>;
  /**
   * The same move as this one, which has the keys: a grid's cursor and the outline's selecting move with
   * the list's keys, so one key means one move everywhere (the user's rule, 14 Dec 2026). Not shown or
   * changed on its own in Keyboard shortcuts.
   */
  same?: string;
  /** actions that mean the same in different places (next match: in a view's search, in the palette's tree): one key for them is no clash */
  kin?: string;
}

/** How text boxes take keys: the browser's own (default), Emacs's (a mark, a kill ring…) or Vim's (modes, operators). */
export type TextPreset = "default" | "emacs" | "vim";
export const TEXT_PRESETS: { id: TextPreset; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "emacs", label: "Emacs" },
  { id: "vim", label: "Vim" },
];

const text = (id: string, label: string, emacs: Combo[] = [], emacsInBrowser?: Combo[]): KeyAction => ({
  id: `text:${id}`,
  label,
  scope: "text",
  defaults: [],
  presets: { emacs },
  ...(emacsInBrowser && { inBrowser: { emacs: emacsInBrowser } }),
});
/** Editing keys in text boxes; Emacs's own keys, except where a browser or Windows keeps them. */
const TEXT_KEY_ACTIONS: KeyAction[] = [
  text("char-forward", "Forward a character", ["Ctrl+F"]),
  text("char-back", "Back a character", ["Ctrl+B"]),
  text("word-forward", "Forward a word", ["Alt+F"]),
  text("word-back", "Back a word", ["Alt+B"]),
  text("line-start", "Start of the line", ["Ctrl+A"]),
  text("line-end", "End of the line", ["Ctrl+E"]),
  text("text-start", "Start of the text", ["Alt+<"]),
  text("text-end", "End of the text", ["Alt+>"]),
  // a browser keeps Ctrl+N (new window), Ctrl+W (close the tab) and Ctrl+T (new tab): there, others (the user's choice, 11 Dec 2026)
  text("line-down", "Next line (one-line box: next row)", ["Ctrl+N"], ["Alt+N"]),
  text("line-up", "Previous line (one-line box: previous row)", ["Ctrl+P"], ["Alt+P"]),
  text("set-mark", "Set the mark (a region from it to the cursor)", ["Ctrl+Space"]),
  text("cancel", "Drop the mark", ["Ctrl+G"]),
  // Ctrl+X is a chord's start in the desktop app; a browser's Ctrl+X kills the region, so there it has none
  text("exchange", "Swap the cursor and the mark", ["Ctrl+X Ctrl+X"], []),
  text("delete-char", "Delete the next character", ["Ctrl+D"]),
  text("kill-word", "Kill to the end of the word", ["Alt+D"]),
  text("kill-word-back", "Kill back to the start of the word", ["Alt+Backspace"]),
  text("kill-line", "Kill to the end of the line", ["Ctrl+K"]),
  text("kill-region", "Kill the region", ["Ctrl+W"], ["Ctrl+X"]),
  text("copy-region", "Copy the region", ["Alt+W"]),
  text("yank", "Yank (put back the last kill)", ["Ctrl+Y"]),
  text("yank-pop", "Yank an earlier kill instead", ["Alt+Y"]),
  text("transpose", "Swap the two characters", ["Ctrl+T"], ["Alt+T"]),
  text("upcase-word", "Uppercase the word", ["Alt+U"]),
  text("downcase-word", "Lowercase the word", ["Alt+L"]),
  text("capitalize-word", "Capitalize the word", ["Alt+C"]),
  // Vim's (core/text-modes.ts): motions, operators and commands
  text("word-next", "Start of the next word"),
  text("word-end", "End of the word"),
  text("bigword-next", "Start of the next WORD (spaces only)"),
  text("bigword-back", "Back a WORD"),
  text("bigword-end", "End of the WORD"),
  text("line-first", "First non-blank of the line"),
  text("find-forward", "Find a character on the line"),
  text("find-back", "Find a character back"),
  text("till-forward", "Up to a character"),
  text("till-back", "Back up to a character"),
  text("find-repeat", "Repeat the find"),
  text("find-repeat-back", "Repeat the find, the other way"),
  text("op-delete", "Delete (then a motion; twice: the line)"),
  text("op-change", "Change (then a motion; twice: the line)"),
  text("op-copy", "Copy (then a motion; twice: the line)"),
  text("op-upcase", "Uppercase (then a motion)"),
  text("op-downcase", "Lowercase (then a motion)"),
  text("delete-char-back", "Delete the character before"),
  text("delete-to-end", "Delete to the end of the line"),
  text("change-to-end", "Change to the end of the line"),
  text("copy-line", "Copy the line"),
  text("substitute", "Replace the character, typing"),
  text("put-after", "Put after the cursor"),
  text("put-before", "Put before the cursor"),
  text("undo", "Undo in the box"),
  text("redo", "Redo in the box"),
  text("repeat", "Repeat the last change"),
  text("insert-before", "Type before the cursor"),
  text("insert-after", "Type after the cursor"),
  text("insert-line-start", "Type at the line's start"),
  text("insert-line-end", "Type at the line's end"),
  text("open-below", "New line below, typing"),
  text("open-above", "New line above, typing"),
  text("replace-char", "Replace the character"),
  text("join-lines", "Join with the next line"),
];

// ---- Vim's keys, per mode. Letters are their key ("W"), capitals with Shift ("Shift+G"), symbols as typed ("$").
const VIM_MOVES: Record<string, Combo[]> = {
  "char-back": ["H"],
  "char-forward": ["L"],
  "line-down": ["J"],
  "line-up": ["K"],
  "word-next": ["W"],
  "word-back": ["B"],
  "word-end": ["E"],
  "bigword-next": ["Shift+W"],
  "bigword-back": ["Shift+B"],
  "bigword-end": ["Shift+E"],
  "line-start": ["0"],
  "line-first": ["^"],
  "line-end": ["$"],
  "text-start": ["G G"],
  "text-end": ["Shift+G"],
  "find-forward": ["F"],
  "find-back": ["Shift+F"],
  "till-forward": ["T"],
  "till-back": ["Shift+T"],
  "find-repeat": [";"],
  "find-repeat-back": [","],
};
const VIM_KEYS: Record<string, Record<string, Combo[]>> = {
  normal: {
    ...VIM_MOVES,
    "op-delete": ["D"],
    "op-change": ["C"],
    "op-copy": ["Y"],
    "op-upcase": ["G Shift+U"],
    "op-downcase": ["G U"],
    "delete-char": ["X"],
    "delete-char-back": ["Shift+X"],
    "delete-to-end": ["Shift+D"],
    "change-to-end": ["Shift+C"],
    "copy-line": ["Shift+Y"],
    substitute: ["S"],
    "put-after": ["P"],
    "put-before": ["Shift+P"],
    undo: ["U"],
    redo: ["Ctrl+R"],
    repeat: ["."],
    "insert-before": ["I"],
    "insert-after": ["A"],
    "insert-line-start": ["Shift+I"],
    "insert-line-end": ["Shift+A"],
    "open-below": ["O"],
    "open-above": ["Shift+O"],
    "replace-char": ["R"],
    "join-lines": ["Shift+J"],
    "mode-visual": ["V"],
  },
  insert: { "mode-normal": ["Esc"] },
  visual: {
    ...VIM_MOVES,
    "op-delete": ["D", "X"],
    "op-change": ["C", "S"],
    "op-copy": ["Y"],
    "op-upcase": ["Shift+U"],
    "op-downcase": ["U"],
    "put-after": ["P"],
    exchange: ["O"],
    "mode-normal": ["Esc", "V"],
  },
};

const SCOPE_ACTIONS: KeyAction[] = [
  { id: "palette-open", label: "Open tasks and commands", scope: "global", defaults: ["Ctrl+K", "/"] },
  // Alt+X too: Emacs's M-x, and it still works in a text box where the Emacs preset takes Ctrl+K
  { id: "palette-commands", label: "Open straight into commands (>)", scope: "global", defaults: ["Ctrl+Shift+P", "Alt+X"] },
  // "$" as "/" opens it: outside text boxes; Ctrl+. anywhere
  { id: "palette-task", label: "Change the current task ($)", scope: "global", defaults: ["$", "Ctrl+."] },
  { id: "undo", label: "Undo", scope: "global", defaults: ["Ctrl+Z"] },
  { id: "redo", label: "Redo", scope: "global", defaults: ["Ctrl+Shift+Z", "Ctrl+Y"] },
  // moving around: ONE set of keys for every list, menu, grid, the outline, Today and Focus, Selection, rows of
  // buttons and any panel (lister.ts, roving.ts); changing one changes it everywhere (the user's rule, 14 Dec 2026).
  // Emacs and Vim add their own row keys: Ctrl+N / Ctrl+P (a browser keeps Ctrl+N: Alt+N / Alt+P there), J / K.
  { id: "list-down", label: "Next row (down; in a grid: later)", scope: "list", defaults: ["Down"], presets: { emacs: ["Down", "Ctrl+N"], vim: ["Down", "J"] }, inBrowser: { emacs: ["Down", "Alt+N"] } },
  { id: "list-up", label: "Previous row (up; in a grid: earlier)", scope: "list", defaults: ["Up"], presets: { emacs: ["Up", "Ctrl+P"], vim: ["Up", "K"] }, inBrowser: { emacs: ["Up", "Alt+P"] } },
  { id: "list-collapse", label: "Left (the one before in a row; folds a group; in a grid: a day back)", scope: "list", defaults: ["Left"], presets: { emacs: ["Left", "Ctrl+B"] }, inBrowser: { emacs: ["Left"] } },
  { id: "list-expand", label: "Right (the next in a row; unfolds a group; in a grid: a day on)", scope: "list", defaults: ["Right"], presets: { emacs: ["Right", "Ctrl+F"] }, inBrowser: { emacs: ["Right"] } },
  { id: "list-first", label: "First row (in a grid: the start of the day)", scope: "list", defaults: ["Home"] },
  { id: "list-last", label: "Last row (in a grid: the end of the day)", scope: "list", defaults: ["End"] },
  { id: "list-page-down", label: "A page down (in a grid of dates: a month on; the Week: a week)", scope: "list", defaults: ["PageDown"] },
  { id: "list-page-up", label: "A page up (in a grid of dates: a month back; the Week: a week)", scope: "list", defaults: ["PageUp"] },
  { id: "list-open", label: "Open or pick the row", scope: "list", defaults: ["Enter"] },
  // selecting several (the palette's tree, the outline, a grid's range).
  // Alt+Shift+↑↓ work everywhere (next to Alt+Shift+←→, nest / un-nest); plain Shift+↑↓ only outside
  // a text box, where they select text (the user's choice, 11 Dec 2026: see EXTEND_IN_TEXT)
  { id: "list-extend-up", label: "Select the row above too (in a grid: stretch the range up)", scope: "list", defaults: ["Alt+Shift+Up", "Shift+Up"] },
  { id: "list-extend-down", label: "Select the row below too (in a grid: stretch the range down)", scope: "list", defaults: ["Alt+Shift+Down", "Shift+Down"] },
  // one more at a time, as in Windows lists (the user's pick, 12 Dec 2026): Ctrl+arrows move without selecting, Ctrl+Shift+Space adds or removes the row
  { id: "list-cursor-up", label: "Up a row, keeping the selection", scope: "list", defaults: ["Ctrl+Up"] },
  { id: "list-cursor-down", label: "Down a row, keeping the selection", scope: "list", defaults: ["Ctrl+Down"] },
  { id: "list-toggle-one", label: "Select this row too, or not (Ctrl+click)", scope: "list", defaults: ["Ctrl+Shift+Space"] },
  // in the box of Find in this view, besides the key that opened it (next again) and F3 / Shift+F3 (the commands below).
  // Emacs's Ctrl+R only here, not app-wide: elsewhere a browser reloads with it, and Vim's normal mode redoes
  { id: "find-box-next", label: "Next match", scope: "find", defaults: ["Enter"], kin: "next-match" },
  { id: "find-box-prev", label: "Previous match", scope: "find", defaults: ["Shift+Enter"], presets: { emacs: ["Shift+Enter", "Ctrl+R"] }, kin: "prev-match" },
  { id: "find-box-match", label: "Put the keys on the match, the search staying", scope: "find", defaults: ["Down"] },
  { id: "date-browse", label: "In a date box that can follow: browse events and markers", scope: "palette", defaults: ["F4"] },
  { id: "palette-actions", label: "Actions on the row", scope: "palette", defaults: ["Tab"] },
  { id: "palette-bind", label: "Add a key to the command (on its row)", scope: "palette", defaults: ["Ctrl+Shift+K"] },
  { id: "palette-back", label: "Back from actions", scope: "palette", defaults: ["Shift+Tab", "Esc"] },
  { id: "palette-add", label: "Add mode on or off", scope: "palette", defaults: ["Ctrl+Enter"] },
  // with the Emacs preset these leave Ctrl+E and Ctrl+G, which edit the search there (the user's choice, 11 Dec 2026)
  { id: "palette-tree", label: "Tree mode on or off", scope: "palette", defaults: ["Ctrl+E"], presets: { emacs: ["Ctrl+Shift+E"] } },
  { id: "palette-next-match", label: "Next match (tree mode)", scope: "palette", defaults: ["Ctrl+G", "F3"], presets: { emacs: ["Ctrl+S", "F3"] }, kin: "next-match" },
  { id: "palette-prev-match", label: "Previous match (tree mode)", scope: "palette", defaults: ["Ctrl+Shift+G", "Shift+F3"], presets: { emacs: ["Ctrl+R", "Shift+F3"] }, kin: "prev-match" },
  { id: "outline-new", label: "New task below (while naming one: keep the name first)", scope: "outline", defaults: ["Shift+Enter"] },
  { id: "outline-indent", label: "Nest under the task above", scope: "outline", defaults: ["Tab"] },
  { id: "outline-outdent", label: "Un-nest", scope: "outline", defaults: ["Shift+Tab"] },
  // the moving keys' (above), in the outline
  { id: "outline-extend-up", label: "Select the task above too", scope: "outline", defaults: [], same: "list-extend-up" },
  { id: "outline-extend-down", label: "Select the task below too", scope: "outline", defaults: [], same: "list-extend-down" },
  { id: "outline-cursor-up", label: "Up a task, keeping the selection", scope: "outline", defaults: [], same: "list-cursor-up" },
  { id: "outline-cursor-down", label: "Down a task, keeping the selection", scope: "outline", defaults: [], same: "list-cursor-down" },
  { id: "outline-toggle-one", label: "Select this task too, or not (Ctrl+click)", scope: "outline", defaults: [], same: "list-toggle-one" },
  // grids: one vocabulary for every grid (the user's rule: the same key means the same thing everywhere)
  // the cursor moves with the moving keys (above): Next row is a grid's down, Left a day back…
  { id: "grid-left", label: "Cursor left (a day back)", scope: "grid", defaults: [], same: "list-collapse" },
  { id: "grid-right", label: "Cursor right (a day on)", scope: "grid", defaults: [], same: "list-expand" },
  { id: "grid-up", label: "Cursor up (earlier)", scope: "grid", defaults: [], same: "list-up" },
  { id: "grid-down", label: "Cursor down (later)", scope: "grid", defaults: [], same: "list-down" },
  { id: "grid-extend-left", label: "Stretch the range left", scope: "grid", defaults: ["Shift+Left"] },
  { id: "grid-extend-right", label: "Stretch the range right", scope: "grid", defaults: ["Shift+Right"] },
  { id: "grid-extend-up", label: "Stretch the range up", scope: "grid", defaults: [], same: "list-extend-up" },
  { id: "grid-extend-down", label: "Stretch the range down", scope: "grid", defaults: [], same: "list-extend-down" },
  { id: "grid-start", label: "Cursor to the start of the day", scope: "grid", defaults: [], same: "list-first" },
  { id: "grid-end", label: "Cursor to the end of the day", scope: "grid", defaults: [], same: "list-last" },
  { id: "grid-page-up", label: "A month back (Calendar, Timeline), a week back (Week)", scope: "grid", defaults: [], same: "list-page-up" },
  { id: "grid-page-down", label: "A month on (Calendar, Timeline), a week on (Week)", scope: "grid", defaults: [], same: "list-page-down" },
  { id: "grid-move-up", label: "Move the item earlier (a block, on the Week or in Today: 15 minutes)", scope: "grid", defaults: ["Alt+Up"] },
  { id: "grid-move-down", label: "Move the item later", scope: "grid", defaults: ["Alt+Down"] },
  { id: "grid-move-left", label: "Move the item a day back", scope: "grid", defaults: ["Alt+Left"] },
  { id: "grid-move-right", label: "Move the item a day on", scope: "grid", defaults: ["Alt+Right"] },
  { id: "grid-apply", label: "Apply: paint or add over the range, place a moved block, or open it", scope: "grid", defaults: ["Space", "Enter"] },
  { id: "grid-cancel", label: "Drop the range, or put a moved block back", scope: "grid", defaults: ["Esc"] },
  // the graph (Graph): arrows move between items, Enter opens one, Space folds a group
  { id: "graph-link", label: "Graph: link from this item (then pick the one that waits, Enter)", scope: "grid", defaults: ["L"] },
  { id: "graph-next-link", label: "Graph: pick the item's next link (Delete removes it)", scope: "grid", defaults: ["N"] },
  { id: "graph-prev-link", label: "Graph: pick the item's previous link", scope: "grid", defaults: ["Shift+N"] },
  { id: "desktop-capture", label: "Quick add (from any app)", scope: "desktop", defaults: ["Ctrl+Alt+Space"] },
  { id: "desktop-peek", label: "Peek today (from any app)", scope: "desktop", defaults: ["Ctrl+Alt+T"] },
];

/**
 * Every palette command can have keys too: none by default, except the task moves (on the task
 * selected in Tasks or open in its panel; in the outline and the palette's tree, the
 * row's task).
 */
const COMMAND_DEFAULTS: Record<string, Combo[]> = {
  // getting around (the user's go-ahead, 11 Dec 2026): Alt+1–4 the layouts, F6 between the panels
  "view-today": ["Alt+1"],
  "view-plan": ["Alt+2"],
  "view-schedule": ["Alt+3"],
  "view-review": ["Alt+4"],
  "area-next": ["F6"],
  "area-prev": ["Shift+F6"],
  "area-topbar": ["F10"],
  // panels and tabs (dock.ts, 12 Dec 2026): Alt, as a browser keeps Ctrl+Tab and Ctrl+W
  // as Chrome's Ctrl+number (the focused panel's tabs)
  "tab-1": ["Ctrl+1"],
  "tab-2": ["Ctrl+2"],
  "tab-3": ["Ctrl+3"],
  "tab-4": ["Ctrl+4"],
  // searches the view you're in (view-find.tsx), and pressed again goes to the next match; Ctrl+S with the Emacs keys, where Ctrl+F is Right
  "find-in-view": ["Ctrl+F"],
  "find-next": ["F3"],
  "find-prev": ["Shift+F3"],
  "tab-next": ["Alt+]"],
  "tab-prev": ["Alt+["],
  "tab-move-next": ["Alt+}"],
  "tab-move-prev": ["Alt+{"],
  "panel-split-right": ["Alt+\\"],
  "panel-split-down": ["Alt+-"],
  "tab-new": ["Alt+T"],
  "tab-close": ["Alt+W"],
  "panel-close-others": ["Alt+Shift+W"],
  // the File menu's, as desktop apps have them (shown in the menu, as File Pilot does): Shift+S as "save as", since the plan saves itself
  import: ["Ctrl+O"],
  export: ["Ctrl+Shift+S"],
  "task-move-up": ["Alt+Up"],
  "task-move-down": ["Alt+Down"],
  "task-nest": ["Alt+Shift+Right"],
  "task-unnest": ["Alt+Shift+Left"],
  "task-group": ["Alt+G"],
  "task-rename": ["F2"],
  // C as collapse, with Shift every group (user, 31 Dec 2026); Left and Right fold and unfold too, on the rows
  "task-fold": ["C"],
  "tasks-fold-all": ["Shift+C"],
  // single letters: only outside text boxes (the user's choice, 10 Dec 2026)
  "task-open": ["O"],
  "task-details": ["Shift+O"],
  "task-done": ["D"],
  "task-essential": ["E"],
  "task-find": ["F"],
  "task-project": ["P"],
  "task-delete": ["Delete"],
  // the task's status and deadline (user's go-ahead, 10 Dec 2026): N planned (next), I inbox, L backlog (later), X dropped, W a week
  "task-status-next": ["N"],
  "task-status-inbox": ["I"],
  "task-status-backlog": ["L"],
  "task-status-dropped": ["X"],
  "task-deadline-week": ["W"],
  // Today's current block: Shift and a letter (D done, P partly, S skipped, T its time); also only outside text boxes
  "block-done": ["Shift+D"],
  "block-partial": ["Shift+P"],
  "block-skip": ["Shift+S"],
  "block-fix": ["Shift+T"],
  // List days and the timer (the user's go-ahead, 24 Dec 2026): S starts and stops, H "I have…", the list's numbers switch, with Shift one more, 0 not sure
  "timer-toggle": ["S"],
  "day-have": ["H"],
  // a tomato: the pomodoro, on or off from any view
  "pomodoro-toggle": ["T"],
  "timer-unsure": ["0"],
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [[`timer-${i + 1}`, [`${i + 1}`]], [`timer-add-${i + 1}`, [`Shift+${i + 1}`]]]).flat()),
  // every block of the task (block-marks.ts): B, Shift+B for every repeat; . and , to the next and the one before
  "marks-task": ["B"],
  "marks-series": ["Shift+B"],
  "marks-next": ["."],
  "marks-prev": [","],
};
const COMMAND_ACTIONS: KeyAction[] = COMMANDS.filter((c) => !["undo-plan", "redo-plan", "add"].includes(c.id)).map((c) => ({
  id: `cmd:${c.id}`,
  label: c.title,
  scope: "global",
  defaults: COMMAND_DEFAULTS[c.id] ?? [],
  ...(c.id === "find-in-view" && { presets: { emacs: ["Ctrl+S"] }, kin: "next-match" }),
  ...(c.id === "find-next" && { kin: "next-match" }),
  ...(c.id === "find-prev" && { kin: "prev-match" }),
}));

export const KEY_ACTIONS: KeyAction[] = [...SCOPE_ACTIONS, ...COMMAND_ACTIONS, ...TEXT_KEY_ACTIONS];
const BY_ID = new Map(KEY_ACTIONS.map((a) => [a.id, a]));

/** "text:kill-line@normal" → the action and the mode; other ids have no mode. */
function splitId(id: string): { base: string; mode: string | null } {
  const at = id.startsWith("text:") ? id.lastIndexOf("@") : -1;
  return at < 0 ? { base: id, mode: null } : { base: id.slice(0, at), mode: id.slice(at + 1) };
}
/** An action by id, a mode's "go to" action included ("text:mode-normal"). */
function actionById(id: string): KeyAction | undefined {
  const { base } = splitId(id);
  const a = BY_ID.get(base);
  if (a) return a;
  const m = /^text:mode-(.+)$/.exec(base);
  const mode = m && textSetup().modes.find((x) => x.id === m[1]);
  return mode ? { id: base, label: `Go to ${mode.name} mode`, scope: "text", defaults: [] } : undefined;
}
/** The text actions for the dialog: every editing action, then one "go to" per mode. */
export function textActions(): KeyAction[] {
  return [...TEXT_KEY_ACTIONS, ...textSetup().modes.map((m) => actionById(`text:mode-${m.id}`)!)];
}

export const SCOPE_LABEL: Record<KeyScope, string> = {
  global: "Anywhere in the app",
  list: "Moving around (everywhere: lists, menus, grids, the outline, Today, Focus, rows of buttons)",
  find: "In the box of Find in this view",
  palette: "Tasks and commands (Ctrl+K)",
  outline: "the Tasks outline",
  desktop: "Anywhere on the computer (desktop app)",
  text: "Editing in text boxes",
  grid: "Grids (Routine's week, the timeline, Dates, the calendar, the graph, the weekday bars)",
};

// ---- the store: changes on this device, shared by every part of the page

const STORAGE_KEY = "shed.keys";
type Overrides = Record<string, Combo[]>;
let overrides: Overrides | null = null;
let version = 0;
const { subscribe, changed } = createListeners();

function load(): Overrides {
  if (overrides) return overrides;
  try {
    const raw = kept.get(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : {};
    overrides = {};
    if (v && typeof v === "object")
      for (const [raw, list] of Object.entries(v)) {
        // text keys from before modes were one mode's: the first
        const id = raw.startsWith("text:") && !raw.includes("@") ? `${raw}@edit` : raw;
        const { base } = splitId(id);
        if ((BY_ID.has(base) || base.startsWith("text:mode-")) && Array.isArray(list)) overrides[id] = list.map((c) => normalizeChord(String(c))).filter((c): c is Combo => !!c);
      }
  } catch {
    overrides = {};
  }
  return overrides;
}

function save(next: Overrides) {
  overrides = next;
  version++;
  try {
    kept.set(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // private mode: this session only
  }
  changed();
}

onChangedOutside((key) => {
  if (key !== STORAGE_KEY && key !== PRESET_KEY && key !== SETUP_KEY) return;
  overrides = null;
  preset = null;
  setup = undefined;
  version++;
  changed();
});

// ---- the text-box preset, on this device too

const PRESET_KEY = "shed.textKeys";
let preset: TextPreset | null = null;
export function textPreset(): TextPreset {
  if (preset) return preset;
  try {
    const v = kept.get(PRESET_KEY);
    preset = TEXT_PRESETS.some((p) => p.id === v) ? (v as TextPreset) : "default";
  } catch {
    preset = "default";
  }
  return preset;
}
/** Switch the preset; text keys changed by hand, and modes added or changed, go back to the new preset's. */
export function setTextPreset(p: TextPreset) {
  preset = p;
  try {
    kept.set(PRESET_KEY, p);
    kept.remove(SETUP_KEY);
  } catch {
    // this session only
  }
  setup = null;
  const next = { ...load() };
  for (const id of Object.keys(next)) if (id.startsWith("text:")) delete next[id];
  save(next);
}

// ---- modes and the mark (core/text-modes.ts): the preset's, or changed on this device

const SETUP_KEY = "shed.textModes";
export interface TextSetup {
  modes: ModeDef[];
  start: string;
  mark: boolean;
}
const EDIT_MODE: ModeDef = { id: "edit", name: "Editing", types: true, selects: false, cursor: "bar" };
function presetSetup(p: TextPreset): TextSetup {
  if (p === "vim")
    return {
      modes: [
        { id: "normal", name: "Normal", types: false, selects: false, cursor: "block" },
        { id: "insert", name: "Insert", types: true, selects: false, cursor: "bar" },
        { id: "visual", name: "Visual", types: false, selects: true, cursor: "block" },
      ],
      // a box starts typing (quick add, the palette): Esc goes to normal
      start: "insert",
      mark: false,
    };
  return { modes: [EDIT_MODE], start: "edit", mark: p === "emacs" };
}
/** undefined: not read yet; null: the preset's */
let setup: TextSetup | null | undefined;
function readSetup(): TextSetup | null {
  try {
    const raw = kept.get(SETUP_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<TextSetup>) : null;
    if (!v || !Array.isArray(v.modes) || v.modes.length === 0) return null;
    const modes = v.modes.filter((m): m is ModeDef => !!m && typeof m.id === "string" && typeof m.name === "string").map((m) => ({ ...m, types: !!m.types, selects: !!m.selects, cursor: (["bar", "block", "underline"] as const).includes(m.cursor) ? m.cursor : "bar" }));
    if (!modes.length) return null;
    return { modes, start: modes.some((m) => m.id === v.start) ? v.start! : modes[0].id, mark: !!v.mark };
  } catch {
    return null;
  }
}
export function textSetup(): TextSetup {
  if (setup === undefined) setup = readSetup();
  return setup ?? presetSetup(textPreset());
}
/** Whether the modes or the mark differ from the preset's. */
export function setupChanged(): boolean {
  textSetup();
  return !!setup;
}
function saveSetup(next: TextSetup) {
  setup = JSON.stringify(next) === JSON.stringify(presetSetup(textPreset())) ? null : next;
  try {
    if (setup) kept.set(SETUP_KEY, JSON.stringify(setup));
    else kept.remove(SETUP_KEY);
  } catch {
    // this session only
  }
  version++;
  changed();
}
/** A new mode that doesn't type, with no keys yet (give "Go to" keys to reach it). Returns its id. */
export function addTextMode(name: string): string {
  const cur = textSetup();
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mode";
  let id = base;
  for (let n = 2; cur.modes.some((m) => m.id === id); n++) id = `${base}-${n}`;
  saveSetup({ ...cur, modes: [...cur.modes, { id, name: name.trim() || "Mode", types: false, selects: false, cursor: "block" }] });
  return id;
}
/** Remove a mode and its keys (never the last one). */
export function removeTextMode(id: string) {
  const cur = textSetup();
  if (cur.modes.length <= 1) return;
  const modes = cur.modes.filter((m) => m.id !== id);
  const next = { ...load() };
  for (const k of Object.keys(next)) if (k.endsWith(`@${id}`) || k.startsWith(`text:mode-${id}@`)) delete next[k];
  save(next);
  saveSetup({ ...cur, modes, start: cur.start === id ? modes[0].id : cur.start });
}
export function updateTextMode(id: string, patch: Partial<Omit<ModeDef, "id">>) {
  const cur = textSetup();
  saveSetup({ ...cur, modes: cur.modes.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
}
export const setStartMode = (id: string) => saveSetup({ ...textSetup(), start: id });
export const setMarkOn = (mark: boolean) => saveSetup({ ...textSetup(), mark });

/** A text action's keys in a mode before any change: Vim's table, or Emacs's (one mode); a mode of your own starts with none. */
function textDefaults(base: string, mode: string): Combo[] {
  const p = textPreset();
  const action = base.slice(5);
  if (p === "vim") return VIM_KEYS[mode]?.[action] ?? [];
  if (mode !== "edit") return [];
  const a = BY_ID.get(base);
  return (a && ((!onDesktop() && a.inBrowser?.[p]) || a.presets?.[p])) || [];
}

/** An action's keys before any change on this device: its preset's when the preset has its own, in a browser without the keys the browser keeps. A text action's, in the mode given (else the first). */
export function defaultKeys(a: KeyAction, mode?: string): Combo[] {
  if (a.scope === "text") return textDefaults(a.id, mode ?? textSetup().modes[0].id);
  const p = textPreset();
  return (!onDesktop() && a.inBrowser?.[p]) || a.presets?.[p] || a.defaults;
}
/** The default keys of an id, "text:…@mode" included. */
export function defaultKeysOf(id: string): Combo[] {
  const { base, mode } = splitId(id);
  const a = actionById(base);
  return a ? defaultKeys(a, mode ?? undefined) : [];
}

/** The preset's keys a browser keeps, and the ones used instead here ("Ctrl+W → Ctrl+X"); none in the desktop app. */
export function presetSwaps(): { label: string; from: Combo[]; to: Combo[] }[] {
  const p = textPreset();
  if (onDesktop()) return [];
  return KEY_ACTIONS.flatMap((a) => {
    const kept = a.inBrowser?.[p];
    const own = a.presets?.[p];
    if (!kept || !own) return [];
    // only what differs (Next row keeps Down: Ctrl+N → Alt+N)
    const from = own.filter((k) => !kept.includes(k));
    return from.length ? [{ label: a.label, from, to: kept.filter((k) => !own.includes(k)) }] : [];
  });
}

/** A text id without a mode means the first mode (setting) or every mode (reading). */
const textModes = () => textSetup().modes.map((m) => m.id);
const withMode = (id: string) => (id.startsWith("text:") && !id.includes("@") ? `${id}@${textModes()[0]}` : id);

/** The keys of an action now (the defaults unless changed on this device). A text action without a mode: its keys in every mode. */
export function keysFor(id: string): Combo[] {
  if (id.startsWith("text:") && !id.includes("@")) return [...new Set(textModes().flatMap((m) => keysFor(`${id}@${m}`)))];
  const same = BY_ID.get(id)?.same;
  if (same) return keysFor(same);
  return load()[id] ?? defaultKeysOf(id);
}

export const isChanged = (id: string) => (id.startsWith("text:") && !id.includes("@") ? textModes().some((m) => load()[`${id}@${m}`] !== undefined) : load()[id] !== undefined);

export function setKeys(rawId: string, keys: Combo[]) {
  const id = BY_ID.get(rawId)?.same ?? withMode(rawId);
  const a = actionById(id);
  if (!a) return;
  const next = { ...load() };
  const d = defaultKeysOf(id);
  const same = keys.length === d.length && keys.every((k, i) => k === d[i]);
  if (same) delete next[id];
  else next[id] = keys;
  save(next);
}

export function resetKeys(id?: string) {
  if (id === undefined) {
    preset = "default";
    setup = null;
    try {
      kept.remove(PRESET_KEY);
      kept.remove(SETUP_KEY);
    } catch {
      // nothing kept
    }
    return save({});
  }
  const next = { ...load() };
  if (id.startsWith("text:") && !id.includes("@")) for (const m of textModes()) delete next[`${id}@${m}`];
  else delete next[id];
  save(next);
}

// ---- reading text keys: a key or a chord, in a mode

let chordTable: { version: number; byMode: Map<string, { parts: string[]; action: string }[]> } | null = null;
function bindingsIn(mode: string) {
  if (!chordTable || chordTable.version !== version) chordTable = { version, byMode: new Map() };
  let list = chordTable.byMode.get(mode);
  if (!list) {
    list = [];
    for (const a of textActions()) for (const c of keysFor(`${a.id}@${mode}`)) list.push({ parts: c.split(" "), action: a.id.slice(5) });
    chordTable.byMode.set(mode, list);
  }
  return list;
}
/** The text action for these keys in a mode, "prefix" when they start a longer chord, or null. A whole binding wins over a longer chord. */
export function resolveText(mode: string, keys: Key[]): string | "prefix" | null {
  let prefix = false;
  for (const b of bindingsIn(mode)) {
    if (b.parts.length < keys.length) continue;
    if (!keys.every((k, i) => b.parts[i] === k.combo || (!!k.symbol && b.parts[i] === k.symbol))) continue;
    if (b.parts.length === keys.length) return b.action;
    prefix = true;
  }
  return prefix ? "prefix" : null;
}

/** "ctrl+x ctrl+x" → "Ctrl+X Ctrl+X": keys one after another, separated by spaces. */
export function normalizeChord(text: string): Combo | null {
  const parts = text.trim().replace(/\s*\+\s*/g, "+").split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  const out = parts.map((p) => normalizeCombo(p));
  return out.every(Boolean) ? out.join(" ") : null;
}

/**
 * The keys for drawing (the dialog, hints that show keys; `useKeymap` in React): a new object for each version, so
 * views reading through it update (a bare `keysText("…")` in a render would be cached by the
 * React Compiler, whose inputs it can't see change).
 */
export const keymapNow = (v = version) => ({
  version: v,
  keys: keysFor,
  text: keysText,
  changed: isChanged,
  anyChanged: () => textPreset() !== "default" || setupChanged() || Object.keys(load()).length > 0,
  preset: textPreset,
  setup: textSetup,
  swaps: presetSwaps,
  clashes,
  hiddenBy,
  trouble: () => hotkeyProblems,
});
/** Counts the changes. */
export const keymapVersion = () => version;

/** The keys changed, here or in another tab. */
export const onKeymapChange = subscribe;

/** The key pressed, as the keys are written ("Ctrl+Shift+P"); null for a modifier alone. */
export const keyPressed = (e: KeyPress): Combo | null => comboOf(e);
/** Keys typed for an action ("ctrl+p"; a text key can be a chord, "g g"); null when they can't be read. */
export const readKeys = (text: string, scope: KeyScope): Combo | null => (scope === "text" ? normalizeChord(text) : normalizeCombo(text));
/** The key of a desktop action, as the system takes it. */
export const systemKey = (id: string) => toAccelerator(keysFor(id)[0] ?? BY_ID.get(id)!.defaults[0]);
/** The key pressed at a command's key (`at`, or to "add" one): it takes that place, or Delete there removes it. What to say of it; undefined when it had that key already. */
export function bindKey(id: string, at: "add" | Combo, c: Combo): string | null | undefined {
  const keys = keysFor(id);
  const without = keys.filter((k) => k !== at);
  if (at !== "add" && (c === "Delete" || c === "Backspace")) {
    setKeys(id, without);
    return `${at} removed`;
  }
  if (keys.includes(c) && c !== at) return undefined;
  const i = at === "add" ? keys.length : keys.indexOf(at);
  setKeys(id, [...without.slice(0, i), c, ...without.slice(i)]);
  const other = clashes(id, c);
  return other.length ? `${c} is also “${other.map((o) => o.label).join("”, “")}”` : null;
}

/** Whether this key event is one of the action's keys. */
export function isKey(e: KeyPress, id: string): boolean {
  const c = comboOf(e);
  return !!c && keysFor(id).includes(c);
}

/** A key that also works in a text field (with Ctrl or Alt, F2…): not one that types. */
export const worksInFields = (e: KeyPress) => worksWhileTyping(comboOf(e) ?? "");
/** A key with Ctrl, Alt or Cmd held. */
export const withModifier = (e: KeyPress) => hasCommandModifier(comboOf(e) ?? "");

/** The first action of `scope` this event is a key of (for global handlers: also "cmd:…"). */
export function actionOf(e: KeyPress, scope: KeyScope, typing = false): string | null {
  const c = comboOf(e);
  if (!c || (typing && scope === "global" && !worksWhileTyping(c))) return null;
  for (const a of KEY_ACTIONS) if (a.scope === scope && keysFor(a.id).includes(c)) return a.id;
  return null;
}

/**
 * Selecting more tasks from inside a text box (an outline name, the tree's search): only with a key
 * that works while typing (Alt+Shift+↑↓ by default). Plain Shift+↑↓ there select text, as in any
 * text box (the user's choice, 11 Dec 2026).
 */
export function extendFromText(e: KeyPress): boolean {
  const t = e.target as TextTarget;
  const inText = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  const c = comboOf(e);
  return !inText || (!!c && worksWhileTyping(c));
}

/** Scopes that work at the same time: a key in one of a group shadows the other. The moving keys (list) work in the palette, the outline and grids too. */
const TOGETHER: KeyScope[][] = [["global"], ["list", "palette"], ["list", "outline"], ["list", "grid"], ["find"], ["desktop"], ["text"]];
const together = (a: KeyScope, b: KeyScope) => a === b || TOGETHER.some((g) => g.includes(a) && g.includes(b));

/** Other actions using the same key where it would clash (same group, or a global key with Ctrl/Alt, which works everywhere). Text keys: see `hiddenBy`. */
export function clashes(rawId: string, combo: Combo): KeyAction[] {
  const id = BY_ID.get(rawId)?.same ?? rawId;
  const me = BY_ID.get(id);
  if (!me) return [];
  return KEY_ACTIONS.filter(
    (a) =>
      a.id !== id &&
      !a.same &&
      !(me.kin && me.kin === a.kin) &&
      keysFor(a.id).includes(combo) &&
      (together(me.scope, a.scope) ||
        (me.scope !== "desktop" && me.scope !== "text" && a.scope === "global" && hasCommandModifier(combo)) ||
        (a.scope !== "desktop" && a.scope !== "text" && me.scope === "global" && hasCommandModifier(combo))),
  );
}

/**
 * The app's keys a text key hides while you type in a box (the text key wins there: Emacs's
 * Ctrl+K kills the line instead of opening the palette), and the reverse for an app action.
 */
export function hiddenBy(id: string, combo: Combo): KeyAction[] {
  const me = BY_ID.get(id);
  if (!me || me.scope === "desktop") return [];
  const typedIn = (a: KeyAction) => a.scope === "list" || a.scope === "find" || a.scope === "palette" || a.scope === "outline" || (a.scope === "global" && hasCommandModifier(combo));
  return KEY_ACTIONS.filter((a) => a.id !== id && !a.same && keysFor(a.id).includes(combo) && (me.scope === "text" ? typedIn(a) : a.scope === "text" && typedIn(me)));
}

/** Desktop keys the system wouldn't take (another app has them), from the shell; shown in the dialog. */
let hotkeyProblems: string[] = [];
export const hotkeyTrouble = () => hotkeyProblems;
export function setHotkeyTrouble(p: string[]) {
  hotkeyProblems = p;
  version++;
  changed();
}

/** Keys as a short hint ("Ctrl+K or /"), "" when none. */
export const keysText = (id: string) => keysFor(id).join(" or ");
