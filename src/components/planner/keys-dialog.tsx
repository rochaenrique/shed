"use client";

import { Keyboard, KeyboardMusic, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Combo } from "@/core/keys";
import { inDesktopApp } from "@/lib/plan-store";
import { cn } from "@/lib/utils";
import { addTextMode, defaultKeysOf, type KeyAction, keyPressed, type KeyScope, readKeys, removeTextMode, resetKeys, SCOPE_LABEL, setKeys, setMarkOn, setStartMode, setTextPreset, TEXT_PRESETS, updateTextMode } from "@/logic/keymap";
import { isListening, keyActionsPressed, keyActionsShown, keyRowId, keyWarnings, listenForKeys, onListening, type Pressed, pressedIn, pressedText, readPress } from "@/logic/keys-view";
import { useKeymap } from "./use-stores";
import { litText } from "@/logic/lit";
import { Lit, LitSearch, useLits } from "./lit";

const ORDER: KeyScope[] = ["list", "global", "find", "palette", "outline", "grid", "text", "desktop"];

/**
 * Keyboard shortcuts: every action's keys, changed by pressing the new ones ("Add keys") or
 * typing them ("ctrl+p"). Kept on this device (keymap.ts), so the desktop app and a
 * browser each have their own. A tab of the dock (the "keys" view), not a dialog (13 Dec 2026).
 */
export function KeysView() {
  const km = useKeymap();
  const [filter, setFilter] = useState("");
  const [modePick, setMode] = useState<string | null>(null);
  const desktop = inDesktopApp();
  const f = filter.trim().toLowerCase();
  const setup = km.setup();
  const mode = setup.modes.find((m) => m.id === modePick) ?? setup.modes.find((m) => m.id === setup.start) ?? setup.modes[0];
  // text keys are per mode: the rows are the mode's
  const listening = useSyncExternalStore(onListening, isListening, () => false);
  const [pressed, setPressed] = useState<Pressed[]>([]);
  const byPress = listening || pressed.length > 0;
  // (pressed keys are looked for in every mode)
  const shown: ReturnType<typeof keyActionsPressed> = pressed.length ? keyActionsPressed(km, pressed, desktop) : keyActionsShown(km, mode.id, byPress ? "" : filter, desktop).map((action) => ({ action, id: keyRowId(action, mode.id) }));
  const changed = km.anyChanged();
  const lits = useLits(() => (byPress ? null : litText(filter)), [filter, byPress]);

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <Keyboard className="size-4" /> Keyboard shortcuts
          </h2>
          <p className="text-xs text-muted-foreground">
            Kept on this device{desktop ? " (the desktop app)" : " (this browser)"}. Add keys by pressing them, or type them (ctrl+p). An action can have several keys.
            {!desktop && " Keys that work from any app can be set in the desktop app."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {byPress ? (
            <PressedKeys listening={listening} pressed={pressed} onPress={(k) => setPressed((all) => [...all, k])} onClear={() => (listenForKeys(false), setPressed([]))} />
          ) : (
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find an action or a key" aria-label="Find a shortcut" data-list-search="keys" className="h-8" />
          )}
          {!byPress && (
            <Button size="sm" variant="outline" onClick={() => listenForKeys(true)} title="Press keys to see what they do; nothing runs while it listens">
              <KeyboardMusic /> Press keys
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={!changed} onClick={() => resetKeys()} title="Every action back to its default keys">
            <RotateCcw /> Reset all
          </Button>
        </div>
        <LitSearch by={lits}>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {ORDER.map((scope) => {
            const rows = shown.filter((x) => x.action.scope === scope);
            if (rows.length === 0) return null;
            return (
              <section key={scope} className="mb-3" data-keylist>
                <h3 className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{scope === "global" && !f && !pressed.length ? `${SCOPE_LABEL.global} (and every command)` : SCOPE_LABEL[scope]}</h3>
                {scope === "text" && !pressed.length && (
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
                {scope === "text" && !pressed.length && <ModesBar mode={mode.id} onMode={setMode} km={km} />}
                {rows.map((x) => (
                  <KeyRow key={x.id} id={x.id} action={x.action} mode={x.mode} desktop={desktop} km={km} pressed={pressed} />
                ))}
                {scope === "desktop" && km.trouble().length > 0 && (
                  <p className="px-1 text-xs text-destructive" role="status">
                    Kept the old keys: {km.trouble().join(" · ")}
                  </p>
                )}
              </section>
            );
          })}
          {shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{pressed.length ? `Nothing uses ${pressedText(pressed)}.` : "Nothing matches."}</p>}
        </div>
        </LitSearch>
    </div>
  );
}

/** In the search's place: what was pressed so far, while it listens and after. Esc alone stops, and what was found stays; × clears it. */
function PressedKeys({ listening, pressed, onPress, onClear }: { listening: boolean; pressed: Pressed[]; onPress: (k: Pressed) => void; onClear: () => void }) {
  const box = useRef<HTMLButtonElement>(null);
  const since = useRef(0);
  useEffect(() => {
    if (!listening) return;
    since.current = Date.now();
    box.current?.focus();
    // (the palette hands the focus back as it closes: once more after it)
    const again = setTimeout(() => box.current?.focus(), 250);
    return () => clearTimeout(again);
  }, [listening]);
  const text = pressedText(pressed);
  return (
    <span className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-md border border-sky-500 bg-sky-500/10 pr-1">
      <button
        ref={box}
        type="button"
        aria-label={listening ? "Press the keys to find" : `Keys pressed: ${text}. Go on pressing`}
        className="h-full min-w-0 flex-1 truncate px-2.5 text-left font-mono text-sm text-sky-300 outline-none"
        onClick={() => listenForKeys(true)}
        onBlur={() => listening && Date.now() - since.current > 400 && listenForKeys(false)}
        onKeyDownCapture={(e) => {
          if (!listening) return;
          // nothing pressed here runs
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return listenForKeys(false);
          const k = readPress(e.nativeEvent);
          if (k) onPress(k);
        }}
      >
        {text ? `${text}${listening ? " …" : ""}` : "Press the keys… (Esc stops)"}
      </button>
      <Button size="icon-xs" variant="ghost" aria-label="Clear the keys pressed" onClick={onClear}>
        <X />
      </Button>
    </span>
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

function KeyRow({ id, action: a, mode, desktop, km, pressed }: { id: string; action: KeyAction; /** the text boxes' mode, said when it isn't the one picked above */ mode?: string; desktop: boolean; km: ReturnType<typeof useKeymap>; /** the keys looked for by pressing them */ pressed: Pressed[] }) {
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
  const warnings = keyWarnings(km, id, a, keys, desktop);

  return (
    <div className="flex flex-col gap-0.5 rounded-md px-1 py-1 hover:bg-muted/30">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto min-w-40 text-sm"><Lit text={a.label} />{mode && <span className="text-xs text-muted-foreground"> in {mode}</span>}</span>
        {keys.map((k) => (
          <kbd key={k} className={cn("inline-flex items-center gap-0.5 rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-xs", pressed.length && pressedIn(k, pressed) !== null ? "border-sky-500 text-sky-300" : "border-border")}>
            <Lit text={k} />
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
              const combo = keyPressed(e.nativeEvent);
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
              const c = readKeys(typed, a.scope);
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
