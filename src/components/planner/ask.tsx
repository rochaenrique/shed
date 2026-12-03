"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export interface AskField {
  label: string;
  value: string;
  type?: "text" | "time" | "date" | "number";
  placeholder?: string;
}

interface Pending {
  title: string;
  hint?: string;
  fields: AskField[];
  ok?: string;
  /** a message for values that can't be used; null when they're fine */
  check?: (values: string[]) => string | null;
  resolve: (v: string[] | null) => void;
}

/**
 * Ask for one or a few values in the app's own dialog (instead of the
 * browser's prompt, which blocks the page and skips the app's checks).
 * `ask` resolves with the values, or null when cancelled.
 */
export function useAsk() {
  const [p, setP] = useState<Pending | null>(null);
  const [values, setValues] = useState<string[]>([]);
  const first = useRef<HTMLInputElement>(null);
  const ask = (o: Omit<Pending, "resolve">): Promise<string[] | null> =>
    new Promise((resolve) => {
      setValues(o.fields.map((f) => f.value));
      setP({ ...o, resolve });
    });
  const close = (v: string[] | null) => {
    p?.resolve(v);
    setP(null);
  };
  const error = p?.check?.(values) ?? null;
  const dialog = (
    <Dialog open={!!p} onOpenChange={(o) => !o && close(null)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{p?.title}</DialogTitle>
          {p?.hint && <DialogDescription>{p.hint}</DialogDescription>}
        </DialogHeader>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!error) close(values);
          }}
        >
          {p?.fields.map((f, i) => (
            <label key={i} className="flex flex-col gap-1 text-xs text-muted-foreground">
              {f.label}
              <Input
                ref={i === 0 ? first : undefined}
                autoFocus={i === 0}
                type={f.type ?? "text"}
                step={f.type === "time" ? 300 : undefined}
                value={values[i] ?? ""}
                placeholder={f.placeholder}
                onChange={(e) => setValues((vs) => vs.map((x, j) => (j === i ? e.target.value : x)))}
                className="text-sm text-foreground"
              />
            </label>
          ))}
          {error && <p className="text-xs text-red-300">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => close(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!!error}>
              {p?.ok ?? "OK"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
  return { ask, dialog };
}
