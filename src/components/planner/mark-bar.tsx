"use client";

import { ChevronLeft, ChevronRight, Frame, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { markIndex, marksOf, sameTarget, scopesOf, targetExists, targetFor, type MarkTarget, type ScopeKey } from "@/core/block-marks";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { marksFollow } from "@/logic/switches";
import { useKeymap, useSwitch, useSelectedTask } from "./use-stores";
import { hasMark, setMarks, takeWentTo } from "@/logic/marks";
import { useMarkFrom, useMarkTarget, usePickedBlock } from "./block-marks";
import { runCommand } from "@/logic/commands";
import { Keycap } from "./key-hints";
import { markLabel, marksText } from "./mark-label";
import { ProjectChip } from "./task-name";

const SCOPE_LABEL: Record<ScopeKey, string> = { task: "This task", parts: "With its parts", series: "Every repeat", event: "All its event makes", project: "Whole project" };

/** What closes with Esc on its own and doesn't say so: while one is open, Esc is its. The tour's offer isn't one: it only waits in a corner. */
const OVERLAYS = '[role="dialog"]:not([aria-label="Tutorial"]), [role="menu"], [data-slot="dialog-content"], [data-slot="select-content"]';

/**
 * While every block of something is shown (block-marks.ts): what it is, how many blocks and hours, next / previous,
 * the wider sets it belongs to, whether it follows the selection, and off. One strip for the whole app, over the
 * status bar; nothing at all while it's off.
 */
export function MarkBar({ inputs, sched }: { inputs: PlanInput; sched: Schedule | null }) {
  const target = useMarkTarget();
  return target ? <Bar target={target} inputs={inputs} sched={sched} /> : null;
}

function Bar({ target, inputs, sched }: { target: MarkTarget; inputs: PlanInput; sched: Schedule | null }) {
  const from = useMarkFrom();
  const follows = useSwitch(marksFollow);
  const selected = useSelectedTask();
  const picked = usePickedBlock();
  const km = useKeymap();
  const gone = !targetExists(inputs, sched, target);
  // deleted, or another plan opened
  useEffect(() => {
    if (gone) setMarks(null);
  }, [gone]);
  // following: another task selected is the one shown (not the block next / previous went to, which is one of these)
  const was = useRef({ selected, follows });
  useEffect(() => {
    const before = was.current;
    was.current = { selected, follows };
    if (!follows || !selected || (before.selected === selected && before.follows)) return;
    if (takeWentTo() === selected && before.follows) return;
    const next = targetFor(inputs, sched, selected);
    // another repeat of the same: still every repeat
    if (target.kind === "series" && sameTarget({ kind: "series", id: selected }, target)) return;
    setMarks(next, selected);
  }, [selected, follows, inputs, sched, target]);
  // Esc, when nothing else had a use for it: known once every other listener has run
  useEffect(() => {
    let overlay = false;
    const before = (e: KeyboardEvent) => {
      if (e.key === "Escape") overlay = !!document.querySelector(OVERLAYS);
    };
    const after = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "Escape" || overlay || el?.closest?.("input, textarea, select, [contenteditable]")) return;
      setTimeout(() => !e.defaultPrevented && setMarks(null));
    };
    window.addEventListener("keydown", before, true);
    window.addEventListener("keydown", after);
    return () => {
      window.removeEventListener("keydown", before, true);
      window.removeEventListener("keydown", after);
    };
  }, []);
  if (gone) return null;
  const label = markLabel(inputs, sched, target);
  const marks = sched && marksOf(inputs, sched, target);
  const here = picked && picked.workId === selected ? picked : null;
  const at = marks && here ? markIndex(marks.blocks, here) : -1;
  // what it can be widened to, or back
  const scopes = from ? scopesOf(inputs, sched, from) : [];
  const step = (dir: 1 | -1) => {
    const [id, title] = dir === 1 ? ["marks-next", "Next block"] : ["marks-prev", "Previous block"];
    const key = km.keys(`cmd:${id}`)[0];
    return (
      <button
        type="button"
        aria-label={title}
        title={`${title}, on another day too${key ? ` (${key})` : ""}`}
        disabled={!marks || !hasMark(marks, dir, here)}
        onClick={() => runCommand(id)}
        className="flex size-5 items-center justify-center rounded border border-border text-foreground outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-sky-400 disabled:opacity-30"
      >
        {dir === 1 ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
      </button>
    );
  };
  const off = km.keys("cmd:marks-task")[0];
  return (
    <div role="group" aria-label="Every block shown" data-testid="mark-bar" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-fuchsia-400/50 bg-fuchsia-950/40 px-3 py-1 text-xs">
      <span className="flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <Frame className="size-3.5 shrink-0 text-fuchsia-400" aria-hidden />
        <span className="text-fuchsia-200">Every block of</span>
        <span className="size-2 shrink-0 rounded-full" style={{ background: label.color }} aria-hidden />
        {label.project && <ProjectChip name={label.project} />}
        <span className="min-w-0 font-medium break-words text-foreground">{label.name}</span>
        {label.when && <span className="text-muted-foreground tabular-nums">{label.when}</span>}
      </span>
      <span className="flex items-center gap-1.5 tabular-nums">
        {step(-1)}
        <span role="status" data-testid="mark-count" title="Back-to-back blocks count as one. Days planned by week have hours, not blocks, so those are said apart." className="text-foreground">
          {marks ? `${at >= 0 && marks.blocks.length > 1 ? `${at + 1} of ` : ""}${marksText(marks)}` : "…"}
        </span>
        {step(1)}
      </span>
      {scopes.length > 1 && (
        <span role="group" aria-label="Show" className="flex flex-wrap items-center gap-0.5 rounded bg-muted/60 p-0.5">
          {scopes.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={sameTarget(s.target, target)}
              onClick={() => setMarks(s.target, from)}
              className={cn("rounded px-1.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400", sameTarget(s.target, target) && "bg-background text-foreground")}
            >
              {s.key === "task" && from?.includes("@") ? "This one" : SCOPE_LABEL[s.key]}
            </button>
          ))}
        </span>
      )}
      <button
        type="button"
        aria-pressed={follows}
        onClick={() => marksFollow.set(!follows)}
        title="On: selecting another task shows its blocks instead. Off: this stays while you select others."
        className="rounded border border-border px-1.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400"
      >
        Follows selection: {follows ? "on" : "off"}
      </button>
      <button type="button" aria-label="Stop showing every block" title={`Stop showing them (Esc${off ? `, or ${off} again` : ""})`} onClick={() => setMarks(null)} className="ml-auto flex items-center gap-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400">
        <Keycap combo="Esc" />
        <X className="size-3.5" />
      </button>
    </div>
  );
}
