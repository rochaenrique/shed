"use client";

import { Keyboard, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BROWSER_RESERVED, comboOf, normalizeCombo, type Combo } from "@/core/keys";
import { inDesktopApp } from "@/lib/plan-store";
import { cn } from "@/lib/utils";
import { defaultKeys, KEY_ACTIONS, resetKeys, SCOPE_LABEL, setKeys, setTextPreset, TEXT_PRESETS, useKeymap, type KeyAction, type KeyScope } from "./keymap";

const ORDER: KeyScope[] = ["global", "list", "palette", "outline", "grid", "text", "desktop"];

/**
 * Keyboard shortcuts: every action's keys, changed by pressing the new ones ("Add keys") or
 * typing them ("ctrl+p"). Kept on this device (keymap.ts), so the desktop app and a
 * browser each have their own.
 */
export function KeysDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const km = useKeymap();
  const [filter, setFilter] = useState("");
  const desktop = inDesktopApp();
  const f = filter.trim().toLowerCase();
  const shown = KEY_ACTIONS.filter((a) => (desktop || a.scope !== "desktop") && (!f || a.label.toLowerCase().includes(f) || km.keys(a.id).some((k) => k.toLowerCase().includes(f))));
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
                        : "The browser's own keys. Pick Emacs for a mark and a kill ring, or give any of these keys by hand. Vim comes next."}
                    </span>
                    {km.swaps().length > 0 && (
                      <p className="w-full text-amber-500" role="status">
                        Emacs keys replaced here: a browser keeps {km.swaps().map((s) => s.from.join(", ")).join(", ")} for itself (new window, close the tab, new tab), so in this browser{" "}
                        {km.swaps().map((s) => `${s.label.toLowerCase()} is ${s.to.join(" or ")}`).join(", ")}. The desktop app uses Emacs&apos;s own.
                      </p>
                    )}
                  </div>
                )}
                {rows.map((a) => (
                  <KeyRow key={a.id} action={a} desktop={desktop} km={km} />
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

function KeyRow({ action: a, desktop, km }: { action: KeyAction; desktop: boolean; km: ReturnType<typeof useKeymap> }) {
  const keys = km.keys(a.id);
  const [recording, setRecording] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const add = (c: Combo) => {
    setProblem(null);
    if (keys.includes(c)) return;
    // the desktop's keys are one each: the new one replaces it
    setKeys(a.id, a.scope === "desktop" ? [c] : [...keys, c]);
  };
  const warnings = keys.flatMap((k) => {
    const out: string[] = [];
    const other = km.clashes(a.id, k);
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
            <button type="button" aria-label={`Remove ${k} from ${a.label}`} className="text-muted-foreground hover:text-foreground" onClick={() => setKeys(a.id, keys.filter((x) => x !== k))}>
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
            onBlur={() => setRecording(false)}
            onKeyDownCapture={(e) => {
              // the next key pressed is the new one; Esc alone stops (type "esc" to use Esc)
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return setRecording(false);
              const c = comboOf(e.nativeEvent);
              if (!c) return;
              add(c);
              setRecording(false);
            }}
          >
            Press the keys… (Esc stops)
          </button>
        ) : typed !== null ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const c = normalizeCombo(typed);
              if (!c) return setProblem(`Can't read “${typed}”: write it as ctrl+shift+p, alt+up, esc…`);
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
        {km.changed(a.id) && (
          <Button size="icon-xs" variant="ghost" aria-label={`Reset ${a.label}`} title={`Back to ${defaultKeys(a).join(" or ") || "no keys"}`} onClick={() => resetKeys(a.id)}>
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
