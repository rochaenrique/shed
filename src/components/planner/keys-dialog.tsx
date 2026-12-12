"use client";

import { Keyboard, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BROWSER_RESERVED, comboOf, normalizeCombo, type Combo } from "@/core/keys";
import { inDesktopApp } from "@/lib/plan-store";
import { cn } from "@/lib/utils";
import {
  addTextMode,
  defaultKeysOf,
  KEY_ACTIONS,
  normalizeChord,
  removeTextMode,
  resetKeys,
  SCOPE_LABEL,
  setKeys,
  setMarkOn,
  setStartMode,
  setTextPreset,
  TEXT_PRESETS,
  textActions,
  updateTextMode,
  useKeymap,
  type KeyAction,
  type KeyScope,
} from "./keymap";

const ORDER: KeyScope[] = ["global", "list", "palette", "outline", "grid", "text", "desktop"];

/**
 * Keyboard shortcuts: every action's keys, changed by pressing the new ones ("Add keys") or
 * typing them ("ctrl+p"). Kept on this device (keymap.ts), so the desktop app and a
 * browser each have their own.
 */
export function KeysDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const km = useKeymap();
  const [filter, setFilter] = useState("");
  const [modePick, setMode] = useState<string | null>(null);
  const desktop = inDesktopApp();
  const f = filter.trim().toLowerCase();
  const setup = km.setup();
  const mode = setup.modes.find((m) => m.id === modePick) ?? setup.modes.find((m) => m.id === setup.start) ?? setup.modes[0];
  // text keys are per mode: the rows are the mode's ("text:kill-line@normal")
  const all = [...KEY_ACTIONS.filter((a) => a.scope !== "text"), ...textActions()];
  const idOf = (a: KeyAction) => (a.scope === "text" ? `${a.id}@${mode.id}` : a.id);
  const shown = all.filter((a) => (desktop || a.scope !== "desktop") && (!f || a.label.toLowerCase().includes(f) || km.keys(idOf(a)).some((k) => k.toLowerCase().includes(f))));
  const changed = km.anyChanged();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="size-4" /> Keyboard shortcuts
          </DialogTitle>
          <DialogDescription>
            Kept on this device{desktop ? " (the desktop app)" : " (this browser)"}. Add keys by pressing them, or type them (ctrl+p). An action can have several keys.
            {!desktop && " Keys that work from any app can be set in the desktop app."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find an action or a key" aria-label="Find a shortcut" className="h-8" />
          <Button size="sm" variant="ghost" disabled={!changed} onClick={() => resetKeys()} title="Every action back to its default keys">
            <RotateCcw /> Reset all
          </Button>
        </div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {ORDER.map((scope) => {
            const rows = shown.filter((a) => a.scope === scope);
            if (rows.length === 0) return null;
            return (
              <section key={scope} className="mb-3">
                <h3 className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{scope === "global" && !f ? `${SCOPE_LABEL.global} (and every command)` : SCOPE_LABEL[scope]}</h3>
                {scope === "text" && (
                  <div className="mb-1 flex flex-wrap items-center gap-2 px-1 text-xs text-muted-foreground">
                    <span className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Text box keys">
                      {TEXT_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={km.preset() === p.id}
                          onClick={() => setTextPreset(p.id)}
                          className={cn("rounded px-2 py-0.5", km.preset() === p.id ? "bg-background text-foreground" : "hover:text-foreground")}
                        >
                          {p.label}
                        </button>
                      ))}
                    </span>
                    <span className="min-w-60 flex-1">
                      {km.preset() === "emacs"
                        ? "A mark (Ctrl+Space) and a kill ring. In a text box these win over the app's keys; Alt+X opens commands from anywhere. Ctrl+Z in a box undoes the box's typing."
                        : km.preset() === "vim"
                          ? "Normal, insert and visual modes; operators with motions (dw, cw, dd), counts (3w) and . to repeat. A box starts in insert; Esc goes to normal, a second Esc does what Esc does in the app. Alt+X opens commands."
                          : "The browser's own keys. Pick Emacs for a mark and a kill ring, Vim for modes, or give any of these keys by hand."}
                    </span>
                    {km.swaps().length > 0 && (
                      <p className="w-full text-amber-500" role="status">
                        Emacs keys replaced here: a browser keeps {km.swaps().map((s) => s.from.join(", ")).join(", ")} for itself (new window, close the tab, new tab), so in this browser{" "}
                        {km.swaps().map((s) => (s.to.length ? `${s.label.toLowerCase()} is ${s.to.join(" or ")}` : `${s.label.toLowerCase()} has no key`)).join(", ")}. The desktop app uses Emacs&apos;s own.
                      </p>
                    )}
                  </div>
                )}
                {scope === "text" && <ModesBar mode={mode.id} onMode={setMode} km={km} />}
                {rows.map((a) => (
                  <KeyRow key={idOf(a)} id={idOf(a)} action={a} desktop={desktop} km={km} />
                ))}
                {scope === "desktop" && km.trouble().length > 0 && (
                  <p className="px-1 text-xs text-destructive" role="status">
                    Kept the old keys: {km.trouble().join(" · ")}
                  </p>
                )}
              </section>
            );
          })}
          {shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nothing matches.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The modes of text boxes (core/text-modes.ts): a tab per mode, whose keys the rows below show;
 * what the mode does; the mode a box starts in; the mark; adding and removing modes.
 */
function ModesBar({ mode: id, onMode, km }: { mode: string; onMode: (id: string) => void; km: ReturnType<typeof useKeymap> }) {
  const setup = km.setup();
  const mode = setup.modes.find((m) => m.id === id) ?? setup.modes[0];
  const [naming, setNaming] = useState<string | null>(null);
  return (
    <div className="mb-1 flex flex-col gap-1 px-1 text-xs">
      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Modes">
        {setup.modes.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={m.id === mode.id}
            onClick={() => onMode(m.id)}
            className={cn("rounded border px-2 py-0.5", m.id === mode.id ? "border-sky-500 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {m.name}
            {m.id === setup.start && <span className="text-muted-foreground"> · start</span>}
          </button>
        ))}
        {naming === null ? (
          <Button size="xs" variant="ghost" onClick={() => setNaming("")} title="A mode where keys do other things; give its Go to keys in another mode">
            <Plus /> Add a mode
          </Button>
        ) : (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (!naming.trim()) return setNaming(null);
              onMode(addTextMode(naming));
              setNaming(null);
            }}
          >
            <Input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setNaming(null))} placeholder="Mode's name" aria-label="New mode's name" className="h-6 w-32 px-1.5 text-xs" />
            <Button type="submit" size="xs" variant="secondary">
              Add
            </Button>
          </form>
        )}
        <label className="ml-auto flex items-center gap-1 text-muted-foreground" title="Emacs's mark: Set the mark starts a region you steer by keys">
          <input type="checkbox" checked={setup.mark} onChange={(e) => setMarkOn(e.target.checked)} /> The mark
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        <label className="flex items-center gap-1">
          Name
          <Input value={mode.name} onChange={(e) => updateTextMode(mode.id, { name: e.target.value })} aria-label="Mode's name" className="h-6 w-28 px-1.5 text-xs" />
        </label>
        <label className="flex items-center gap-1" title="Keys with no action here type text (insert); off, they do nothing (normal)">
          <input type="checkbox" checked={mode.types} onChange={(e) => updateTextMode(mode.id, { types: e.target.checked })} /> Keys type text
        </label>
        <label className="flex items-center gap-1" title="Entering it starts a region at the cursor; leaving drops it (visual)">
          <input type="checkbox" checked={mode.selects} onChange={(e) => updateTextMode(mode.id, { selects: e.target.checked })} /> Selects
        </label>
        <label className="flex items-center gap-1">
          Cursor
          <select value={mode.cursor} onChange={(e) => updateTextMode(mode.id, { cursor: e.target.value as "bar" | "block" | "underline" })} aria-label="Mode's cursor" className="rounded border border-border bg-background px-1">
            <option value="bar">bar</option>
            <option value="block">block</option>
            <option value="underline">underline</option>
          </select>
        </label>
        {mode.id !== setup.start && (
          <Button size="xs" variant="ghost" onClick={() => setStartMode(mode.id)}>
            Start here
          </Button>
        )}
        {setup.modes.length > 1 && (
          <Button size="xs" variant="ghost" onClick={() => (removeTextMode(mode.id), onMode(setup.modes.find((m) => m.id !== mode.id)!.id))}>
            Remove the mode
          </Button>
        )}
      </div>
      {!setup.modes.some((m) => m.types) && <p className="text-amber-500">No mode types text: boxes can&apos;t be typed in. Turn on &ldquo;Keys type text&rdquo; for one.</p>}
    </div>
  );
}

function KeyRow({ id, action: a, desktop, km }: { id: string; action: KeyAction; desktop: boolean; km: ReturnType<typeof useKeymap> }) {
  const keys = km.keys(id);
  const [recording, setRecording] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // text keys can be chords: keys pressed within a moment of each other are one binding
  const chord = useRef<string[]>([]);
  const [chordText, setChordText] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const add = (c: Combo) => {
    setProblem(null);
    if (keys.includes(c)) return;
    // the desktop's keys are one each: the new one replaces it
    setKeys(id, a.scope === "desktop" ? [c] : [...keys, c]);
  };
  const warnings = keys.flatMap((k) => {
    const out: string[] = [];
    const other = a.scope === "text" ? sameInMode(id, k, km) : km.clashes(a.id, k);
    if (other.length) out.push(`${k} is also ${other.map((o) => `“${o.label}”`).join(", ")}`);
    const hidden = km.hiddenBy(a.id, k);
    if (hidden.length)
      out.push(a.scope === "text" ? `in a text box ${k} is this, not ${hidden.map((o) => `“${o.label}”`).join(", ")}` : `in a text box ${k} is “${hidden[0].label}” instead`);
    if (!desktop && a.scope !== "desktop" && BROWSER_RESERVED.has(k)) out.push(`${k}: browsers keep it for themselves, so it works in the desktop app only`);
    return out;
  });

  return (
    <div className="flex flex-col gap-0.5 rounded-md px-1 py-1 hover:bg-muted/30">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto min-w-40 text-sm">{a.label}</span>
        {keys.map((k) => (
          <kbd key={k} className="inline-flex items-center gap-0.5 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-xs">
            {k}
            <button type="button" aria-label={`Remove ${k} from ${a.label}`} className="text-muted-foreground hover:text-foreground" onClick={() => setKeys(id, keys.filter((x) => x !== k))}>
              <X className="size-3" />
            </button>
          </kbd>
        ))}
        {keys.length === 0 && <span className="text-xs text-muted-foreground">no keys</span>}
        {recording ? (
          <button
            type="button"
            autoFocus
            className="rounded border border-sky-500 bg-sky-500/10 px-2 py-0.5 text-xs text-sky-300"
            onBlur={() => {
              setRecording(false);
              chord.current = [];
              setChordText("");
            }}
            onKeyDownCapture={(e) => {
              // the next key pressed is the new one; Esc alone stops (type "esc" to use Esc)
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && chord.current.length === 0) return setRecording(false);
              const combo = comboOf(e.nativeEvent);
              if (!combo) return;
              if (a.scope !== "text") {
                add(combo);
                return setRecording(false);
              }
              // a symbol by what it types ("$"), as text keys read it
              const symbol = e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && !/[\p{L}\p{N}\s]/u.test(e.key) ? e.key : null;
              chord.current = [...chord.current, symbol ?? combo];
              setChordText(chord.current.join(" "));
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => {
                add(chord.current.join(" "));
                chord.current = [];
                setChordText("");
                setRecording(false);
              }, 900);
            }}
          >
            {chordText ? `${chordText} …` : a.scope === "text" ? "Press the keys (one or a chord)… (Esc stops)" : "Press the keys… (Esc stops)"}
          </button>
        ) : typed !== null ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const c = a.scope === "text" ? normalizeChord(typed) : normalizeCombo(typed);
              if (!c) return setProblem(`Can't read “${typed}”: write it as ctrl+shift+p, alt+up, esc…${a.scope === "text" ? " A chord: g g, ctrl+x ctrl+x." : ""}`);
              add(c);
              setTyped(null);
            }}
          >
            <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setTyped(null))} placeholder="ctrl+p" aria-label={`Keys for ${a.label}`} className="h-6 w-28 px-1.5 text-xs" />
            <Button type="submit" size="xs" variant="secondary">
              Add
            </Button>
          </form>
        ) : (
          <>
            <Button size="xs" variant="ghost" onClick={() => setRecording(true)} title="Press the keys to add">
              Add keys
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setTyped("")} title="Type the keys instead (for ones the browser or the system takes)">
              Type
            </Button>
          </>
        )}
        {km.changed(id) && (
          <Button size="icon-xs" variant="ghost" aria-label={`Reset ${a.label}`} title={`Back to ${defaultKeysOf(id).join(" or ") || "no keys"}`} onClick={() => resetKeys(id)}>
            <RotateCcw />
          </Button>
        )}
      </div>
      {(problem || warnings.length > 0) && (
        <p className={cn("text-xs", problem ? "text-destructive" : "text-amber-500")} role="status">
          {[problem, ...warnings].filter(Boolean).join(" · ")}
        </p>
      )}
    </div>
  );
}

/** Other text actions with the same key in the same mode, and chords it would hide (a key that's a whole binding runs at once). */
function sameInMode(id: string, k: string, km: ReturnType<typeof useKeymap>): KeyAction[] {
  const mode = id.slice(id.lastIndexOf("@") + 1);
  return textActions().filter((o) => {
    const oid = `${o.id}@${mode}`;
    if (oid === id) return false;
    return km.keys(oid).some((x) => x === k || x.startsWith(k + " ") || k.startsWith(x + " "));
  });
}
