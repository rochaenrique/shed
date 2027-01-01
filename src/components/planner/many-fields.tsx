"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Mutator } from "@/logic/session";
import type { ManyField } from "@/logic/setup-many";

/** The fields several picked rows share (logic/setup-many.ts): a value given goes to all of them, as one Undo. `children`: what else can be done to all. */
export function ManyFields({ fields, n, update, children }: { fields: ManyField[]; n: number; update: (m: Mutator) => void; children: ReactNode }) {
  return (
    <div data-list-fields className="flex flex-col gap-2 text-xs">
      {fields.length > 0 && <p className="text-muted-foreground">What you set here is set on all {n}.</p>}
      {fields.map((f) => (
        <label key={f.id} className="flex items-center gap-2">
          <span className="w-32 shrink-0 text-muted-foreground">{f.label}</span>
          {f.options ? (
            <select
              aria-label={f.label}
              value={f.value ?? "?"}
              onChange={(e) => update((d) => f.give(d, e.target.value))}
              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-1.5 text-foreground"
            >
              {f.value === null && (
                <option value="?" disabled>
                  different
                </option>
              )}
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <Typed key={f.value} field={f} update={update} />
          )}
        </label>
      ))}
      {fields.length === 0 && <p className="text-muted-foreground">They have no field in common to set here.</p>}
      <div className="flex flex-wrap gap-1" data-roving>
        {children}
      </div>
    </div>
  );
}

/** Kept with Enter or on leaving it, and only when something was typed: a look at it changes nothing. */
function Typed({ field: f, update }: { field: ManyField; update: (m: Mutator) => void }) {
  const [text, setText] = useState<string | null>(null);
  const list = useId();
  const wrong = text === null ? null : (f.wrong?.(text) ?? null);
  const save = () => {
    if (text === null || wrong) return;
    setText(null);
    if (text !== f.value) update((d) => f.give(d, text));
  };
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-1">
        <Input
          className="h-7 min-w-0 flex-1 px-2 text-xs"
          aria-label={f.label}
          aria-invalid={!!wrong}
          list={f.suggest && list}
          value={text ?? f.value ?? ""}
          placeholder={f.value === null ? "different" : f.placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") setText(null);
          }}
        />
        {f.value === null && text === null && (
          <Button size="xs" variant="ghost" onClick={() => update((d) => f.give(d, ""))} title={`No ${f.label.toLowerCase()} on any of them`}>
            Clear
          </Button>
        )}
      </span>
      {wrong && <span className="text-amber-300">{wrong}</span>}
      {f.suggest && (
        <datalist id={list}>
          {f.suggest.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
    </span>
  );
}
