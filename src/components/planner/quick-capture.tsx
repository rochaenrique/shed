"use client";

import { ChevronDown, Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyCapture, findParent, isInbox, parseCapture, type Capture } from "@/core/capture";
import { addDays, formatShort } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { findProject } from "@/core/projects";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { matches, projectRows, taskRows } from "@/core/task-rows";
import { PALETTE, uid } from "./fields";
import { ProjectList, TaskList } from "./task-list";
import type { Mutator } from "./use-planner";

/**
 * Add a task, the one way to create a task quickly (Today and the task
 * browser use it). Type a line and the panel shows what was understood;
 * anything can also be set with clicks: length, due date, a time it's due by
 * or pinned at, before / after another task (picked from the task list),
 * project (picked from the project list), essential. Enter adds.
 */
export function QuickCapture({
  inputs,
  sched,
  log,
  update,
  today,
  nowMinute,
  initialText = "",
  initialExtra = {},
  autoFocus,
  onAdded,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  today: string;
  nowMinute: number;
  initialText?: string;
  initialExtra?: Partial<Capture>;
  autoFocus?: boolean;
  onAdded?: (name: string) => void;
}) {
  const [text, setText] = useState(initialText);
  const [focused, setFocused] = useState(!!autoFocus);
  // values set by clicking, on top of what the text says
  const [extra, setExtra] = useState<Partial<Capture>>(initialExtra);
  const [picker, setPicker] = useState<null | "link" | "project">(null);
  const [linkKind, setLinkKind] = useState<"before" | "after">("before");
  const [q, setQ] = useState("");
  const parsed = text.trim() ? parseCapture(text, today, inputs.work) : null;
  const c: Capture | null = parsed ? { ...parsed, ...extra, ...(extra.by && !extra.date && !parsed.date && { date: today }) } : null;
  const parent = c ? findParent(inputs.work, c.parentRef) : undefined;
  const open = focused || text.trim().length > 0;
  const reset = () => {
    setText("");
    setExtra({});
    setPicker(null);
  };
  const submit = () => {
    if (!c) return;
    update((d) => void applyCapture(d, c, uid, PALETTE[d.work.filter((w) => !w.parent).length % PALETTE.length], PALETTE, { today, nowMinute }));
    onAdded?.(c.name);
    reset();
  };
  const set = (patch: Partial<Capture>) => setExtra((e) => ({ ...e, ...patch }));
  const rows = taskRows(inputs, sched, log, today).filter((r) => !r.done && r.status === "next" && matches(r, q));
  const projectName = c?.projects?.length === 1 ? c.projects[0] : (parent?.name ?? null);
  const chip = (label: string, value: string, clear?: () => void) => (
    <span className="flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs">
      {label && <span className="text-muted-foreground">{label}</span>} {value}
      {clear && (
        <button type="button" aria-label={`Clear ${label || value}`} onClick={clear} className="text-muted-foreground hover:text-foreground">
          <X className="size-3" />
        </button>
      )}
    </span>
  );
  const opt = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs";
  return (
    <div
      className="flex flex-col gap-2"
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false);
      }}
    >
      <div className="flex gap-2">
        <Input
          autoFocus={autoFocus}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape" && text) {
              e.stopPropagation();
              reset();
            }
          }}
          placeholder="Add a task: Call the bank 30m due Fri · Outline 1h before Essay"
          aria-label="Quick capture"
          className="h-9"
        />
        <Button size="sm" className="h-9" disabled={!c} onClick={submit}>
          <Plus /> Add
        </Button>
      </div>
      {open && (
        <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-muted/10 p-2" aria-label="Task options">
          {c ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Understood">
              {chip("task", c.name)}
              {c.hours !== undefined && chip("takes", fmtH(c.hours), extra.hours !== undefined ? () => set({ hours: undefined }) : undefined)}
              {c.date && chip(c.time || c.by ? "on" : "due", formatShort(c.date), extra.date ? () => set({ date: undefined }) : undefined)}
              {c.time && chip("at", c.time, extra.time ? () => set({ time: undefined }) : undefined)}
              {c.by && chip("by", c.by, extra.by ? () => set({ by: undefined }) : undefined)}
              {c.before && chip("before", c.before.name, extra.before ? () => set({ before: undefined }) : undefined)}
              {c.after && chip("after", c.after.name, extra.after ? () => set({ after: undefined }) : undefined)}
              {c.projects && c.projects.length > 1
                ? chip("in", c.projects.join(", "))
                : projectName && chip("in", projectName, extra.parentRef || extra.projects ? () => set({ parentRef: undefined, projects: undefined }) : undefined)}
              {projectName && !findProject(inputs.work, projectName) && !parent && <span className="text-xs text-muted-foreground">(new project)</span>}
              {c.essential && chip("", "essential", extra.essential ? () => set({ essential: false }) : undefined)}
              {isInbox(c) && <span className="text-xs text-amber-200/80">→ inbox (no length, due date or link yet)</span>}
              {c.by && c.date === today && <span className="text-xs text-muted-foreground">· re-plans the rest of today</span>}
              <span className="ml-auto text-[11px] text-muted-foreground">Enter to add · Esc to clear</span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Type a name, then details in words (<code>45m</code>, <code>due Fri</code>, <code>by 19:00</code>, <code>before Essay</code>, <code>#SO</code>, <code>!</code>) or with the buttons.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Takes</span>
            {[0.25, 0.5, 1, 2].map((h) => (
              <Button key={h} size="xs" variant={c?.hours === h ? "secondary" : "outline"} onClick={() => set({ hours: h })}>
                {fmtH(h)}
              </Button>
            ))}
            <span className="ml-2 text-muted-foreground">Due</span>
            <Button size="xs" variant={c?.date === today ? "secondary" : "outline"} onClick={() => set({ date: today })}>
              Today
            </Button>
            <Button size="xs" variant={c?.date === addDays(today, 1) ? "secondary" : "outline"} onClick={() => set({ date: addDays(today, 1) })}>
              Tomorrow
            </Button>
            <input type="date" aria-label="Due date" title="Due date" className={opt} value={extra.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <label className="flex items-center gap-1 text-muted-foreground">
              Done by
              <input type="time" step={900} aria-label="Done by" className={opt} value={extra.by ?? ""} onChange={(e) => set({ by: e.target.value || undefined, time: undefined })} />
            </label>
            <label className="flex items-center gap-1 text-muted-foreground">
              At
              <input type="time" step={900} aria-label="Pinned at" className={opt} value={extra.time ?? ""} onChange={(e) => set({ time: e.target.value || undefined, by: undefined })} />
            </label>
            <Button size="xs" variant={picker === "link" ? "secondary" : "outline"} onClick={() => setPicker((p) => (p === "link" ? null : "link"))}>
              Before / after a task <ChevronDown />
            </Button>
            <Button size="xs" variant={picker === "project" ? "secondary" : "outline"} onClick={() => setPicker((p) => (p === "project" ? null : "project"))}>
              {projectName ? `Project: ${projectName}` : "Project"} <ChevronDown />
            </Button>
            <Button size="xs" variant={c?.essential ? "secondary" : "outline"} onClick={() => set({ essential: !c?.essential })}>
              ! Essential
            </Button>
          </div>
          {picker === "link" && (
            <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
              <div className="flex gap-1 text-xs" role="radiogroup" aria-label="Before or after">
                {(["before", "after"] as const).map((k) => (
                  <Button key={k} size="xs" variant={linkKind === k ? "secondary" : "ghost"} role="radio" aria-checked={linkKind === k} onClick={() => setLinkKind(k)}>
                    {k === "before" ? "Must be done before…" : "Only after…"}
                  </Button>
                ))}
              </div>
              <TaskList
                rows={rows}
                query={q}
                onQuery={setQ}
                today={today}
                autoFocus
                className="max-h-56"
                onPick={(r) => {
                  const link = { id: r.w.id, name: r.w.name };
                  set(linkKind === "before" ? { before: link, after: undefined } : { after: link, before: undefined });
                  setPicker(null);
                  setQ("");
                }}
              />
            </div>
          )}
          {picker === "project" && (
            <ProjectList
              projects={projectRows(inputs, taskRows(inputs, sched, log, today))}
              value={parent && !parent.parent ? parent.id : null}
              allowNone
              onPick={(id) => {
                const p = id ? inputs.work.find((w: Work) => w.id === id) : undefined;
                set({ parentRef: p?.name, projects: undefined });
                setPicker(null);
              }}
              onNew={(name) => {
                set({ parentRef: undefined, projects: [name] });
                setPicker(null);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
