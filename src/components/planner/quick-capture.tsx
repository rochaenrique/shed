"use client";

import { DateField, TimeField } from "./pickers";
import { listAction, listStep } from "./lister";
import { Bell, ChevronDown, Plus, X } from "lucide-react";
import { onItsDates, repeatText } from "@/core/repeat";
import { useImperativeHandle, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyCapture, findParent, isInbox, parseCapture, type Capture } from "@/core/capture";
import { addDays, formatShort } from "@/core/dates";
import { withTime } from "@/core/due-time";
import type { LogEntry } from "@/core/log";
import { findProject } from "@/core/projects";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { matches, projectRows, taskRows } from "@/core/task-rows";
import { dueBeforeExam } from "@/core/project-link";
import { PALETTE, uid } from "./fields";
import { useSearchMode } from "./search-mode";
import { ProjectList, TaskList } from "./task-list";
import type { Mutator } from "./use-planner";
import { ancestors, placeWork } from "@/core/work";
import { PlaceDialog } from "./place-dialog";
import { parseWorkDuring } from "@/core/schedule-command";
import { applyEdit, describeEdit } from "@/core/schedule-edits";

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
  text: controlledText,
  onText,
  bare,
  ref,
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
  /** after adding: the task's name, or (applied) what a schedule line like "work during Lunch at 50%" did */
  onAdded?: (name: string, applied?: boolean) => void;
  /** controlled text (the task browser's search box is the input) */
  text?: string;
  onText?: (t: string) => void;
  /** no input of its own: only the options panel (the caller's input holds the text) */
  bare?: boolean;
  ref?: Ref<QuickCaptureHandle>;
}) {
  const [ownText, setOwnText] = useState(initialText);
  const text = controlledText ?? ownText;
  const setText = onText ?? setOwnText;
  const [sug, setSug] = useState(0);
  // suggestion lists closed with Esc, by where their keyword is ("12:before"), so typing on doesn't reopen them
  const [closed, setClosed] = useState<string[]>([]);
  const [focused, setFocused] = useState(!!autoFocus);
  // values set by clicking, on top of what the text says
  const [extra, setExtra] = useState<Partial<Capture>>(initialExtra);
  const [picker, setPicker] = useState<null | "link" | "project">(null);
  // an exact place in the tree (Place…): its parent and the part it goes before; wins over #project
  const [place, setPlace] = useState<{ parent: string | undefined; before: string | undefined } | null>(null);
  const [placing, setPlacing] = useState(false);
  const placeText = place
    ? (() => {
        const path = place.parent ? [...ancestors(inputs.work, place.parent).reverse(), inputs.work.find((w) => w.id === place.parent)].map((w) => w?.name).join(" › ") : "top level";
        const before = place.before ? inputs.work.find((w) => w.id === place.before)?.name : undefined;
        return before ? `${path}, before ${before}` : `${path}, last`;
      })()
    : null;
  const [linkKind, setLinkKind] = useState<"before" | "after">("before");
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const parsed = text.trim() ? parseCapture(text, today, inputs.work, { nowMinute, places: (inputs.places ?? []).map((x) => x.name), plan: inputs }) : null;
  // what was pre-filled (from a similar task) only fills what the line doesn't say; a click still wins over the line
  const [prefilled] = useState(initialExtra);
  const clicked = Object.fromEntries(Object.entries(extra).filter(([k, v]) => !(parsed?.[k as keyof Capture] && v === prefilled[k as keyof Capture]))) as Partial<Capture>;
  const c: Capture | null = parsed ? { ...parsed, ...clicked, ...(clicked.by && !clicked.date && !parsed.date && { date: today }) } : null;
  const parent = c ? findParent(inputs.work, c.parentRef) : undefined;
  // the project's next exam, offered as the deadline in one press
  const examProject = place?.parent ?? parent?.id;
  const examDue = examProject && c && !c.reminder && !c.repeat && !c.time && !c.later ? dueBeforeExam(inputs, examProject, today) : null;
  const open = focused || text.trim().length > 0;
  const reset = () => {
    setText("");
    setExtra({});
    setPicker(null);
    setClosed([]);
    setPlace(null);
  };
  // "work during Lunch at 50%": not a task, a change to today's event
  const during = text.trim() ? parseWorkDuring(text, inputs, today) : null;
  const submit = () => {
    if (during) {
      if (!during.ok) return;
      update((d) => {
        for (const e of during.edits) applyEdit(d, e, uid);
        if (during.edits.some((e) => "date" in e && e.date === today)) d.replanFrom = today;
      });
      onAdded?.(describeEdit(inputs, during.edits[0]), true);
      reset();
      return;
    }
    if (!c) return;
    update((d) => {
      const made = applyCapture(d, place ? { ...c, parentRef: undefined, projects: undefined } : c, uid, PALETTE[d.work.filter((w) => !w.parent).length % PALETTE.length], PALETTE, { today, nowMinute });
      if (place) {
        d.work = placeWork(d.work, made.id, place.parent, place.before);
        // it takes its new parent's color, as a task added there does
        const p = place.parent ? d.work.find((w) => w.id === place.parent) : undefined;
        const m = d.work.find((w) => w.id === made.id);
        if (p && m) m.color = p.color;
      }
    });
    onAdded?.(c.name);
    reset();
  };
  const set = (patch: Partial<Capture>) => setExtra((e) => ({ ...e, ...patch }));

  // autocomplete (like @ mentions): after "before" / "after" the rest is a task to find; after "#" a project
  const all = taskRows(inputs, sched, log, today, { minute: nowMinute }).filter((r) => !r.done && r.status === "next");
  const relM = text.match(/(?:^|\s)(before|after|antes de|despu[eé]s de)\s+([^#!]*)$/i);
  // the space after "before" / "after" is enough to open the list (an empty query lists everything)
  const relKey = relM ? `${relM.index}:${relM[1].toLowerCase()}` : null;
  const relQ = relM && !closed.includes(relKey!) ? relM[2] : null;
  const resolved = relQ !== null && relQ.trim() !== "" && parsed && (parsed.before ?? parsed.after) && all.some((r) => r.w.name.toLowerCase() === relQ.trim().toLowerCase());
  const tagM = text.match(/(?:^|\s)#(\S*)$/);
  const taskSug = relQ !== null && !resolved && !parsed?.due ? all.filter((r) => matches(r, relQ, mode, today, inputs)).slice(0, 8) : [];
  const projSug = tagM && !closed.includes(`#${tagM.index}`) ? projectRows(inputs, all).filter((x) => x.p.name.toLowerCase().startsWith(tagM[1].toLowerCase())).slice(0, 6) : [];
  const suggestions: { key: string; label: string; detail: string; pick: () => void }[] = [
    ...taskSug.map((r) => ({
      key: r.w.id,
      label: r.w.name,
      detail: [r.project?.name, r.deadline && `due ${withTime(formatShort(r.deadline), r.deadlineTime)}`].filter(Boolean).join(" · "),
      pick: () => {
        const kind = /^(before|antes de)$/i.test(relM![1]) ? "before" : "after";
        set(kind === "before" ? { before: { id: r.w.id, name: r.w.name }, after: undefined } : { after: { id: r.w.id, name: r.w.name }, before: undefined });
        setText(text.slice(0, relM!.index).trimEnd() + " ");
        setSug(0);
      },
    })),
    ...projSug.map(({ p, open }) => ({
      key: p.id,
      label: `#${p.name}`,
      detail: `${open} open`,
      pick: () => {
        set({ parentRef: p.name, projects: undefined });
        setText(text.slice(0, tagM!.index).trimEnd() + " ");
        setSug(0);
      },
    })),
  ];
  const sugList = suggestions.length > 0 && (
    <ul className="flex flex-col gap-0.5 rounded-md border border-border bg-popover p-1 text-sm shadow-lg" role="listbox" aria-label="Suggestions">
      {suggestions.map((x, i) => (
        <li key={x.key}>
          <button
            type="button"
            role="option"
            aria-selected={i === sug}
            onMouseDown={(e) => e.preventDefault()}
            onClick={x.pick}
            className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left ${i === sug ? "bg-muted" : "hover:bg-muted/60"}`}
          >
            <span className="flex-1 break-words">{x.label}</span>
            <span className="text-[11px] text-muted-foreground">{x.detail}</span>
          </button>
        </li>
      ))}
      <li className="px-2 pt-0.5 text-[10px] text-muted-foreground">↑↓ choose · Enter or Tab to pick · Esc to close</li>
    </ul>
  );
  /** keyboard for the suggestion list; true when the key was used */
  const suggestKey = (e: React.KeyboardEvent): boolean => {
    if (suggestions.length === 0) return false;
    // the list keys, as in every list (lister.ts)
    const to = listStep(listAction(e), Math.min(sug, suggestions.length - 1), suggestions.length);
    if (to !== null) setSug(to);
    else if (e.key === "Enter" || e.key === "Tab") suggestions[Math.min(sug, suggestions.length - 1)].pick();
    else if (e.key === "Escape") {
      if (relKey) setClosed((c) => [...c, relKey]);
      if (tagM) setClosed((c) => [...c, `#${tagM.index}`]);
    }
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  useImperativeHandle(ref, () => ({ submit, key: (e: React.KeyboardEvent) => suggestKey(e) }));
  const rows = taskRows(inputs, sched, log, today, { minute: nowMinute }).filter((r) => !r.done && r.status === "next" && matches(r, q, mode, today, inputs));
  const projectName = parent?.name ?? (c?.projects?.length === 1 ? c.projects[0] : null);
  const chip = (label: string, value: string, clear?: () => void) => (
    <span className="flex items-center gap-1 rounded-sm border border-border bg-muted/40 px-2 py-0.5 text-xs">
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
      {!bare && (
      <div className="flex gap-2">
        <Input
          autoFocus={autoFocus}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (suggestKey(e)) return;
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
        <Button size="sm" className="h-9" disabled={during ? !during.ok : !c} onClick={submit}>
          <Plus /> Add
        </Button>
      </div>
      )}
      {!bare && sugList}
      {(open || bare) && (
        <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-muted/10 p-2" aria-label="Task options">
          {bare && sugList}
          {during ? (
            <p className={during.ok ? "text-xs" : "text-xs text-amber-300"} role="status" aria-label="Understood">
              {during.ok ? `${describeEdit(inputs, during.edits[0])}. Enter to apply.` : during.error}
            </p>
          ) : c ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Understood">
              {chip("task", c.name)}
              {c.hours !== undefined && chip("takes", fmtH(c.hours), clicked.hours !== undefined ? () => set({ hours: undefined }) : undefined)}
              {c.date && chip(c.time || c.by ? "on" : "due", formatShort(c.date), clicked.date ? () => set({ date: undefined }) : undefined)}
              {!c.date && c.due && chip("due", `${withTime(formatShort(c.due.date), c.due.time)} · ${c.due.ref.days ? `the day before ${c.due.name}` : c.due.time ? `at ${c.due.name}'s start` : `the day of ${c.due.name}`}${c.due.alsoTask ? " (the exam, not the task)" : ""}`, clicked.due ? () => set({ due: undefined }) : undefined)}
              {c.time && chip("at", c.time, clicked.time ? () => set({ time: undefined }) : undefined)}
              {c.by && chip("by", c.by, clicked.by ? () => set({ by: undefined }) : undefined)}
              {c.before && chip("before", c.before.name, clicked.before ? () => set({ before: undefined }) : undefined)}
              {c.after && chip("after", c.after.name, clicked.after ? () => set({ after: undefined }) : undefined)}
              {placeText ? (
                chip("in", placeText, () => setPlace(null))
              ) : c.projects && c.projects.length > 1
                ? chip("in", c.projects.join(", "))
                : projectName && chip("in", projectName, clicked.parentRef || clicked.projects ? () => set({ parentRef: undefined, projects: undefined }) : undefined)}
              {!place && projectName && !findProject(inputs.work, projectName) && !parent && (
                <span className="text-xs text-amber-600 dark:text-amber-400" role="status">
                  No project “{projectName}” yet: adding this creates it
                </span>
              )}
              {c.essential && chip("", "essential", clicked.essential ? () => set({ essential: false }) : undefined)}
              {c.repeat && chip("repeats", repeatText(c.reminder ? c.repeat : onItsDates(c.repeat)))}
              {c.reminder && chip("", "reminder · never planned", clicked.reminder ? () => set({ reminder: false }) : undefined)}
              {c.meeting && chip("", "done once it's over", () => set({ meeting: false }))}
              {isInbox(c) && <span className="text-xs text-amber-200/80">→ inbox (no length, due date or link yet)</span>}
              {c.by && c.date === today && <span className="text-xs text-muted-foreground">· re-plans the rest of today</span>}
              <span className="ml-auto text-[11px] text-muted-foreground">Enter to add · Esc to clear</span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Type a name, then details in words (<code>45m</code>, <code>due Fri</code>, <code>by 19:00</code>, <code>before Essay</code>, <code>#SO</code>, <code>!</code>, <code>every 10 days</code>, <code>reminder</code>) or with the buttons.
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
            {examDue && (
              <Button size="xs" variant={!c?.date && c?.due?.ref.id === examDue.exam.id ? "secondary" : "outline"} title="Due the day before it, and moving with it" onClick={() => set({ due: { ref: examDue.ref, date: examDue.date, name: examDue.exam.title }, date: undefined, time: undefined, later: undefined })}>
                Before {examDue.exam.title} · {formatShort(examDue.exam.date)}
              </Button>
            )}
            <DateField due aria-label="Due date" title="Due date" className={opt} value={extra.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <label className="flex items-center gap-1 text-muted-foreground">
              Done by
              <TimeField step={900} aria-label="Done by" className={opt} value={extra.by ?? ""} onChange={(e) => set({ by: e.target.value || undefined, time: undefined })} />
            </label>
            <label className="flex items-center gap-1 text-muted-foreground" title="A set time: it happens then (today unless a day is given), and the rest is planned around it">
              Set time
              <TimeField step={300} aria-label="Set time" className={opt} value={extra.time ?? ""} onChange={(e) => set({ time: e.target.value || undefined, by: undefined, later: undefined })} />
            </label>
            <Button size="xs" variant={extra.later || c?.later ? "secondary" : "outline"} title="It happens at a time you'll pick later: you're asked in Today" onClick={() => set({ later: !(extra.later ?? c?.later), time: undefined })}>
              Time later
            </Button>
            {(inputs.places ?? []).length > 0 && (
              <select
                aria-label="Place"
                className={opt}
                value={(extra.places ?? c?.places)?.[0] ?? ""}
                onChange={(e) => set({ places: e.target.value ? [e.target.value] : undefined })}
                title="Where it happens (you can also type “at office”)"
              >
                <option value="">at… (place)</option>
                {(inputs.places ?? []).map((pl) => (
                  <option key={pl.name} value={pl.name}>
                    at {pl.name}
                  </option>
                ))}
              </select>
            )}
            <Button size="xs" variant={picker === "link" ? "secondary" : "outline"} onClick={() => setPicker((p) => (p === "link" ? null : "link"))}>
              Before / after a task <ChevronDown />
            </Button>
            <Button size="xs" variant={picker === "project" ? "secondary" : "outline"} onClick={() => setPicker((p) => (p === "project" ? null : "project"))}>
              {projectName ? `Project: ${projectName}` : "Project"} <ChevronDown />
            </Button>
            <Button size="xs" variant={place ? "secondary" : "outline"} onClick={() => setPlacing(true)} title="Choose exactly where it goes in the tree: under which task, and before which part">
              Place…
            </Button>
            <Button size="xs" variant={c?.essential ? "secondary" : "outline"} onClick={() => set({ essential: !c?.essential })}>
              ! Essential
            </Button>
            <Button size="xs" variant={c?.reminder ? "secondary" : "outline"} onClick={() => set({ reminder: !c?.reminder })} title="Seen and ticked off in Today, never planned (type “reminder” or “remind me to …”)">
              <Bell /> Reminder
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
      {placing && <PlaceDialog open={placing} onOpenChange={setPlacing} work={inputs.work} id="(new)" name={c?.name ?? ""} onPlace={(parent, before) => setPlace({ parent, before })} />}
    </div>
  );
}

/** what a caller holding the input can do: add the task, and pass keys to the suggestion list */
export type QuickCaptureHandle = { submit: () => void; key: (e: React.KeyboardEvent) => boolean };
