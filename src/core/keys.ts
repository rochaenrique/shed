/**
 * Key combinations as text ("Ctrl+Shift+Z", "Alt+Up", "/"), read from keyboard events and
 * compared as text. The keymap (components/planner/keymap.ts) says which action each runs.
 *
 * - "Ctrl" is Ctrl or Cmd (the app has always taken either).
 * - Letters and digits come from the physical key (`code`), so Alt or another layout doesn't
 *   change them; other keys come from `key` ("/", "?", "Enter").
 * - Shift is left out for a symbol that needs it ("?" not "Shift+?"); it stays for letters,
 *   digits and named keys ("Shift+Tab", "Ctrl+Shift+Z").
 */

export type Combo = string;

const NAMED: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Escape: "Esc",
  " ": "Space",
  Spacebar: "Space",
  Del: "Delete",
};
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "OS", "AltGraph", "CapsLock", "Fn"]);

/** What is read of a key event: a browser's KeyboardEvent, or any object with these. */
type KeyLike = { readonly key: string; readonly code: string; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean };

/** The key itself, without modifiers ("Z", "Up", "/"); null for a modifier pressed alone. */
function keyName(e: KeyLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  if (NAMED[e.key]) return NAMED[e.key];
  if (e.key.length === 1) return e.key.toUpperCase();
  return e.key; // Enter, Tab, Backspace, F1…, Home…
}

const named = (k: string) => k.length > 1 || /^[A-Z0-9]$/.test(k);

/** The combination a key event is, or null while only modifiers are down. */
export function comboOf(e: KeyLike): Combo | null {
  const k = keyName(e);
  if (!k) return null;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey && named(k)) mods.push("Shift");
  return [...mods, k].join("+");
}

/** A typed combination in the canonical form: "ctrl+shift+z" → "Ctrl+Shift+Z", "cmd+k" → "Ctrl+K". Null if it isn't one. */
export function normalizeCombo(text: string): Combo | null {
  const parts = text
    .split(/\s*\+\s*(?=.)/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const key = parts.pop()!;
  const mods = new Set<string>();
  for (const p of parts) {
    const m = p.toLowerCase();
    if (m === "ctrl" || m === "control" || m === "cmd" || m === "command" || m === "meta" || m === "mod") mods.add("Ctrl");
    else if (m === "alt" || m === "option" || m === "opt") mods.add("Alt");
    else if (m === "shift") mods.add("Shift");
    else return null;
  }
  const lower = key.toLowerCase();
  const aliases: Record<string, string> = { arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right", escape: "Esc", esc: "Esc", space: "Space", return: "Enter", del: "Delete" };
  const k = aliases[lower] ?? (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));
  if (mods.has("Shift") && !named(k)) mods.delete("Shift");
  return [...["Ctrl", "Alt", "Shift"].filter((m) => mods.has(m)), k].join("+");
}

/** Whether a combination has Ctrl or Alt: those work while typing in a field; plain keys and Shift+key don't. */
export const hasCommandModifier = (c: Combo) => /(^|\+)(Ctrl|Alt)\+/.test(c);

/** Keys that still work while typing in a field: with Ctrl or Alt, or a function key (F2 to rename). Single letters don't. */
export const worksWhileTyping = (c: Combo) => hasCommandModifier(c) || /(^|\+)F\d{1,2}$/.test(c);

/** Combinations a browser keeps for itself (new window, tab, close…): pages never see them. They work in the desktop app. */
export const BROWSER_RESERVED = new Set<Combo>(["Ctrl+N", "Ctrl+T", "Ctrl+W", "Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Shift+W", "Ctrl+Tab", "Ctrl+Shift+Tab"]);

/** "Ctrl+Shift+Z" as the desktop's global-shortcut text ("CommandOrControl+Shift+Z"). */
export const toAccelerator = (c: Combo) => c.replace(/^Ctrl(?=\+)/, "CommandOrControl").replace(/(^|\+)Esc$/, "$1Escape").replace(/(^|\+)(Up|Down|Left|Right)$/, "$1Arrow$2");
