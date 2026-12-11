"use client";

import { useEffect } from "react";
import { emptyMemory, step, TEXT_ACTIONS, type EditMemory, type TextAction, type TextState } from "@/core/text-edit";
import { actionOf } from "./planner/keymap";

/**
 * Editing keys in every text box of the app (keymap scope "text"; the Emacs preset gives them
 * keys): one listener on the window, ahead of every other, so in a text box the editing key
 * wins over the app's (Ctrl+K kills the line there; Alt+X still opens commands).
 *
 * Changes go through the browser's own editing (insertText), so React sees an ordinary input
 * and Ctrl+Z inside the box undoes them; where that isn't there (tests), the value is set and
 * an input event sent.
 */
export function TextKeys() {
  useEffect(() => installTextKeys(), []);
  return null;
}

const TEXT_TYPES = new Set(["text", "search", "url", "email", "tel", ""]);
type Box = HTMLInputElement | HTMLTextAreaElement;

function editable(t: EventTarget | null): Box | null {
  if (t instanceof HTMLTextAreaElement) return t.readOnly || t.disabled ? null : t;
  if (t instanceof HTMLInputElement && TEXT_TYPES.has(t.type)) return t.readOnly || t.disabled ? null : t;
  return null;
}

const ACTIONS = new Set<string>(TEXT_ACTIONS);
let memory: EditMemory = emptyMemory();
/** where each box was left after a command: if it's still there, the mark is ours; else the box's selection says */
const left = new WeakMap<Box, { value: string; start: number; end: number; cursor: number; mark: number | null }>();
let lastBox: Box | null = null;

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

export function handleTextKey(e: KeyboardEvent): boolean {
  if (e.isComposing || e.keyCode === 229) return false;
  const el = editable(e.target);
  if (!el) return false;
  const id = actionOf(e, "text");
  if (lastBox !== el) memory = { ...memory, last: null };
  lastBox = el;
  const a = id?.slice(5);
  if (!a || !ACTIONS.has(a)) {
    // any other key breaks a run of kills or a yank
    if (!["Control", "Alt", "Shift", "Meta"].includes(e.key)) memory = { ...memory, last: null };
    return false;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  const r = step(a as TextAction, readState(el), memory);
  memory = r.memory;
  if (r.pass) {
    // a one-line box: the page gets the arrow (the palette's next row)
    el.dispatchEvent(new KeyboardEvent("keydown", { key: r.pass, code: r.pass, bubbles: true, cancelable: true }));
    return true;
  }
  if (r.edit) applyEdit(el, r.edit.from, r.edit.to, r.edit.insert, r.state.text);
  // React may have kept its own value (a box that refuses some text): keep inside it
  const len = el.value.length;
  const cursor = Math.min(r.state.cursor, len);
  const mark = r.state.mark === null ? null : Math.min(r.state.mark, len);
  const start = mark === null ? cursor : Math.min(cursor, mark);
  const end = mark === null ? cursor : Math.max(cursor, mark);
  el.setSelectionRange(start, end, mark !== null && cursor < mark ? "backward" : "forward");
  left.set(el, { value: el.value, start, end, cursor, mark });
  // kills go to the computer's clipboard too, as Emacs does
  if (r.killed) void navigator.clipboard?.writeText(r.killed).catch(() => {});
  return true;
}

let installed = 0;
function installTextKeys(): () => void {
  if (installed++ === 0) window.addEventListener("keydown", handleTextKey, true);
  return () => {
    if (--installed === 0) window.removeEventListener("keydown", handleTextKey, true);
  };
}

/** for tests: forget the kill ring and the last command */
export function resetTextKeys() {
  memory = emptyMemory();
  lastBox = null;
}
