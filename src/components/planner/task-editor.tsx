"use client";

import { CalendarDays, Flag, MapPin, Trash2, X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { addDays, formatShort, todayISO, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { projectOf } from "@/core/projects";
import { fixBlock, fixedBlocksOf, unfixBlock } from "@/core/fixed";
import { removeSlot } from "@/core/slots";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { DEFAULT_REMIND, isTimed, roundTrip, taskPlaces, travelReserve } from "@/core/set-time";
import { plannedBlocks, type PlannedBlock } from "@/core/task-rows";
import { ancestors, hasChildren, removeWork } from "@/core/work";
import { cn } from "@/lib/utils";
import { DateField, DurationField } from "./fields";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import type { Mutator, RecordLog } from "./use-planner";

type SetWork = (fn: (b: Work) => void, key?: string) => void;

const dayLabel = (d: ISODate, today: ISODate) => (d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);
const small = "h-7 rounded-md border border-border bg-transparent px-1 text-xs";

/**
 * When a task happens. Planned by shed (the usual case: it fits the task
 * around your day), at a time you set (a meeting that is work), or at a time
 * you'll pick later (and maybe a day you already know). See core/set-time.ts.
 */
export function WhenField({ w, set, today, replanToday, repeats }: { w: Work; set: SetWork; today: ISODate; replanToday?: () => void; repeats?: boolean }) {
  const [expand, setExpand] = useState(false);
  // a repeating task: each occurrence is planned, or picked each time (pickDay, asked ahead like a set time's reminder)
  if (repeats) return <RepeatWhen w={w} set={set} />;
  const mode = !w.setTime ? "plan" : isTimed(w) ? "set" : "later";
  const fixedLength = w.demand.kind === "fixed";
  const st = w.setTime ?? {};
  // a change to today's times re-plans the rest of today around it
  const touch = (date: ISODate | undefined) => date === today && replanToday?.();
  const choose = (m: "plan" | "set" | "later") =>
    set((b) => {
      if (m === "plan") delete b.setTime;
      else if (m === "set") b.setTime = { date: b.setTime?.date ?? b.deadline ?? today, start: b.setTime?.start ?? "17:00" };
      else b.setTime = { ...(b.setTime?.date && { date: b.setTime.date }), ...(b.setTime?.remind !== undefined && { remind: b.setTime.remind }) };
    });
  return (
    <div className="flex flex-col gap-1.5 text-xs" aria-label="When">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="When it happens">
        {(
          [
            ["plan", "Plan it for me", "shed fits it around your day, before its deadline"],
            ["set", "At a set time", "A day and time agreed with someone: a meeting, an appointment, picking something up"],
            ["later", "I'll pick the time later", "Happens at a time you don't know yet: you're asked to pick it, and the time is kept free meanwhile"],
          ] as const
        ).map(([k, label, tip]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={mode === k}
            title={tip}
            disabled={k !== "plan" && !fixedLength}
            onClick={() => {
              choose(k);
              touch(st.date);
            }}
            className={cn("rounded-md border px-2 py-1 disabled:opacity-40", mode === k ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      {!fixedLength && <span className="text-muted-foreground">A set time needs a length: give it fixed hours first.</span>}
      {mode === "set" && (
        <div className="flex flex-wrap items-center gap-1">
          <DateField className="w-36" value={st.date ?? today} onChange={(v) => (set((b) => void (b.setTime = { ...b.setTime, date: v })), touch(v))} aria-label="Day" />
          <Button size="xs" variant={st.date === today ? "secondary" : "ghost"} onClick={() => (set((b) => void (b.setTime = { ...b.setTime, date: today })), touch(today))}>
            Today
          </Button>
          <Button size="xs" variant={st.date === addDays(today, 1) ? "secondary" : "ghost"} onClick={() => set((b) => void (b.setTime = { ...b.setTime, date: addDays(today, 1) }))}>
            Tomorrow
          </Button>
          <span className="text-muted-foreground">at</span>
          <input
            type="time"
            step={300}
            value={st.start ?? ""}
            onChange={(e) => e.target.value && (set((b) => void (b.setTime = { ...b.setTime, start: e.target.value }), `time-${w.id}`), touch(st.date))}
            className={small}
            aria-label="Time"
          />
          {fixedLength && st.start && <ExpandButton open={expand} onToggle={() => setExpand((x) => !x)} />}
        </div>
      )}
      {mode === "set" && expand && fixedLength && st.start && (
        // the whole task at a set time: its length is the task's length
        <TimeRangeField
          value={{ start: toMinutes(st.start), end: toMinutes(st.start) + Math.round((w.demand.kind === "fixed" ? w.demand.hours : 1) * 60) }}
          onChange={(r) => {
            set((b) => {
              b.setTime = { ...b.setTime, start: toClock(r.start) };
              if (b.demand.kind === "fixed") b.demand = { ...b.demand, hours: Math.round(((r.end - r.start) / 60) * 100) / 100 };
            }, `time-${w.id}`);
            touch(st.date);
          }}
        />
      )}
      {mode === "later" && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={!!st.date} onChange={(e) => set((b) => void (b.setTime = e.target.checked ? { ...b.setTime, date: b.deadline ?? today } : (({ date: _d, ...rest }) => (void _d, rest))(b.setTime ?? {})))} />I know the day
            </label>
            {st.date && <DateField className="w-36" value={st.date} onChange={(v) => set((b) => void (b.setTime = { ...b.setTime, date: v }))} aria-label="Day" />}
            {!st.date && <span className="text-muted-foreground">any day before its deadline</span>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">Remind me</span>
            <DurationField
              unit="d"
              allow={["d", "w"]}
              value={st.remind ?? DEFAULT_REMIND}
              min={0}
              max={60}
              step={1}
              presets={[0, 1, 2, 3, 7]}
              onChange={(v) => set((b) => void (b.setTime = { ...b.setTime, remind: Math.round(v) }), `remind-${w.id}`)}
              className="w-20"
              aria-label="Days before to remind"
            />
            <span className="text-muted-foreground">before (in Today: Pick a time)</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** When for a repeating task: plan each one, or pick each one's day and time (asked N days ahead). */
function RepeatWhen({ w, set }: { w: Work; set: SetWork }) {
  const later = !!w.pickDay;
  return (
    <div className="flex flex-col gap-1.5 text-xs" aria-label="When">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="When each one happens">
        {(
          [
            [false, "Plan each one for me", "shed fits each one around that day or week"],
            [true, "I'll pick each one's time", "A session whose day and time are decided each time: you're asked ahead to pick it"],
          ] as const
        ).map(([k, label, tip]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={later === k}
            title={tip}
            onClick={() => set((b) => (k ? (b.pickDay = b.pickDay ?? { ahead: DEFAULT_REMIND }) : delete b.pickDay))}
            className={cn("rounded-md border px-2 py-1", later === k ? "border-sky-400 bg-sky-500/15 text-sky-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      {w.pickDay && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Remind me</span>
          <DurationField
            unit="d"
            allow={["d", "w"]}
            value={w.pickDay.ahead}
            min={0}
            max={60}
            step={1}
            presets={[0, 1, 2, 3, 7]}
            onChange={(v) => set((b) => void (b.pickDay = { ahead: Math.round(v) }), `remind-${w.id}`)}
            className="w-20"
            aria-label="Days before to remind"
          />
          <span className="text-muted-foreground">before each one (in Today: Pick a time)</span>
        </div>
      )}
    </div>
  );
}

/** Where it happens: places the plan knows; several = not decided yet. */
export function PlacesField({ w, inputs, set }: { w: Work; inputs: PlanInput; set: SetWork }) {
  const all = (inputs.places ?? []).map((p) => p.name);
  if (!all.length) return <span className="text-xs text-muted-foreground">Add places (Schedule → Places) to plan commutes around it.</span>;
  const mine = taskPlaces(inputs, w);
  const reserve = travelReserve(inputs, w);
  const toggle = (p: string) =>
    set((b) => {
      const cur = taskPlaces(inputs, b);
      const next = cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p];
      if (next.length) b.places = next;
      else delete b.places;
    });
  return (
    <div className="flex flex-col gap-1 text-xs" aria-label="Where">
      <div className="flex flex-wrap items-center gap-1">
        {all.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={mine.includes(p)}
            onClick={() => toggle(p)}
            className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", mine.includes(p) ? "border-emerald-400 bg-emerald-500/15 text-emerald-100" : "border-border text-muted-foreground hover:text-foreground")}
          >
            <MapPin className="size-3" />
            {p}
            {roundTrip(inputs, p) > 0 && <span className="text-[10px] text-muted-foreground">{fmtH(roundTrip(inputs, p) / 60)} there and back</span>}
          </button>
        ))}
      </div>
      {mine.length > 1 && w.setTime && <span className="text-muted-foreground">Not decided yet: you pick the place with the time.{reserve > 0 && ` Until then ${fmtH(reserve)} of travel is kept free for it.`}</span>}
      {mine.length > 1 && !w.setTime && <span className="text-muted-foreground">Any of these. Its fixed blocks get commutes to the farthest one.</span>}
      {mine.length === 1 && !w.places?.length && <span className="text-muted-foreground">Its project&apos;s usual place (where its events are).</span>}
      {mine.length === 1 && !w.setTime && <span className="text-muted-foreground">Commutes are added for its set time or fixed blocks.</span>}
    </div>
  );
}

/** Where a task ended up: its next blocks, each a way to that day. */
export function WhereItEndedUp({ blocks, today, onShowDay, max = 4 }: { blocks: PlannedBlock[]; today: ISODate; onShowDay?: (date: ISODate) => void; max?: number }) {
  const [all, setAll] = useState(false);
  if (!blocks.length) return <span className="text-xs text-muted-foreground">Not planned anywhere ahead.</span>;
  const shown = all ? blocks : blocks.slice(0, max);
  return (
    <ul className="flex flex-wrap gap-1 text-xs" aria-label="Where it ended up">
      {shown.map((b, i) => (
        <li key={i}>
          <button
            type="button"
            disabled={!onShowDay}
            onClick={() => onShowDay?.(b.date)}
            title={onShowDay ? "Show this day" : undefined}
            className={cn("flex items-center gap-1 rounded border border-border px-1.5 py-0.5 tabular-nums hover:bg-muted disabled:hover:bg-transparent", b.outside && "border-red-400/60")}
          >
            <CalendarDays className="size-3 text-muted-foreground" />
            {dayLabel(b.date, today)} {toClock(b.start)}–{toClock(b.end)}
            {b.pinned && <span className="text-[10px] text-muted-foreground">set</span>}
          </button>
        </li>
      ))}
      {blocks.length > max && (
        <li>
          <button type="button" className="px-1 text-muted-foreground underline-offset-2 hover:underline" onClick={() => setAll((v) => !v)}>
            {all ? "fewer" : `+${blocks.length - max} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

/**
 * Edit a task, from anywhere (Today, the task browser, Projects, the
 * calendar): a panel to the side (a sheet at the bottom on a phone) with
 * everything you usually change, where it ended up, and the rest folded away.
 */
export function TaskEditor(p: {
  workId: string;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  onClose: () => void;
  /** the block it was opened from (Today), shown at the top */
  block?: { date: ISODate; start: number; end: number; status?: string };
  /** open a day in the calendar */
  onShowDay?: (date: ISODate) => void;
  /** show it in Projects */
  onJump?: (id: string) => void;
  /** the name with a ↻ chip, for generated tasks */
  title?: React.ReactNode;
  /** more settings (Projects' details), folded */
  more?: React.ReactNode;
}) {
  const today = todayISO();
  const { inputs, sched, workId } = p;
  const w = inputs.work.find((x) => x.id === workId);
  const b = sched?.buckets.find((x) => x.id === workId);
  const generated = !w;
  const v = viewLog(p.log);
  const done = v.done.has(workId);
  const name = w?.name ?? b?.name ?? workId;
  const color = w?.color ?? b?.color ?? "#888888";
  const project = projectOf(inputs.work, workId.split("@")[0]);
  const isParent = !!w && hasChildren(inputs.work, w.id);
  const repeating = !!w && (!!w.repeat || ancestors(inputs.work, w.id).some((a) => a.repeat));
  const logged = v.actuals.filter((a) => a.workId === workId).reduce((s, a) => s + a.hours, 0);
  const blocks = plannedBlocks(sched, inputs.work, workId, today);
  const [nameText, setNameText] = useState(name);
  const [wasName, setWasName] = useState(name);
  if (name !== wasName) {
    setWasName(name);
    setNameText(name);
  }
  // fixing one block of it at a day and time (fixed.ts)
  const fixedBlocks = fixedBlocksOf(p.inputs.locks, workId);
  const [pinDate, setPinDate] = useState(p.block?.date ?? blocks[0]?.date ?? today);
  const [pinStart, setPinStart] = useState(p.block ? toClock(p.block.start) : blocks[0] ? toClock(blocks[0].start) : "17:00");
  const [pinExpand, setPinExpand] = useState(false);
  const [pinHours, setPinHours] = useState(p.block ? (p.block.end - p.block.start) / 60 : b && b.mode === "fixed" && b.demand - logged > 0 ? Math.min(1, Math.max(0.25, Math.ceil((b.demand - logged) * 4) / 4)) : 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  const set: SetWork = (fn, key) =>
    p.update((d) => {
      const x = d.work.find((y) => y.id === workId);
      if (x) fn(x);
    }, key);
  const replanToday = () => p.update((d) => void (d.replanFrom = today));
  const finish = () => p.record(done ? removeEntries(p.log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date: today })]);
  const remove = () => {
    if (generated || workId.includes("@")) {
      p.update((d) => {
        d.dismissed = [...new Set([...(d.dismissed ?? []), workId])];
        d.locks = d.locks.filter((l) => l.workId !== workId);
      });
      p.onClose();
      return;
    }
    if (!window.confirm(`Delete "${name}"${isParent ? " and everything inside it" : ""}? Undo brings it back.`)) return;
    p.update((d) => {
      const { work, removed } = removeWork(d.work, workId);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId));
    });
    p.onClose();
  };

  const rows: [string, React.ReactNode][] = [];
  if (p.block) rows.push(["This block", `${toClock(p.block.start)}–${toClock(p.block.end)}${p.block.status ? ` (${p.block.status})` : ""}`]);
  if (b && b.mode === "fixed") rows.push(["Progress", `${fmtH(logged)} of ${fmtH(b.demand)}${b.shortfall >= 0.25 ? ` · ${fmtH(b.shortfall)} short` : ""}`]);
  if (b?.deadline && !w?.setTime) rows.push(["Window", `${formatShort(b.from)} – ${formatShort(b.deadline)}${b.to < b.deadline ? ` (planned to finish ${formatShort(b.to)})` : ""}`]);
  // past its deadline it gets no more time: say so, and what still works
  if (!done && b?.deadline && b.deadline < today && b.mode === "fixed" && logged < b.demand - 1e-9)
    rows.push([
      "Overdue",
      <span key="o" className="text-amber-300">
        its time ended {formatShort(b.deadline)}. Fix a block below to still do it{generated ? ", or remove this one" : ", or give it a new deadline"}.
      </span>,
    ]);
  if (done) rows.push(["Status", "done"]);
  else if (w?.status && w.status !== "next") rows.push(["Status", w.status]);
  const fixedHours = w && w.demand.kind === "fixed" && !isParent ? w.demand.hours : null;

  return (
    <>
      <button type="button" aria-label="Close" className="fixed inset-0 z-30 cursor-default bg-black/20 sm:bg-transparent" onClick={p.onClose} />
      <aside
        role="dialog"
        aria-label={`Edit ${name}`}
        className="fixed inset-x-2 bottom-2 z-40 flex max-h-[80vh] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-4 text-sm shadow-xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-[26rem]"
      >
        <div className="flex items-start gap-2">
          <span className="mt-2 inline-block size-3 shrink-0 rounded-full" style={{ background: color }} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {project && project.id !== workId.split("@")[0] && <span className="text-[11px] text-muted-foreground">{project.name}</span>}
            {w && !generated ? (
              <input
                value={nameText}
                onChange={(e) => {
                  setNameText(e.target.value);
                  if (e.target.value.trim()) set((x) => void (x.name = e.target.value), `name-${workId}`);
                }}
                className="w-full rounded border border-transparent bg-transparent px-1 text-base font-semibold hover:border-border focus:border-border focus:outline-none"
                aria-label="Name"
              />
            ) : (
              <h3 className="text-base leading-snug font-semibold break-words">{p.title ?? name}</h3>
            )}
          </div>
          <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={p.onClose}>
            <X />
          </Button>
        </div>

        {rows.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            {rows.map(([k, val], i) => (
              <Fragment key={i}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular-nums">{val}</dd>
              </Fragment>
            ))}
          </dl>
        )}

        <Section label="Where it ended up">
          <WhereItEndedUp blocks={blocks} today={today} onShowDay={p.onShowDay} />
        </Section>

        {w && !generated && !done && (
          <>
            {fixedHours !== null && (
              <Section label="How long">
                <DurationField value={fixedHours} min={0.25} max={24} onChange={(h) => set((x) => void (x.demand = { ...(x.demand.kind === "fixed" ? x.demand : {}), kind: "fixed", hours: h }), `len-${workId}`)} className="w-24" aria-label="How long" />
              </Section>
            )}
            {!isParent && (
              <Section label="When">
                <WhenField w={w} set={set} today={today} replanToday={replanToday} repeats={repeating} />
              </Section>
            )}
            {!isParent && (
              <Section label="At">
                <PlacesField w={w} inputs={inputs} set={set} />
              </Section>
            )}
            {!isTimed(w) && !w.setTime?.date && (
              <Section label="Deadline">
                <div className="flex items-center gap-1">
                  <DateField className="w-36" value={w.deadline ?? ""} onChange={(v) => set((x) => void (v ? (x.deadline = v) : delete x.deadline))} aria-label="Deadline" />
                  {w.deadline && (
                    <Button size="xs" variant="ghost" onClick={() => set((x) => void delete x.deadline)} title="Remove the deadline">
                      Clear
                    </Button>
                  )}
                </div>
              </Section>
            )}
            <label className="flex items-center gap-2 text-xs">
              <Switch checked={w.essential ?? !!w.setTime} onCheckedChange={(c) => set((x) => void (x.essential = c))} aria-label="Essential" />
              Essential <span className="text-muted-foreground">({w.essential === undefined && w.setTime ? "on because it has a set time" : "never what gets cut first"})</span>
            </label>
            <Section label="Notes">
              <textarea
                defaultValue={w.notes ?? ""}
                onChange={(e) => set((x) => void (e.target.value ? (x.notes = e.target.value) : delete x.notes), `notes-${workId}`)}
                rows={2}
                className="w-full rounded-md border border-border bg-transparent p-1.5 text-xs"
                aria-label="Notes"
              />
              <input
                defaultValue={w.link ?? ""}
                placeholder="Link"
                onChange={(e) => set((x) => void (e.target.value ? (x.link = e.target.value) : delete x.link), `link-${workId}`)}
                className="w-full rounded-md border border-border bg-transparent px-1.5 py-1 text-xs"
                aria-label="Link"
              />
            </Section>
            {p.more && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">More settings (priority, sessions, waits for, repeats…)</summary>
                <div className="mt-2">{p.more}</div>
              </details>
            )}
          </>
        )}

        {!done && !w?.setTime && !(w && hasChildren(inputs.work, workId)) && (
          <Section label="Fixed blocks">
            {fixedBlocks.length > 0 ? (
              <ul className="flex flex-wrap gap-1 text-xs" aria-label="Fixed blocks">
                {fixedBlocks.map((l, i) => (
                  <li key={i} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 tabular-nums">
                    {dayLabel(l.date, today)} {l.start ? `${l.start} · ${fmtH(l.hours)}` : `· ${fmtH(l.hours)} held`}
                    {l.slot && <span className="text-[10px] text-muted-foreground">time range</span>}
                    <button
                      type="button"
                      aria-label={`Unfix ${l.date} ${l.start ?? ""}`}
                      title={l.slot ? "Remove the time range this came from" : "Unfix: shed decides that day again"}
                      className="text-muted-foreground hover:text-red-300"
                      onClick={() => p.update((d) => (l.slot ? removeSlot(d, l.slot) : unfixBlock(d, workId, l.date, l.start, today)))}
                    >
                      <X className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-xs text-muted-foreground">One block of it at a day and time; shed still plans the rest. (For the whole task at a time, use When → At a set time.)</span>
            )}
            <div className="flex flex-wrap items-center gap-1">
              <DateField className="w-36" value={pinDate} onChange={setPinDate} aria-label="Day" />
              <input type="time" step={300} value={pinStart} onChange={(e) => e.target.value && setPinStart(e.target.value)} className={small} aria-label="Time" />
              <DurationField value={pinHours} onChange={setPinHours} min={0.25} max={12} className="w-20" aria-label="How long" />
              <ExpandButton open={pinExpand} onToggle={() => setPinExpand((x) => !x)} />
              <Button size="xs" variant="outline" onClick={() => p.update((d) => fixBlock(d, sched, { workId, date: pinDate, start: pinStart, hours: pinHours }, today))}>
                Fix a block
              </Button>
            </div>
            {pinExpand && (
              <TimeRangeField
                value={{ start: toMinutes(pinStart), end: toMinutes(pinStart) + Math.round(pinHours * 60) }}
                onChange={(r) => {
                  setPinStart(toClock(r.start));
                  setPinHours((r.end - r.start) / 60);
                }}
              />
            )}
          </Section>
        )}

        <div className="mt-auto flex flex-wrap gap-2 border-t border-border/60 pt-3">
          {p.onJump && w && (
            <Button size="sm" variant="outline" onClick={() => p.onJump!(workId)}>
              Show in Projects
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={finish}>
            <Flag /> {done ? "Reopen" : "Finish task"}
          </Button>
          <Button size="sm" variant="ghost" className="hover:text-red-300" onClick={remove} title={workId.includes("@") ? "This date only: it won't happen. Bring it back from its series in the task browser" : "Delete the task (Undo brings it back)"}>
            <Trash2 /> {workId.includes("@") ? "Remove this one" : "Delete"}
          </Button>
        </div>
      </aside>
    </>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      {children}
    </div>
  );
}

/** "Tue 14:00" for the next block, or null. */
export function nextBlockLabel(blocks: PlannedBlock[], today: ISODate): string | null {
  const b = blocks[0];
  return b ? `${dayLabel(b.date, today)} ${toClock(b.start)}` : null;
}



/** Compact, for a row: "today 14:00", "Tue 14:00" within the week, else "Dec 31". */
export function shortBlockLabel(b: Pick<PlannedBlock, "date" | "start">, today: ISODate): string {
  const near = b.date >= today && b.date <= addDays(today, 6);
  return near ? `${shortDay(b.date, today)} ${toClock(b.start)}` : shortDay(b.date, today);
}

/** "today", "Tue" within the week, else "Dec 31". */
export function shortDay(d: ISODate, today: ISODate): string {
  if (d === today) return "today";
  return d > today && d <= addDays(today, 6) ? WEEKDAY_SHORT[weekdayIndex(d)] : formatShort(d);
}
