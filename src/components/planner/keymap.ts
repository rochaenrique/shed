"use client";

import { useMemo, useSyncExternalStore } from "react";
import { comboOf, hasCommandModifier, normalizeCombo, worksWhileTyping, type Combo } from "@/core/keys";
import type { TextAction } from "@/core/text-edit";
import { COMMANDS } from "./commands";

/**
 * The app's keyboard shortcuts: each action, where it works, and its keys. The defaults
 * are below; changes are kept on this device (localStorage), so the desktop app and a
 * browser can each have their own. Edited in the Keyboard shortcuts dialog (keys-dialog.tsx).
 *
 * Where an action works:
 * - global: anywhere in the app. Keys without Ctrl or Alt (single letters) are ignored while typing in a field; F-keys still work.
 * - list: in a search list (Ctrl+K, the Big 3 picker, "Waits for"…), with the cursor in its box.
 * - palette: the task browser (Ctrl+K) on top of the list keys.
 * - outline: a task's name in Plan → Projects.
 * - desktop: anywhere on the computer, while the desktop app runs.
 * - grid: a grid with a cursor cell (Schedule → Routine's week; later the timeline and the calendar).
 * - text: in any text box (core/text-edit.ts, components/text-keys.tsx). None by default; the
 *   Emacs preset gives them keys, and there they win over the app's keys while you type.
 */
export type KeyScope = "global" | "list" | "palette" | "outline" | "desktop" | "text" | "grid";

export interface KeyAction {
  id: string;
  label: string;
  scope: KeyScope;
  defaults: Combo[];
  /** keys a text-box preset gives it (instead of `defaults`) */
  presets?: Partial<Record<TextPreset, Combo[]>>;
  /** in a browser: the preset's keys instead of ones the browser keeps for itself (Ctrl+W closes the tab) */
  inBrowser?: Partial<Record<TextPreset, Combo[]>>;
}

/** How text boxes take keys: the browser's own (default), or Emacs's (a mark, a kill ring…). Vim comes next. */
export type TextPreset = "default" | "emacs";
export const TEXT_PRESETS: { id: TextPreset; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "emacs", label: "Emacs" },
];

const text = (id: TextAction, label: string, emacs: Combo[], emacsInBrowser?: Combo[]): KeyAction => ({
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
  text("exchange", "Swap the cursor and the mark", []),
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
];

const SCOPE_ACTIONS: KeyAction[] = [
  { id: "palette-open", label: "Open tasks and commands", scope: "global", defaults: ["Ctrl+K", "/"] },
  // Alt+X too: Emacs's M-x, and it still works in a text box where the Emacs preset takes Ctrl+K
  { id: "palette-commands", label: "Open straight into commands (>)", scope: "global", defaults: ["Ctrl+Shift+P", "Alt+X"] },
  { id: "undo", label: "Undo", scope: "global", defaults: ["Ctrl+Z"] },
  { id: "redo", label: "Redo", scope: "global", defaults: ["Ctrl+Shift+Z", "Ctrl+Y"] },
  { id: "list-down", label: "Next row", scope: "list", defaults: ["Down"] },
  { id: "list-up", label: "Previous row", scope: "list", defaults: ["Up"] },
  { id: "list-open", label: "Open or pick the row", scope: "list", defaults: ["Enter"] },
  { id: "list-expand", label: "Unfold a series", scope: "list", defaults: ["Right"] },
  { id: "list-collapse", label: "Fold a series", scope: "list", defaults: ["Left"] },
  // selecting several tasks (the palette's tree); the outline has its own, with the same keys.
  // Alt+Shift+↑↓ work everywhere (next to Alt+Shift+←→, nest / un-nest); plain Shift+↑↓ only outside
  // a text box, where they select text (the user's choice, 11 Dec 2026: see EXTEND_IN_TEXT)
  { id: "list-extend-up", label: "Select the row above too (tree)", scope: "list", defaults: ["Alt+Shift+Up", "Shift+Up"] },
  { id: "list-extend-down", label: "Select the row below too (tree)", scope: "list", defaults: ["Alt+Shift+Down", "Shift+Down"] },
  { id: "palette-actions", label: "Actions on the row", scope: "palette", defaults: ["Tab"] },
  { id: "palette-back", label: "Back from actions", scope: "palette", defaults: ["Shift+Tab", "Esc"] },
  { id: "palette-add", label: "Add mode on or off", scope: "palette", defaults: ["Ctrl+Enter"] },
  // with the Emacs preset these leave Ctrl+E and Ctrl+G, which edit the search there (the user's choice, 11 Dec 2026)
  { id: "palette-tree", label: "Tree mode on or off", scope: "palette", defaults: ["Ctrl+E"], presets: { emacs: ["Ctrl+Shift+E"] } },
  { id: "palette-next-match", label: "Next match (tree mode)", scope: "palette", defaults: ["Ctrl+G", "F3"], presets: { emacs: ["F3"] } },
  { id: "palette-prev-match", label: "Previous match (tree mode)", scope: "palette", defaults: ["Ctrl+Shift+G", "Shift+F3"], presets: { emacs: ["Shift+F3"] } },
  { id: "outline-new", label: "New task below", scope: "outline", defaults: ["Enter"] },
  { id: "outline-indent", label: "Nest under the task above", scope: "outline", defaults: ["Tab"] },
  { id: "outline-outdent", label: "Un-nest", scope: "outline", defaults: ["Shift+Tab"] },
  { id: "outline-extend-up", label: "Select the task above too", scope: "outline", defaults: ["Alt+Shift+Up", "Shift+Up"] },
  { id: "outline-extend-down", label: "Select the task below too", scope: "outline", defaults: ["Alt+Shift+Down", "Shift+Down"] },
  // grids: one vocabulary for every grid (the user's rule: the same key means the same thing everywhere)
  { id: "grid-left", label: "Cursor left (a day back)", scope: "grid", defaults: ["Left"] },
  { id: "grid-right", label: "Cursor right (a day on)", scope: "grid", defaults: ["Right"] },
  { id: "grid-up", label: "Cursor up (earlier)", scope: "grid", defaults: ["Up"] },
  { id: "grid-down", label: "Cursor down (later)", scope: "grid", defaults: ["Down"] },
  { id: "grid-extend-left", label: "Stretch the range left", scope: "grid", defaults: ["Shift+Left"] },
  { id: "grid-extend-right", label: "Stretch the range right", scope: "grid", defaults: ["Shift+Right"] },
  { id: "grid-extend-up", label: "Stretch the range up", scope: "grid", defaults: ["Shift+Up"] },
  { id: "grid-extend-down", label: "Stretch the range down", scope: "grid", defaults: ["Shift+Down"] },
  { id: "grid-start", label: "Cursor to the start of the day", scope: "grid", defaults: ["Home"] },
  { id: "grid-end", label: "Cursor to the end of the day", scope: "grid", defaults: ["End"] },
  { id: "grid-move-up", label: "Move the item earlier (calendar block: 15 minutes)", scope: "grid", defaults: ["Alt+Up"] },
  { id: "grid-move-down", label: "Move the item later", scope: "grid", defaults: ["Alt+Down"] },
  { id: "grid-move-left", label: "Move the item a day back", scope: "grid", defaults: ["Alt+Left"] },
  { id: "grid-move-right", label: "Move the item a day on", scope: "grid", defaults: ["Alt+Right"] },
  { id: "grid-apply", label: "Apply: paint or add over the range, place a moved block, or open it", scope: "grid", defaults: ["Space", "Enter"] },
  { id: "grid-cancel", label: "Drop the range, or put a moved block back", scope: "grid", defaults: ["Esc"] },
  { id: "desktop-capture", label: "Quick add (from any app)", scope: "desktop", defaults: ["Ctrl+Alt+Space"] },
  { id: "desktop-peek", label: "Peek today (from any app)", scope: "desktop", defaults: ["Ctrl+Alt+T"] },
];

/**
 * Every palette command can have keys too: none by default, except the task moves (on the task
 * selected in Plan → Projects or open in its panel; in the outline and the palette's tree, the
 * row's task).
 */
const COMMAND_DEFAULTS: Record<string, Combo[]> = {
  // getting around (the user's go-ahead, 11 Dec 2026): Alt+1–4 the modes, F6 between the page's areas
  "view-today": ["Alt+1"],
  "view-plan": ["Alt+2"],
  "view-schedule": ["Alt+3"],
  "view-review": ["Alt+4"],
  "area-next": ["F6"],
  "area-prev": ["Shift+F6"],
  "task-move-up": ["Alt+Up"],
  "task-move-down": ["Alt+Down"],
  "task-nest": ["Alt+Shift+Right"],
  "task-unnest": ["Alt+Shift+Left"],
  "task-rename": ["F2"],
  // single letters: only outside text boxes (the user's choice, 10 Dec 2026)
  "task-open": ["O"],
  "task-done": ["D"],
  "task-big3": ["B"],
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
};
const COMMAND_ACTIONS: KeyAction[] = COMMANDS.filter((c) => !["undo-plan", "redo-plan", "add"].includes(c.id)).map((c) => ({
  id: `cmd:${c.id}`,
  label: c.title,
  scope: "global",
  defaults: COMMAND_DEFAULTS[c.id] ?? [],
}));

export const KEY_ACTIONS: KeyAction[] = [...SCOPE_ACTIONS, ...COMMAND_ACTIONS, ...TEXT_KEY_ACTIONS];
const BY_ID = new Map(KEY_ACTIONS.map((a) => [a.id, a]));

export const SCOPE_LABEL: Record<KeyScope, string> = {
  global: "Anywhere in the app",
  list: "Search lists",
  palette: "Tasks and commands (Ctrl+K)",
  outline: "Plan → Projects outline",
  desktop: "Anywhere on the computer (desktop app)",
  text: "Editing in text boxes",
  grid: "Grids (Routine's week, the timeline, Dates, the calendar)",
};

// ---- the store: changes on this device, shared by every part of the page

const STORAGE_KEY = "shed.keys";
type Overrides = Record<string, Combo[]>;
let overrides: Overrides | null = null;
let version = 0;
const listeners = new Set<() => void>();

function load(): Overrides {
  if (overrides) return overrides;
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : {};
    overrides = {};
    if (v && typeof v === "object")
      for (const [id, list] of Object.entries(v)) if (BY_ID.has(id) && Array.isArray(list)) overrides[id] = list.map((c) => normalizeCombo(String(c))).filter((c): c is Combo => !!c);
  } catch {
    overrides = {};
  }
  return overrides;
}

function save(next: Overrides) {
  overrides = next;
  version++;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // private mode: this session only
  }
  for (const l of listeners) l();
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY && e.key !== PRESET_KEY) return;
    overrides = null;
    preset = null;
    version++;
    for (const l of listeners) l();
  });

// ---- the text-box preset, on this device too

const PRESET_KEY = "shed.textKeys";
let preset: TextPreset | null = null;
export function textPreset(): TextPreset {
  if (preset) return preset;
  try {
    const v = typeof localStorage === "undefined" ? null : localStorage.getItem(PRESET_KEY);
    preset = TEXT_PRESETS.some((p) => p.id === v) ? (v as TextPreset) : "default";
  } catch {
    preset = "default";
  }
  return preset;
}
/** Switch the preset; text keys changed by hand go back to the new preset's. */
export function setTextPreset(p: TextPreset) {
  preset = p;
  try {
    localStorage.setItem(PRESET_KEY, p);
  } catch {
    // this session only
  }
  const next = { ...load() };
  for (const a of TEXT_KEY_ACTIONS) delete next[a.id];
  save(next);
}

const inDesktop = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** An action's keys before any change on this device: its preset's when the preset has its own, in a browser without the keys the browser keeps. */
export function defaultKeys(a: KeyAction): Combo[] {
  const p = textPreset();
  return (!inDesktop() && a.inBrowser?.[p]) || a.presets?.[p] || a.defaults;
}

/** The preset's keys a browser keeps, and the ones used instead here ("Ctrl+W → Ctrl+X"); none in the desktop app. */
export function presetSwaps(): { label: string; from: Combo[]; to: Combo[] }[] {
  const p = textPreset();
  if (inDesktop()) return [];
  return KEY_ACTIONS.flatMap((a) => (a.inBrowser?.[p] && a.presets?.[p] ? [{ label: a.label, from: a.presets[p]!, to: a.inBrowser[p]! }] : []));
}

/** The keys of an action now (the defaults unless changed on this device). */
export function keysFor(id: string): Combo[] {
  const a = BY_ID.get(id);
  return load()[id] ?? (a ? defaultKeys(a) : []);
}

export const isChanged = (id: string) => load()[id] !== undefined;

export function setKeys(id: string, keys: Combo[]) {
  const a = BY_ID.get(id);
  if (!a) return;
  const next = { ...load() };
  const d = defaultKeys(a);
  const same = keys.length === d.length && keys.every((k, i) => k === d[i]);
  if (same) delete next[id];
  else next[id] = keys;
  save(next);
}

export function resetKeys(id?: string) {
  if (id === undefined) {
    preset = "default";
    try {
      localStorage.removeItem(PRESET_KEY);
    } catch {
      // nothing kept
    }
    return save({});
  }
  const next = { ...load() };
  delete next[id];
  save(next);
}

/**
 * The keys for rendering (the dialog, hints that show keys): a new object on every change, so
 * views reading through it update (a bare `keysText("…")` in a render would be cached by the
 * React Compiler, whose inputs it can't see change).
 */
export function useKeymap() {
  const v = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => version,
    () => 0,
  );
  return useMemo(
    () => ({
      version: v,
      keys: keysFor,
      text: keysText,
      changed: isChanged,
      anyChanged: () => textPreset() !== "default" || KEY_ACTIONS.some((a) => isChanged(a.id)),
      preset: textPreset,
      swaps: presetSwaps,
      clashes,
      hiddenBy,
      trouble: () => hotkeyProblems,
    }),
    [v],
  );
}

/** Subscribe outside React (the desktop bridge re-registers its global keys). */
export function onKeymapChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Whether this key event is one of the action's keys. */
export function isKey(e: Parameters<typeof comboOf>[0], id: string): boolean {
  const c = comboOf(e);
  return !!c && keysFor(id).includes(c);
}

/** The first action of `scope` this event is a key of (for global handlers: also "cmd:…"). */
export function actionOf(e: Parameters<typeof comboOf>[0], scope: KeyScope, typing = false): string | null {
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
export function extendFromText(e: Parameters<typeof comboOf>[0] & { target?: EventTarget | null }): boolean {
  const t = e.target as HTMLElement | null;
  const inText = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  const c = comboOf(e);
  return !inText || (!!c && worksWhileTyping(c));
}

/** Scopes that work at the same time: a key in one of a group shadows the other. */
const TOGETHER: KeyScope[][] = [["global"], ["list", "palette"], ["outline"], ["desktop"], ["text"], ["grid"]];

/** Other actions using the same key where it would clash (same group, or a global key with Ctrl/Alt, which works everywhere). Text keys: see `hiddenBy`. */
export function clashes(id: string, combo: Combo): KeyAction[] {
  const me = BY_ID.get(id);
  if (!me) return [];
  const group = TOGETHER.find((g) => g.includes(me.scope)) ?? [me.scope];
  return KEY_ACTIONS.filter(
    (a) =>
      a.id !== id &&
      keysFor(a.id).includes(combo) &&
      (group.includes(a.scope) ||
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
  const typedIn = (a: KeyAction) => a.scope === "list" || a.scope === "palette" || a.scope === "outline" || (a.scope === "global" && hasCommandModifier(combo));
  return KEY_ACTIONS.filter((a) => a.id !== id && keysFor(a.id).includes(combo) && (me.scope === "text" ? typedIn(a) : a.scope === "text" && typedIn(me)));
}

/** Desktop keys the system wouldn't take (another app has them), from the shell; shown in the dialog. */
let hotkeyProblems: string[] = [];
export const hotkeyTrouble = () => hotkeyProblems;
export function setHotkeyTrouble(p: string[]) {
  hotkeyProblems = p;
  version++;
  for (const l of listeners) l();
}

/** Keys as a short hint ("Ctrl+K or /"), "" when none. */
export const keysText = (id: string) => keysFor(id).join(" or ");
