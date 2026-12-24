"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { answerQuestion, onQuestion, openQuestion } from "@/logic/questions";

/** Mount once (the planner): shows the open question (logic/questions.ts), in the middle of the window (never the browser's confirm or alert). */
export function ConfirmHost() {
  const a = useSyncExternalStore(onQuestion, openQuestion, () => null);
  const answer = answerQuestion;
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
