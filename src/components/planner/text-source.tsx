"use client";

import { AlertCircle, Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ParseResult } from "@/core/text-format";

/**
 * Live text view of part of the plan. Every edit is parsed; valid text is
 * applied immediately, invalid text shows line-numbered errors and changes
 * nothing. When the plan changes elsewhere (undo, the visual editor), the text
 * is replaced by the new source, but our own edits keep the user's formatting.
 */
export function TextSource<T>({
  source,
  parse,
  toText,
  onValid,
  hint,
  label,
  rows = 9,
}: {
  /** current plan data, printed as text */
  source: string;
  parse: (text: string) => ParseResult<T>;
  /** how `source` will look after applying `value` (to recognise our own edits) */
  toText: (value: T) => string;
  onValid: (value: T) => void;
  hint: ReactNode;
  label: string;
  rows?: number;
}) {
  const [text, setText] = useState(source);
  const [errors, setErrors] = useState<string[]>([]);
  const [lastSource, setLastSource] = useState(source);
  const [ownSource, setOwnSource] = useState<string | null>(null);

  if (source !== lastSource) {
    setLastSource(source);
    if (source !== ownSource) {
      setText(source);
      setErrors([]);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        aria-label={label}
        value={text}
        rows={rows}
        spellCheck={false}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const res = parse(t);
          if (!res.ok) return setErrors(res.errors);
          setErrors([]);
          setOwnSource(toText(res.value));
          onValid(res.value);
        }}
        className="w-full resize-y rounded-md border border-input bg-input/30 px-2 py-1.5 text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      {errors.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-xs text-red-300" aria-live="polite">
          {errors.slice(0, 5).map((e) => (
            <li key={e} className="flex gap-1">
              <AlertCircle className="mt-0.5 size-3 shrink-0" />
              {e}
            </li>
          ))}
          {errors.length > 5 && <li className="pl-4">…and {errors.length - 5} more</li>}
          <li className="pl-4 text-muted-foreground">Not applied until the text is valid.</li>
        </ul>
      ) : (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Check className="size-3" /> Applied as you type.
        </p>
      )}
      <div className="text-xs text-muted-foreground">{hint}</div>
    </div>
  );
}
