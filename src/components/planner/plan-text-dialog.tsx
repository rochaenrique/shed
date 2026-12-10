"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parsePlanText, planToText } from "@/core/plan-text";
import type { PlanInput } from "@/core/schema";
import { PALETTE, uid } from "./fields";

/**
 * The whole plan as one text (TODO 19): copy it out, or paste a plan in.
 * Errors are shown by line; Load makes one new version, so undo brings the old plan back.
 */
export function PlanTextDialog({ open, onOpenChange, inputs, onLoad }: { open: boolean; onOpenChange: (o: boolean) => void; inputs: PlanInput; onLoad: (p: PlanInput) => void }) {
  // nothing is computed while closed: this dialog is always mounted (in the header)
  const [text, setText] = useState(() => (open ? planToText(inputs) : ""));
  const [copied, setCopied] = useState(false);
  // opened from outside (the header button): start from the current plan, not the text of the last time
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setText(planToText(inputs));
  }
  const parsed = open ? parsePlanText(text, { base: inputs, palette: PALETTE, newId: uid }) : ({ ok: false, errors: [] } as const);
  const changed = open && parsed.ok && planToText(parsed.value) !== planToText(inputs);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setText(planToText(inputs));
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Plan as text</DialogTitle>
          <DialogDescription>
            Every part of the plan in one text: copy it to keep or share, or paste a plan and load it. Sections: # plan, # week, # changes, # approximate, # work, # pins.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          aria-label="Plan text"
          className="h-[55vh] w-full resize-none rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
        {!parsed.ok && (
          <ul className="max-h-28 overflow-y-auto text-xs text-red-300" data-testid="plan-text-errors">
            {parsed.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={async () => {
              await navigator.clipboard?.writeText(text).catch(() => undefined);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            disabled={!parsed.ok || !changed}
            onClick={() => {
              if (!parsed.ok) return;
              onLoad(parsed.value);
              onOpenChange(false);
            }}
          >
            Load as new version
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
