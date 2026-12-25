import { emptyMemory, type EditMemory, type TextState } from "@/core/text-edit";
import { press, startMachine, type Key, type Machine, type ModeConfig, type ModeDef, type PressResult } from "@/core/text-modes";
import { keyPressed, resolveText, textSetup, type KeyPress } from "./keymap";

/**
 * Editing keys in text boxes: the mode, the pending keys and the kill ring, one for the whole app (core/text-modes.ts,
 * with the keys and modes set in Keyboard shortcuts). The boxes themselves are the page's (components/text-keys.tsx).
 */
let memory: EditMemory = emptyMemory();
let machine: Machine | null = null;

const config = (): ModeConfig => ({ ...textSetup(), resolve: resolveText });

/** A key as the text keys read it; null for a modifier alone. */
export function textKey(e: KeyPress & { getModifierState?: (key: string) => boolean }): Key | null {
  const combo = keyPressed(e);
  if (!combo) return null;
  const altGr = typeof e.getModifierState === "function" && e.getModifierState("AltGraph");
  const plain = altGr || (!e.ctrlKey && !e.metaKey && !e.altKey);
  const char = e.key.length === 1 && plain ? e.key : null;
  // a symbol by what it types ("$"), so Vim's keys don't depend on the layout
  const symbol = char && !/[\p{L}\p{N}]/u.test(char) && char !== " " ? char : null;
  return { combo, symbol, char };
}

/** A box got the keys: it starts in the start mode, and a run of kills ends. */
export function enterText() {
  machine = startMachine(config(), machine?.lastChange ?? null);
  memory = { ...memory, last: null };
}

/** What a key does to the text of the box entered (enterText). */
export function pressText(before: TextState, key: Key): PressResult {
  const r = press(config(), machine!, before, memory, key);
  machine = r.machine;
  // any other key breaks a run of kills or a yank
  memory = r.handled ? r.memory : { ...r.memory, last: null };
  return r;
}

/** The mode now neither types nor selects: the box wants a cursor, not a selection. */
export function onlyCursor(): boolean {
  const mode = textSetup().modes.find((x) => x.id === machine?.mode);
  return !!mode && !mode.types && !mode.selects;
}

/** The mode now, and what is said of it at the box's edge ("" for nothing): its name when there are several, a pending count or operator, and "mark" when the mark is set and empty (`emptyMark`). */
export function textModeNow(emptyMark: () => boolean): { mode: ModeDef; several: boolean; says: string } | null {
  if (!machine) return null;
  const { modes, mark } = textSetup();
  const mode = modes.find((x) => x.id === machine!.mode) ?? modes[0];
  const several = modes.length > 1;
  const pending = [...machine.keys, ...machine.seq].map((k) => k.char ?? k.combo).join("");
  return { mode, several, says: [several && mode.name.toUpperCase(), pending, mark && emptyMark() && "mark"].filter(Boolean).join(" · ") };
}

/** The one replacement that turns `a` into `b` (common start and end kept). */
export function replacement(a: string, b: string): { from: number; to: number; insert: string } {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return { from: i, to: a.length - j, insert: b.slice(i, b.length - j) };
}

/** for tests: forget the kill ring, the mode and the last command */
export function forgetTextKeys() {
  memory = emptyMemory();
  machine = null;
}
