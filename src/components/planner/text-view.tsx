"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { parsePlanText, planToText } from "@/core/plan-text";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { PALETTE, uid } from "@/logic/ids";
import { KeyHints } from "./key-hints";
import { listAction, listStep } from "@/logic/lister";
import type { ListRequest } from "./lister-view";

/** The text's sections: the line each "# name" header is on, and how many lines it holds. */
export function textSections(text: string): { name: string; at: number; lines: number }[] {
  const out: { name: string; at: number; lines: number }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const m = /^#\s*(.+?)\s*$/.exec(line);
    if (m) out.push({ name: m[1], at, lines: 0 });
    else if (out.length && line.trim()) out[out.length - 1].lines++;
    at += line.length + 1;
  }
  return out;
}

/**
 * The whole plan as one text (TODO 19), a view of its own: its sections listed (Enter goes to one), the text to
 * edit, copy or paste over, and Load, which makes one new version (undo brings the old plan back). Errors show
 * by line.
 */
export function PlanTextView({ inputs, onLoad, request, onRequestDone }: { inputs: PlanInput; onLoad: (p: PlanInput) => void; request?: ListRequest; onRequestDone?: () => void }) {
  const source = planToText(inputs);
  // what was typed; null while it is the plan's own text, which then follows every change
  const [draft, setDraft] = useState<{ text: string; from: string } | null>(null);
  const text = draft?.text ?? source;
  const [copied, setCopied] = useState(false);
  const [at, setAt] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const sections = textSections(text);
  const i = Math.max(0, Math.min(at, sections.length - 1));
  const parsed = parsePlanText(text, { base: inputs, palette: PALETTE, newId: uid });
  const changed = parsed.ok && planToText(parsed.value) !== source;
  const stale = !!draft && draft.from !== source;

  const goTo = (n: number) => {
    const s = sections[n];
    const el = area.current;
    if (!s || !el) return;
    setAt(n);
    el.focus();
    el.setSelectionRange(s.at, s.at);
    // the section's header at the top
    const line = text.slice(0, s.at).split("\n").length - 1;
    el.scrollTop = line * parseFloat(getComputedStyle(el).lineHeight || "20");
  };
  const load = () => {
    if (!parsed.ok || !changed) return;
    onLoad(parsed.value);
    setDraft(null);
  };
  const copy = async () => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const run = (id: string) => {
    if (id === "load") load();
    else if (id === "copy") void copy();
    else if (id === "reload") setDraft(null);
    else if (id === "focus") area.current?.focus();
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  const done = useRef(0);
  useEffect(() => {
    if (!request || done.current === request.n) return;
    done.current = request.n;
    setTimeout(() => latest.current(request.id), 60);
    onRequestDone?.();
  }, [request, onRequestDone]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Button size="xs" disabled={!parsed.ok || !changed} onClick={load}>
          Load as new version
        </Button>
        <Button size="xs" variant="ghost" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button size="xs" variant="ghost" disabled={!draft} onClick={() => setDraft(null)}>
          Discard edits
        </Button>
        <span className="text-muted-foreground">Every part of the plan in one text: copy it to keep or share, or paste a plan and load it.</span>
        {stale && <span className="text-amber-200">The plan changed since you started editing: Load replaces those changes (Undo brings them back).</span>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 @xl:flex-row">
        <ul
          role="listbox"
          aria-label="Sections"
          tabIndex={0}
          aria-activedescendant={sections[i] ? `plan-section-${i}` : undefined}
          className="flex shrink-0 flex-wrap gap-0.5 rounded-md border border-border/60 p-1 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60 @xl:w-44 @xl:flex-col @xl:flex-nowrap @xl:overflow-auto"
          onKeyDown={(e) => {
            const a = listAction(e);
            const step = listStep(a, i, sections.length);
            if (step !== null) setAt(step);
            else if (a === "list-open") goTo(i);
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          {sections.map((s, n) => (
            <li
              key={`${s.name}-${n}`}
              id={`plan-section-${n}`}
              role="option"
              aria-selected={n === i}
              onClick={() => goTo(n)}
              className={cn("flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1", n === i ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <span># {s.name}</span>
              <span className="tabular-nums">{s.lines}</span>
            </li>
          ))}
        </ul>
        <textarea
          ref={area}
          value={text}
          onChange={(e) => setDraft({ text: e.target.value, from: draft?.from ?? source })}
          spellCheck={false}
          wrap="off"
          aria-label="Plan text"
          className="min-h-64 w-full flex-1 resize-none rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
      </div>
      {!parsed.ok && (
        <ul className="max-h-28 shrink-0 overflow-y-auto text-xs text-red-300" data-testid="plan-text-errors">
          {parsed.errors.map((e, n) => (
            <li key={n}>{e}</li>
          ))}
        </ul>
      )}
      <KeyHints
        className="shrink-0 text-[11px] text-muted-foreground"
        hints={[
          { ids: ["list-up", "list-down"], label: "section" },
          { ids: ["list-open"], label: "go to it in the text" },
        ]}
      />
    </div>
  );
}
