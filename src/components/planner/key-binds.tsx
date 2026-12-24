"use client";

import { useEffect, useState } from "react";
import { comboOf, type Combo } from "@/core/keys";
import { cn } from "@/lib/utils";
import { Keycap } from "./key-hints";
import { setKeys } from "@/logic/keymap";
import { useKeymap } from "./use-stores";

/**
 * A command's keys where the command is (the palette; as raddbg and File Pilot have it): its keys, and +
 * to add one by pressing it. A key clicked is changed the same way: the next key replaces it, Delete
 * removes it. Esc stops. Keyboard shortcuts has the rest (text keys, chords, presets).
 */
export function KeyBinds({ id, editing, onEditing }: { id: string; editing: "add" | Combo | null; onEditing: (e: "add" | Combo | null) => void }) {
  const km = useKeymap();
  const keys = km.keys(id);
  const addKey = km.keys("palette-bind")[0];
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (editing === null) return;
    // before the palette and the app see it (window, capture): the next key is the new one
    const onKey = (e: KeyboardEvent) => {
      const c = comboOf(e);
      if (!c || ["Ctrl", "Alt", "Shift", "Meta"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (c === "Esc") return onEditing(null);
      const without = keys.filter((k) => k !== editing);
      if (editing !== "add" && (c === "Delete" || c === "Backspace")) {
        setKeys(id, without);
        setNote(`${editing} removed`);
      } else if (!keys.includes(c) || c === editing) {
        const at = editing === "add" ? keys.length : keys.indexOf(editing);
        setKeys(id, [...without.slice(0, at), c, ...without.slice(at)]);
        const other = km.clashes(id, c);
        setNote(other.length ? `${c} is also “${other.map((o) => o.label).join("”, “")}”` : null);
      }
      onEditing(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editing, id, keys, km, onEditing]);

  return (
    <span className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {note && <span className="text-[11px] text-amber-300/90">{note}</span>}
      {keys.map((k) =>
        editing === k ? (
          <Recording key={k} text="Press the new key… (Delete removes, Esc keeps)" />
        ) : (
          <button key={k} type="button" tabIndex={-1} title={`${k}: click to change it (Delete removes it)`} onClick={() => (setNote(null), onEditing(k))} className="rounded-[2px] hover:ring-1 hover:ring-sky-500/60">
            <Keycap combo={k} className="text-muted-foreground" />
          </button>
        ),
      )}
      {editing === "add" ? (
        <Recording text="Press the keys… (Esc stops)" />
      ) : (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Add a key"
          title={addKey ? `Add a key (${addKey} on the row)` : "Add a key"}
          onClick={() => (setNote(null), onEditing("add"))}
          className={cn("grid size-4 place-items-center rounded-[2px] border border-dashed border-border text-[11px] leading-none text-muted-foreground hover:border-sky-500/60 hover:text-foreground")}
        >
          +
        </button>
      )}
    </span>
  );
}

/** Focus comes here while recording: out of the search box, so its text keys (Ctrl+B…) can be recorded too. */
const Recording = ({ text }: { text: string }) => (
  <span
    role="status"
    tabIndex={-1}
    ref={(el) => el?.focus()}
    className="rounded-[2px] border border-sky-500 bg-sky-500/10 px-1.5 text-[11px] leading-4 text-sky-300 outline-none"
  >
    {text}
  </span>
);
