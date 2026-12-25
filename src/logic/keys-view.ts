import { BROWSER_RESERVED, type Combo } from "@/core/keys";
import { KEY_ACTIONS, textActions, type KeyAction, type keymapNow } from "./keymap";

/** Keyboard shortcuts: the actions listed, and what there is to say of an action's keys. */
type Keymap = ReturnType<typeof keymapNow>;

/** A row's keymap id: text keys are per mode ("text:kill-line@normal"). */
export const keyRowId = (a: KeyAction, mode: string) => (a.scope === "text" ? `${a.id}@${mode}` : a.id);

/** The actions whose name or keys have the text; the desktop app's only there. */
export function keyActionsShown(km: Keymap, mode: string, filter: string, desktop: boolean): KeyAction[] {
  const f = filter.trim().toLowerCase();
  // a grid's cursor and the outline's selecting have the moving keys (keymap.ts `same`): not their own rows
  const all = [...KEY_ACTIONS.filter((a) => a.scope !== "text" && !a.same), ...textActions()];
  return all.filter((a) => (desktop || a.scope !== "desktop") && (!f || a.label.toLowerCase().includes(f) || km.keys(keyRowId(a, mode)).some((k) => k.toLowerCase().includes(f))));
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
