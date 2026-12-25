import { comboOf, worksWhileTyping } from "@/core/keys";
import { actionOf, type KeyPress, type TextTarget } from "./keymap";

/**
 * One way through every list (13 Dec 2026; as Emacs and raddbg have it): the same keys move, jump and open in
 * the palette, the Tasks outline, the menus, Today's agenda, Review, Branches, Keyboard shortcuts and
 * Selection. Keys come from the keymap's "list" scope, so changing one changes it everywhere:
 * next / previous row, first / last, a page down / up, Enter to open. Lists with a search box step with
 * listAction + listStep; lists of buttons are marked `data-keylist` (roving.ts); in a menu, a letter
 * goes to the next item starting with it (typeAhead).
 */

export type ListMove = "list-down" | "list-up" | "list-first" | "list-last" | "list-page-down" | "list-page-up";
const MOVES = new Set<string>(["list-down", "list-up", "list-first", "list-last", "list-page-down", "list-page-up"]);
export const PAGE = 10;

/** React's events carry the browser's inside. */
type AnyKeyPress = KeyPress | { nativeEvent: KeyPress };
const inText = (t: unknown) => {
  const el = t as TextTarget;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || !!el.isContentEditable);
};

/**
 * The list action of a key, or null. In a text box (a list's search) only the keys that don't type or move
 * the caret count: ↑↓, PgUp/PgDn, Enter and keys with Ctrl or Alt; Home, End and letters stay the box's.
 */
export function listAction(e: AnyKeyPress): string | null {
  const ne = "nativeEvent" in e ? e.nativeEvent : e;
  const a = actionOf(ne, "list");
  if (!a) return null;
  if (inText(ne.target)) {
    const c = comboOf(ne);
    if (!c) return null;
    // Enter opens the row (a search box has no lines to break)
    if (!worksWhileTyping(c) && !/^(Shift\+)?(Up|Down|PageUp|PageDown)$/.test(c) && c !== "Enter") return null;
  }
  return a;
}

/** Where a move goes from row `i` of `n` (clamped; nothing to move in an empty list). */
export function listStep(a: string | null, i: number, n: number, page = PAGE): number | null {
  if (!a || !MOVES.has(a) || n === 0) return null;
  const to = a === "list-down" ? i + 1 : a === "list-up" ? i - 1 : a === "list-first" ? 0 : a === "list-last" ? n - 1 : a === "list-page-down" ? i + page : i - page;
  return Math.max(0, Math.min(n - 1, to));
}

/** Typing to jump: the letters typed within a moment, matched against the rows' names from the one after `from`. */
let typed = "";
let typedAt = 0;
export function typeAhead(e: AnyKeyPress, labels: string[], from: number): number | null {
  const ne = "nativeEvent" in e ? e.nativeEvent : e;
  if (ne.ctrlKey || ne.altKey || ne.metaKey || ne.key.length !== 1 || ne.key === " " || inText(ne.target)) return null;
  const now = Date.now();
  typed = now - typedAt < 800 ? typed + ne.key.toLowerCase() : ne.key.toLowerCase();
  typedAt = now;
  const n = labels.length;
  // the same letter again: the next row with it (as in Windows lists); else the first match from here on
  const again = typed.length > 1 && [...typed].every((ch) => ch === typed[0]);
  const want = again ? typed[0] : typed;
  const start = again || typed.length === 1 ? from + 1 : from;
  for (let k = 0; k < n; k++) {
    const j = (start + k + n) % n;
    if (labels[j].trim().toLowerCase().startsWith(want)) return j;
  }
  return null;
}

