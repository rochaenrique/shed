"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readRange, writeRange } from "@/core/time-range";
import { TimeRangeField } from "./time-range-field";

export interface AskField {
  label: string;
  /** for "range": "HH:MM-HH:MM" */
  value: string;
  type?: "text" | "time" | "date" | "number" | "range";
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
 * Ask for one or a few values in a panel at the side, like the task panel
 * (not a dialog over the page), so the day and the plan stay in view while
 * you decide. `ask` resolves with the values, or null when cancelled.
 */
export function useAsk() {
  const [p, setP] = useState<Pending | null>(null);
  const [values, setValues] = useState<string[]>([]);
  const ask = (o: Omit<Pending, "resolve">): Promise<string[] | null> =>
    new Promise((resolve) => {
      // a panel still open is cancelled by the new one
      setP((old) => {
        old?.resolve(null);
        return { ...o, resolve };
      });
      setValues(o.fields.map((f) => f.value));
    });
  const close = (v: string[] | null) => {
    p?.resolve(v);
    setP(null);
  };
  const error = p?.check?.(values) ?? null;
  // Esc closes it, wherever the focus is
  useEffect(() => {
    if (!p) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      p.resolve(null);
      setP(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);
  const setAt = (i: number, v: string) => setValues((vs) => vs.map((x, j) => (j === i ? v : x)));
  const dialog = p && (
    <aside
      role="dialog"
      aria-modal={false}
      aria-label={p.title}
      className="fixed inset-x-2 bottom-2 z-50 flex max-h-[85vh] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-4 text-sm shadow-xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-auto sm:w-[24rem]"
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="font-medium">{p.title}</h2>
          {p.hint && <p className="text-xs text-muted-foreground">{p.hint}</p>}
        </div>
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={() => close(null)}>
          <X />
        </Button>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!error) close(values);
        }}
      >
        {p.fields.map((f, i) =>
          f.type === "range" ? (
            <div key={i} className="flex flex-col gap-1 text-xs text-muted-foreground">
              {f.label}
              <TimeRangeField value={readRange(values[i] ?? "") ?? readRange(f.value) ?? { start: 9 * 60, end: 10 * 60 }} onChange={(r) => setAt(i, writeRange(r))} />
            </div>
          ) : (
            <label key={i} className="flex flex-col gap-1 text-xs text-muted-foreground">
              {f.label}
              <Input
                autoFocus={i === 0}
                type={f.type ?? "text"}
                step={f.type === "time" ? 300 : undefined}
                value={values[i] ?? ""}
                placeholder={f.placeholder}
                onChange={(e) => setAt(i, e.target.value)}
                className="text-sm text-foreground"
              />
            </label>
          ),
        )}
        {error && <p className="text-xs text-red-300">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={() => close(null)}>
            Cancel
          </Button>
          <Button type="submit" disabled={!!error}>
            {p.ok ?? "OK"}
          </Button>
        </div>
      </form>
    </aside>
  );
  return { ask, dialog };
}
