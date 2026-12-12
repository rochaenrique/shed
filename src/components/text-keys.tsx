"use client";

import { useEffect, useSyncExternalStore } from "react";
import { comboOf } from "@/core/keys";
import { emptyMemory, type EditMemory, type TextState } from "@/core/text-edit";
import { press, startMachine, type Key, type Machine, type ModeConfig } from "@/core/text-modes";
import { resolveText, textSetup } from "./planner/keymap";

/**
 * Editing keys in every text box of the app (keymap scope "text"; the Emacs and Vim presets give
 * them keys): one listener on the window, ahead of every other, so in a text box the editing key
 * wins over the app's (Ctrl+K kills the line there; Alt+X still opens commands).
 *
 * Keys go through core/text-modes.ts: modes, counts, operators, chords and `.`. A box starts in
 * the start mode each time it gets focus. When there's more than one mode, the mode shows at the
 * box's lower right (with a pending count or operator, and "mark" when the mark is set and empty).
 *
 * Changes go through the browser's own editing (insertText), so React sees an ordinary input
 * and Ctrl+Z inside the box undoes them; where that isn't there (tests), the value is set and
 * an input event sent.
 */
export function TextKeys() {
  useEffect(() => installTextKeys(), []);
  const ind = useSyncExternalStore(subscribe, () => indicator, () => null);
  if (!ind) return null;
  const below = ind.bottom + 18 < (typeof window === "undefined" ? 1e9 : window.innerHeight);
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="text-mode"
      className="pointer-events-none fixed z-[200] rounded-sm border border-border bg-background/95 px-1 font-mono text-[10px] leading-4 text-muted-foreground"
      style={{ left: ind.right, top: below ? ind.bottom + 2 : ind.top - 18, transform: "translateX(-100%)" }}
    >
      {ind.text}
    </div>
  );
}

const TEXT_TYPES = new Set(["text", "search", "url", "email", "tel", ""]);
type Box = HTMLInputElement | HTMLTextAreaElement;

function editable(t: EventTarget | null): Box | null {
  if (t instanceof HTMLTextAreaElement) return t.readOnly || t.disabled ? null : t;
  if (t instanceof HTMLInputElement && TEXT_TYPES.has(t.type)) return t.readOnly || t.disabled ? null : t;
  return null;
}

/** Phones and tablets keep their own keyboards: no presets there (IME and on-screen keys). */
const touchOnly = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;

let memory: EditMemory = emptyMemory();
let machine: Machine | null = null;
/** where each box was left after a command: if it's still there, the mark is ours; else the box's selection says */
const left = new WeakMap<Box, { value: string; start: number; end: number; cursor: number; mark: number | null }>();
let lastBox: Box | null = null;

const config = (): ModeConfig => ({ ...textSetup(), resolve: resolveText });

function readState(el: Box): TextState {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const was = left.get(el);
  const multiline = el instanceof HTMLTextAreaElement;
  if (was && was.value === el.value && was.start === start && was.end === end) return { text: el.value, cursor: was.cursor, mark: was.mark, multiline };
  // a selection made another way (mouse, Shift+arrows) is the region
  const back = el.selectionDirection === "backward";
  return { text: el.value, cursor: back ? start : end, mark: start === end ? null : back ? end : start, multiline };
}

function applyEdit(el: Box, from: number, to: number, insert: string, text: string) {
  el.setSelectionRange(from, to);
  let ok = false;
  try {
    ok = typeof document.execCommand === "function" && document.execCommand(insert ? "insertText" : "delete", false, insert);
  } catch {
    ok = false;
  }
  if (!ok || el.value !== text) {
    // no browser editing here: set the value the way React notices
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/** The one replacement that turns `a` into `b` (common start and end kept). */
function diff(a: string, b: string): { from: number; to: number; insert: string } {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return { from: i, to: a.length - j, insert: b.slice(i, b.length - j) };
}

function keyOf(e: KeyboardEvent): Key | null {
  const combo = comboOf(e);
  if (!combo) return null;
  const altGr = typeof e.getModifierState === "function" && e.getModifierState("AltGraph");
  const plain = altGr || (!e.ctrlKey && !e.metaKey && !e.altKey);
  const char = e.key.length === 1 && plain ? e.key : null;
  // a symbol by what it types ("$"), so Vim's keys don't depend on the layout
  const symbol = char && !/[\p{L}\p{N}]/u.test(char) && char !== " " ? char : null;
  return { combo, symbol, char };
}

export function handleTextKey(e: KeyboardEvent): boolean {
  if (e.isComposing || e.keyCode === 229) return false;
  const el = editable(e.target);
  if (!el || touchOnly()) return false;
  const cfg = config();
  if (lastBox !== el || !machine) enterBox(el, cfg);
  const key = keyOf(e);
  if (!key) return false;
  const before = readState(el);
  const r = press(cfg, machine!, before, memory, key);
  machine = r.machine;
  memory = r.memory;
  if (!r.handled) {
    // any other key breaks a run of kills or a yank
    memory = { ...memory, last: null };
    showMode(el);
    return false;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  if (r.native) {
    try {
      document.execCommand?.(r.native);
    } catch {
      // no history here
    }
    // the browser selects what came back; a mode that doesn't type wants a cursor, at the change (as Vim)
    const mode = cfg.modes.find((x) => x.id === r.machine.mode);
    if (mode && !mode.types && !mode.selects) el.setSelectionRange(el.selectionStart ?? 0, el.selectionStart ?? 0);
    left.delete(el);
    showMode(el);
    return true;
  }
  if (r.pass) {
    // a one-line box: the page gets the arrow (the palette's next row)
    showMode(el);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: r.pass, code: r.pass, bubbles: true, cancelable: true }));
    return true;
  }
  if (r.state.text !== before.text) {
    const d = diff(before.text, r.state.text);
    applyEdit(el, d.from, d.to, d.insert, r.state.text);
  }
  // React may have kept its own value (a box that refuses some text): keep inside it
  const len = el.value.length;
  const cursor = Math.min(r.state.cursor, len);
  const mark = r.state.mark === null ? null : Math.min(r.state.mark, len);
  const start = mark === null ? cursor : Math.min(cursor, mark);
  // in a mode that selects, the region takes in the character under the cursor
  const end = mark === null ? cursor : Math.min(len, Math.max(cursor, mark) + (r.inclusive ? 1 : 0));
  el.setSelectionRange(start, end, mark !== null && cursor < mark ? "backward" : "forward");
  left.set(el, { value: el.value, start, end, cursor, mark });
  // kills go to the computer's clipboard too, as Emacs does
  if (r.killed) void navigator.clipboard?.writeText(r.killed).catch(() => {});
  showMode(el);
  return true;
}

function enterBox(el: Box, cfg: ModeConfig) {
  machine = startMachine(cfg, machine?.lastChange ?? null);
  memory = { ...memory, last: null };
  lastBox = el;
}

// ---- the mode at the box's edge, and the cursor's look

interface Indicator {
  text: string;
  right: number;
  bottom: number;
  top: number;
}
let indicator: Indicator | null = null;
let shownBox: Box | null = null;
const subs = new Set<() => void>();
function subscribe(l: () => void) {
  subs.add(l);
  return () => subs.delete(l);
}
function setIndicator(next: Indicator | null) {
  if (next === indicator || (next && indicator && next.text === indicator.text && next.right === indicator.right && next.bottom === indicator.bottom)) return;
  indicator = next;
  for (const l of subs) l();
}

const CARET: Record<string, string> = { bar: "auto", block: "block", underline: "underscore" };

function showMode(el: Box) {
  const cfg = textSetup();
  const m = machine;
  if (!m) return;
  const mode = cfg.modes.find((x) => x.id === m.mode) ?? cfg.modes[0];
  shownBox = el;
  if (cfg.modes.length > 1) {
    el.style.setProperty("caret-shape", CARET[mode.cursor]);
    el.dataset.textMode = mode.id;
  }
  const parts: string[] = [];
  if (cfg.modes.length > 1) parts.push(mode.name.toUpperCase());
  const pending = [...m.keys, ...m.seq].map((k) => k.char ?? k.combo).join("");
  if (pending) parts.push(pending);
  const s = left.get(el);
  if (cfg.mark && s && s.mark !== null && s.mark === s.cursor && el.selectionStart === el.selectionEnd) parts.push("mark");
  if (!parts.length) return setIndicator(null);
  const r = el.getBoundingClientRect();
  setIndicator({ text: parts.join(" · "), right: r.right, bottom: r.bottom, top: r.top });
}

function hideMode(el: Box) {
  el.style.removeProperty("caret-shape");
  delete el.dataset.textMode;
  if (shownBox === el) {
    shownBox = null;
    setIndicator(null);
  }
}

function onFocusIn(e: FocusEvent) {
  const el = editable(e.target);
  if (!el || touchOnly()) return;
  enterBox(el, config());
  showMode(el);
}
function onFocusOut(e: FocusEvent) {
  const el = editable(e.target);
  if (el) hideMode(el);
}
function onMove() {
  if (shownBox) showMode(shownBox);
}

let installed = 0;
function installTextKeys(): () => void {
  if (installed++ === 0) {
    window.addEventListener("keydown", handleTextKey, true);
    window.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
  }
  return () => {
    if (--installed === 0) {
      window.removeEventListener("keydown", handleTextKey, true);
      window.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    }
  };
}

/** for tests: forget the kill ring, the mode and the last command */
export function resetTextKeys() {
  memory = emptyMemory();
  machine = null;
  lastBox = null;
  setIndicator(null);
}
