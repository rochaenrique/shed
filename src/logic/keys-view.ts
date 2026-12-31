import { BROWSER_RESERVED, type Combo } from "@/core/keys";
import { createListeners } from "./device";
import { KEY_ACTIONS, keyPressed, textActions, type KeyAction, type KeyPress, type keymapNow } from "./keymap";

/** Keyboard shortcuts: the actions listed, and what there is to say of an action's keys. */
type Keymap = ReturnType<typeof keymapNow>;

/** A row's keymap id: text keys are per mode ("text:kill-line@normal"). */
export const keyRowId = (a: KeyAction, mode: string) => (a.scope === "text" ? `${a.id}@${mode}` : a.id);

// a grid's cursor and the outline's selecting have the moving keys (keymap.ts `same`): not their own rows. The desktop app's are only there
const allActions = (desktop: boolean) => [...KEY_ACTIONS.filter((a) => a.scope !== "text" && !a.same && (desktop || a.scope !== "desktop")), ...textActions()];
/** The actions whose name or keys have the text. */
export function keyActionsShown(km: Keymap, mode: string, filter: string, desktop: boolean): KeyAction[] {
  const f = filter.trim().toLowerCase();
  return allActions(desktop).filter((a) => (!f || a.label.toLowerCase().includes(f) || km.keys(keyRowId(a, mode)).some((k) => k.toLowerCase().includes(f))));
}

/** What is odd about an action's keys: another action has one too, a text box takes it, the browser keeps it. */
export function keyWarnings(km: Keymap, id: string, a: KeyAction, keys: Combo[], desktop: boolean): string[] {
  return keys.flatMap((k) => {
    const out: string[] = [];
    const other = a.scope === "text" ? sameInMode(id, k, km) : km.clashes(a.id, k);
    if (other.length) out.push(`${k} is also ${other.map((o) => `“${o.label}”`).join(", ")}`);
    const hidden = km.hiddenBy(a.id, k);
    if (hidden.length)
      out.push(a.scope === "text" ? `in a text box ${k} is this, not ${hidden.map((o) => `“${o.label}”`).join(", ")}` : `in a text box ${k} is “${hidden[0].label}” instead`);
    if (!desktop && a.scope !== "desktop" && BROWSER_RESERVED.has(k)) out.push(`${k}: browsers keep it for themselves, so it works in the desktop app only`);
    return out;
  });
}

/** Other text actions with the same key in the same mode, and chords it would hide (a key that's a whole binding runs at once). */
function sameInMode(id: string, k: string, km: Keymap): KeyAction[] {
  const mode = id.slice(id.lastIndexOf("@") + 1);
  return textActions().filter((o) => {
    const oid = keyRowId(o, mode);
    if (oid === id) return false;
    return km.keys(oid).some((x) => x === k || x.startsWith(k + " ") || k.startsWith(x + " "));
  });
}

// ---- found by pressing them (user idea, 22 Dec 2026)

/** One press: its keys, and what it types when that is a symbol ("$"), which is how text keys are written. */
export interface Pressed {
  combo: Combo;
  symbol?: string;
}
export function readPress(e: KeyPress): Pressed | null {
  const combo = keyPressed(e);
  if (!combo) return null;
  const plain = e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
  return { combo, ...(plain && !/[\p{L}\p{N}\s]/u.test(e.key) && { symbol: e.key }) };
}
export const pressedText = (keys: Pressed[]) => keys.map((k) => k.symbol ?? k.combo).join(" ");
/** How a binding has what was pressed: 0 it is that, 1 it goes on from there, 2 it has it somewhere; null: not at all. */
export function pressedIn(binding: Combo, keys: Pressed[]): 0 | 1 | 2 | null {
  const parts = binding.split(" ");
  const from = parts.findIndex((_, i) => i + keys.length <= parts.length && keys.every((k, j) => parts[i + j] === k.combo || parts[i + j] === k.symbol));
  return from < 0 ? null : from > 0 ? 2 : parts.length > keys.length ? 1 : 0;
}
/** The actions with those keys, the nearest first: the text boxes' in every mode, each with the mode it is in. */
export function keyActionsPressed(km: Keymap, keys: Pressed[], desktop: boolean): { action: KeyAction; id: string; mode?: string }[] {
  const { modes } = km.setup();
  return allActions(desktop)
    .flatMap((action) => (action.scope === "text" ? modes.map((m) => ({ action, id: keyRowId(action, m.id), mode: m.name })) : [{ action, id: action.id }]))
    .flatMap((row) => {
      const near = km.keys(row.id).flatMap((k) => pressedIn(k, keys) ?? []);
      return near.length ? [{ row, near: Math.min(...near) }] : [];
    })
    .sort((x, y) => x.near - y.near)
    .map((x) => x.row);
}

/** Asked for from the palette too: the view listens for keys. */
let listening = false;
const asked = createListeners();
export const onListening = asked.subscribe;
export const isListening = () => listening;
export function listenForKeys(on: boolean) {
  listening = on;
  asked.changed();
}
