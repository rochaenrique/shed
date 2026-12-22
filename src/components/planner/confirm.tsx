"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";

/**
 * The app's own questions and notes, in the middle of the window (never the browser's confirm or alert):
 * `confirmIt` resolves true for OK, false for Cancel or Esc; `tellIt` shows a note with OK.
 */
interface Ask {
  title: string;
  message?: string;
  ok?: string;
  cancel?: string | null;
  danger?: boolean;
  /** several ways to go on, one under the other, each saying what it does (chooseIt) */
  choices?: Choice[];
  resolve: (ok: boolean, choice?: string) => void;
}
export interface Choice {
  key: string;
  label: string;
  hint?: string;
}

let open: Ask | null = null;
const listeners = new Set<() => void>();
const set = (a: Ask | null) => {
  open = a;
  for (const l of listeners) l();
};

export function confirmIt(o: Omit<Ask, "resolve">): Promise<boolean> {
  return new Promise((resolve) => {
    // a question still open is answered "no" by the new one
    open?.resolve(false);
    set({ ...o, resolve });
  });
}

/** A question with more than one way to go on: the key of the one picked (the first has the focus), null for Cancel or Esc. */
export function chooseIt(o: { title: string; message?: string; choices: Choice[] }): Promise<string | null> {
  return new Promise((resolve) => {
    open?.resolve(false);
    set({ ...o, resolve: (ok, choice) => resolve(ok ? (choice ?? null) : null) });
  });
}

/** Deleting a task (or several): the same question everywhere. */
export const confirmDelete = (what: string, inside: boolean, n = 1) =>
  confirmIt({
    title: n > 1 ? `Delete these ${n} tasks?` : `Delete “${what}”?`,
    message: `${inside ? (n > 1 ? "Everything inside them goes too. " : "Everything inside it goes too. ") : ""}Undo brings ${n > 1 ? "them" : "it"} back.`,
    ok: "Delete",
    danger: true,
  });

export const tellIt = (title: string, message?: string) => confirmIt({ title, message, ok: "OK", cancel: null }).then(() => undefined);

/** Mount once (the planner): shows the open question. */
export function ConfirmHost() {
  const a = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => open,
    () => null,
  );
  const answer = (ok: boolean, choice?: string) => {
    if (!a) return;
    set(null);
    a.resolve(ok, choice);
  };
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && answer(false)}>
      <DialogContent showCloseButton={false} className="max-w-md">
        <DialogTitle>{a?.title}</DialogTitle>
        {a?.message && <DialogDescription className="whitespace-pre-line">{a.message}</DialogDescription>}
        {a?.choices && (
          <div className="flex flex-col gap-1.5">
            {a.choices.map((c, i) => (
              <Button key={c.key} autoFocus={i === 0} variant={i === 0 ? "default" : "outline"} className="h-auto flex-col items-start gap-0 py-1.5 text-left whitespace-normal" onClick={() => answer(true, c.key)}>
                <span>{c.label}</span>
                {c.hint && <span className="text-xs font-normal opacity-75">{c.hint}</span>}
              </Button>
            ))}
          </div>
        )}
        <DialogFooter>
          {a?.cancel !== null && (
            <Button variant="ghost" onClick={() => answer(false)}>
              {a?.cancel ?? "Cancel"}
            </Button>
          )}
          {!a?.choices && (
            <Button autoFocus variant={a?.danger ? "destructive" : "default"} onClick={() => answer(true)}>
              {a?.ok ?? "OK"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
