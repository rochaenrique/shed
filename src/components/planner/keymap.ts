"use client";

import { useMemo, useSyncExternalStore } from "react";
import { comboOf, hasCommandModifier, normalizeCombo, worksWhileTyping, type Combo } from "@/core/keys";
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
 */
export type KeyScope = "global" | "list" | "palette" | "outline" | "desktop";

export interface KeyAction {
  id: string;
  label: string;
  scope: KeyScope;
  defaults: Combo[];
}

const SCOPE_ACTIONS: KeyAction[] = [
  { id: "palette-open", label: "Open tasks and commands", scope: "global", defaults: ["Ctrl+K", "/"] },
  { id: "palette-commands", label: "Open straight into commands (>)", scope: "global", defaults: ["Ctrl+Shift+P"] },
  { id: "undo", label: "Undo", scope: "global", defaults: ["Ctrl+Z"] },
  { id: "redo", label: "Redo", scope: "global", defaults: ["Ctrl+Shift+Z", "Ctrl+Y"] },
  { id: "list-down", label: "Next row", scope: "list", defaults: ["Down"] },
  { id: "list-up", label: "Previous row", scope: "list", defaults: ["Up"] },
  { id: "list-open", label: "Open or pick the row", scope: "list", defaults: ["Enter"] },
  { id: "list-expand", label: "Unfold a series", scope: "list", defaults: ["Right"] },
  { id: "list-collapse", label: "Fold a series", scope: "list", defaults: ["Left"] },
  { id: "palette-actions", label: "Actions on the row", scope: "palette", defaults: ["Tab"] },
  { id: "palette-back", label: "Back from actions", scope: "palette", defaults: ["Shift+Tab", "Esc"] },
  { id: "palette-add", label: "Add mode on or off", scope: "palette", defaults: ["Ctrl+Enter"] },
  { id: "palette-tree", label: "Tree mode on or off", scope: "palette", defaults: ["Ctrl+E"] },
  { id: "palette-next-match", label: "Next match (tree mode)", scope: "palette", defaults: ["Ctrl+G", "F3"] },
  { id: "palette-prev-match", label: "Previous match (tree mode)", scope: "palette", defaults: ["Ctrl+Shift+G", "Shift+F3"] },
  { id: "outline-new", label: "New task below", scope: "outline", defaults: ["Enter"] },
  { id: "outline-indent", label: "Nest under the task above", scope: "outline", defaults: ["Tab"] },
  { id: "outline-outdent", label: "Un-nest", scope: "outline", defaults: ["Shift+Tab"] },
  { id: "desktop-capture", label: "Quick add (from any app)", scope: "desktop", defaults: ["Ctrl+Alt+Space"] },
  { id: "desktop-peek", label: "Peek today (from any app)", scope: "desktop", defaults: ["Ctrl+Alt+T"] },
];

/**
 * Every palette command can have keys too: none by default, except the task moves (on the task
 * selected in Plan → Projects or open in its panel; in the outline and the palette's tree, the
 * row's task).
 */
const COMMAND_DEFAULTS: Record<string, Combo[]> = {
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

export const KEY_ACTIONS: KeyAction[] = [...SCOPE_ACTIONS, ...COMMAND_ACTIONS];
const BY_ID = new Map(KEY_ACTIONS.map((a) => [a.id, a]));

export const SCOPE_LABEL: Record<KeyScope, string> = {
  global: "Anywhere in the app",
  list: "Search lists",
  palette: "Tasks and commands (Ctrl+K)",
  outline: "Plan → Projects outline",
  desktop: "Anywhere on the computer (desktop app)",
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
    if (e.key !== STORAGE_KEY) return;
    overrides = null;
    version++;
    for (const l of listeners) l();
  });

/** The keys of an action now (the defaults unless changed on this device). */
export function keysFor(id: string): Combo[] {
  return load()[id] ?? BY_ID.get(id)?.defaults ?? [];
}

export const isChanged = (id: string) => load()[id] !== undefined;

export function setKeys(id: string, keys: Combo[]) {
  const a = BY_ID.get(id);
  if (!a) return;
  const next = { ...load() };
  const same = keys.length === a.defaults.length && keys.every((k, i) => k === a.defaults[i]);
  if (same) delete next[id];
  else next[id] = keys;
  save(next);
}

export function resetKeys(id?: string) {
  if (id === undefined) return save({});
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
      anyChanged: () => KEY_ACTIONS.some((a) => isChanged(a.id)),
      clashes,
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

/** Scopes that work at the same time: a key in one of a group shadows the other. */
const TOGETHER: KeyScope[][] = [["global"], ["list", "palette"], ["outline"], ["desktop"]];

/** Other actions using the same key where it would clash (same group, or a global key with Ctrl/Alt, which works everywhere). */
export function clashes(id: string, combo: Combo): KeyAction[] {
  const me = BY_ID.get(id);
  if (!me) return [];
  const group = TOGETHER.find((g) => g.includes(me.scope)) ?? [me.scope];
  return KEY_ACTIONS.filter(
    (a) =>
      a.id !== id &&
      keysFor(a.id).includes(combo) &&
      (group.includes(a.scope) || (me.scope !== "desktop" && a.scope === "global" && hasCommandModifier(combo)) || (a.scope !== "desktop" && me.scope === "global" && hasCommandModifier(combo))),
  );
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
