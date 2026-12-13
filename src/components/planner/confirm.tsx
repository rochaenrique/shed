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
  resolve: (ok: boolean) => void;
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
  const answer = (ok: boolean) => {
    if (!a) return;
    set(null);
    a.resolve(ok);
  };
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && answer(false)}>
      <DialogContent showCloseButton={false} className="max-w-md">
        <DialogTitle>{a?.title}</DialogTitle>
        {a?.message && <DialogDescription className="whitespace-pre-line">{a.message}</DialogDescription>}
        <DialogFooter>
          {a?.cancel !== null && (
            <Button variant="ghost" onClick={() => answer(false)}>
              {a?.cancel ?? "Cancel"}
            </Button>
          )}
          <Button autoFocus variant={a?.danger ? "destructive" : "default"} onClick={() => answer(true)}>
            {a?.ok ?? "OK"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
