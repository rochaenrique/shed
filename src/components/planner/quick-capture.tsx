"use client";

import { DateField, TimeField } from "./pickers";
import { listAction, listStep } from "@/logic/lister";
import { Bell, ChevronDown, Plus, X } from "lucide-react";
import { useImperativeHandle, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Capture } from "@/core/capture";
import { addDays, formatShort } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { addCapture, applyDuring, captureParent, capturePlaceText, captureRepeat, clearSaid, completions, dueText, examToMeet, goesToInbox, isNewProject, linkable, linkableFound, projectChoices, readDuring, readTaskLine, recentHours, recentTasks, whenWords, withClicked, type CapturePlace, type Completion, type Said } from "@/logic/quick-capture";
import { useSearchMode } from "./use-stores";
import { ProjectList, TaskList } from "./task-list";
import type { Mutator } from "@/logic/session";
import { PlaceDialog } from "./place-dialog";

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
  filledFrom,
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
  /** the task `initialExtra` came from, said under the options */
  filledFrom?: string;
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
  const [place, setPlace] = useState<CapturePlace | null>(null);
  const [placing, setPlacing] = useState(false);
  const placeText = place ? capturePlaceText(inputs.work, place) : null;
  const [linkKind, setLinkKind] = useState<"before" | "after">("before");
  const [q, setQ] = useState("");
  const [mode] = useSearchMode();
  const parsed = text.trim() ? readTaskLine(text, inputs, today, nowMinute) : null;
  // what was pre-filled (from a similar task) only fills what the line doesn't say; a click still wins over the line
  const [prefilled] = useState(initialExtra);
  const [like] = useState(filledFrom);
  const { c } = withClicked(parsed, extra, prefilled, today);
  const parent = captureParent(inputs.work, c);
  // the project's next exam, offered as the deadline in one press
  const examDue = examToMeet(inputs, place?.parent ?? parent?.id, c, today);
  const open = focused || text.trim().length > 0;
  const reset = () => {
    setText("");
    setExtra({});
    setPicker(null);
    setClosed([]);
    setPlace(null);
  };
  // "work during Lunch at 50%": not a task, a change to today's event
  const during = text.trim() ? readDuring(text, inputs, today) : null;
  const submit = () => {
    if (during) {
      if (!during.ok) return;
      update((d) => applyDuring(d, during.edits, today));
      onAdded?.(during.says, true);
      reset();
      return;
    }
    if (!c) return;
    update((d) => void addCapture(d, c, today, nowMinute, place));
    onAdded?.(c.name);
    reset();
  };
  const set = (patch: Partial<Capture>) => setExtra((e) => ({ ...e, ...patch }));

  // the × on a value: its words leave the line too
  const drop = (key: Said) => () => {
    const to = clearSaid(text, extra, key, (t) => readTaskLine(t, inputs, today, nowMinute));
    setText(to.text);
    setExtra(to.extra);
  };
  // with nothing typed: what was done lately, to add one like it
  const recent = text.trim() ? [] : recentTasks(inputs, log);
  const again = (w: Work) => {
    setText(`${w.name} `);
    set({ hours: recentHours(w) });
    setPlace(w.parent ? { parent: w.parent, before: undefined } : null);
  };

  // autocomplete (like @ mentions): after "before" / "after" the rest is a task to find; after "#" a project
  const all = linkable(inputs, sched, log, today, nowMinute);
  const { keys: sugKeys, list: suggestions } = completions(text, parsed, all, closed, inputs, mode, today);
  const pick = (x: Completion) => {
    set(x.set);
    setText(x.text);
    setSug(0);
  };
  const sugList = suggestions.length > 0 && (
    <ul className="flex flex-col gap-0.5 rounded-md border border-border bg-popover p-1 text-sm shadow-lg" role="listbox" aria-label="Suggestions">
      {suggestions.map((x, i) => (
        <li key={x.key}>
          <button
            type="button"
            role="option"
            aria-selected={i === sug}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(x)}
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
    else if (e.key === "Enter" || e.key === "Tab") pick(suggestions[Math.min(sug, suggestions.length - 1)]);
    else if (e.key === "Escape") setClosed((c) => [...c, ...sugKeys]);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  useImperativeHandle(ref, () => ({ submit, key: (e: React.KeyboardEvent) => suggestKey(e) }));
  const rows = linkableFound(inputs, sched, log, today, nowMinute, q, mode);
  const projectName = parent?.name ?? (c?.projects?.length === 1 ? c.projects[0] : null);
  const chip = (label: string, value: string, clear?: () => void) => (
    <span className="flex items-center gap-1 rounded-sm border border-border bg-muted/40 px-2 py-0.5 text-xs">
      {label && <span className="text-muted-foreground">{label}</span>} {value}
      {clear && (
        <button type="button" aria-label={`Clear ${label || value}`} onClick={clear} className="flex items-center justify-center text-muted-foreground hover:text-foreground">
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
        <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-muted/10 p-2 pointer-coarse:[&_button]:min-h-9 pointer-coarse:[&_button]:min-w-9 pointer-coarse:[&_input]:min-h-9 pointer-coarse:[&_select]:h-9" aria-label="Task options">
          {bare && sugList}
          {during ? (
            <p className={during.ok ? "text-xs" : "text-xs text-amber-300"} role="status" aria-label="Understood">
              {during.ok ? `${during.says}. Enter to apply.` : during.error}
            </p>
          ) : c ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Understood">
              {chip("task", c.name)}
              {c.hours !== undefined && chip("takes", c.range && c.range.min <= c.hours && c.hours <= c.range.max ? `${fmtH(c.range.min)} to ${fmtH(c.range.max)}` : fmtH(c.hours), drop("hours"))}
              {c.date && chip(c.repeat || c.reminder ? "from" : c.time || c.by ? "on" : "due", formatShort(c.date), extra.date || !(c.time || c.by || c.until || c.whenAfter) ? drop("date") : undefined)}
              {!c.date && c.due && chip("due", dueText(c.due), drop("due"))}
              {c.from && chip("from", `${formatShort(c.from.date)} · after ${c.from.name}`, drop("from"))}
              {c.time && chip("at", c.time, drop("time"))}
              {c.by && chip("by", c.by, drop("by"))}
              {c.when && chip("", whenWords(c), drop("when"))}
              {c.before && chip("before", c.before.name, drop("before"))}
              {c.after && chip("after", c.after.name, drop("after"))}
              {placeText ? (
                chip("in", placeText, () => setPlace(null))
              ) : c.projects && c.projects.length > 1
                ? chip("in", c.projects.join(", "), drop("project"))
                : projectName && chip("in", projectName, drop("project"))}
              {!place && projectName && isNewProject(inputs.work, projectName) && !parent && (
                <span className="text-xs text-amber-600 dark:text-amber-400" role="status">
                  No project “{projectName}” yet: adding this creates it
                </span>
              )}
              {c.essential && chip("", "essential", drop("essential"))}
              {c.repeat && chip("repeats", captureRepeat(c, c.repeat), c.until ? undefined : drop("repeat"))}
              {c.until && chip("until", formatShort(c.until), drop("until"))}
              {c.reminder && chip("", "reminder · never planned", c.rough?.keep ? undefined : drop("reminder"))}
              {c.meeting && chip("", "done once it's over", () => set({ meeting: false }))}
              {goesToInbox(c) && <span className="text-xs text-amber-200/80">→ inbox (no length, due date or link yet)</span>}
              {c.by && c.date === today && <span className="text-xs text-muted-foreground">· re-plans the rest of today</span>}
              <span className="ml-auto text-[11px] text-muted-foreground">Enter to add · Esc to clear</span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Type a name, then details in words (<code>45m</code>, <code>due Fri</code>, <code>by 19:00</code>, <code>before Essay</code>, <code>#SO</code>, <code>!</code>, <code>every 10 days</code>, <code>reminder</code>) or with the buttons.
            </p>
          )}
          {recent.length > 0 && !during && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Recent">
              <span className="text-muted-foreground">Like</span>
              {recent.map((w) => (
                <Button key={w.id} size="xs" variant="outline" className="max-w-48" title={`Another “${w.name}”: its name, length and project`} onClick={() => again(w)}>
                  <span className="truncate">{w.name}</span>
                </Button>
              ))}
            </div>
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
              projects={projectChoices(inputs, sched, log, today)}
              value={parent && !parent.parent ? parent.id : null}
              allowNone
              onPick={(id) => {
                const p = id ? inputs.work.find((w) => w.id === id) : undefined;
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
      {like && <p className="text-[11px] text-muted-foreground">Pre-filled from “{like}”.</p>}
      {placing && <PlaceDialog open={placing} onOpenChange={setPlacing} work={inputs.work} id="(new)" name={c?.name ?? ""} onPlace={(parent, before) => setPlace({ parent, before })} />}
    </div>
  );
}

/** what a caller holding the input can do: add the task, and pass keys to the suggestion list */
export type QuickCaptureHandle = { submit: () => void; key: (e: React.KeyboardEvent) => boolean };
