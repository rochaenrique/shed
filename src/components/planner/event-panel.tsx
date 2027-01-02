"use client";

import { useRef, type ReactNode } from "react";
import { addDays } from "@/core/dates";
import type { CalendarEvent, Marker, PlanInput } from "@/core/schema";
import { toMinutes } from "@/core/events";
import { daysLeft, eventActs, eventFacts, eventState, everyText, markerActs, markerFacts, markerState, type EventDay } from "@/logic/event-view";
import { changeNote, workingLabel } from "@/logic/labels";
import type { EventAction } from "@/logic/event-day";
import { eventLength, eventTakesOf, setEventTakes, takesLabel } from "@/logic/event-takes";
import { examOf, linkedWork } from "@/logic/exam-work";
import { hasListDays } from "@/logic/list-day";
import type { MenuAct } from "@/logic/selected-view";
import type { Mutator } from "@/logic/session";
import { editEvent, linkEvent, projectOfEvent, removeEvent, setEventEndDate, setEventFlag, setEventFlex, setEventFollows, setEventOnce, setEventPlace, setEventTimes, setFollowsOnly, setPrefersAfter } from "@/logic/setup-events";
import { eventDot } from "@/logic/setup-lists";
import { daysBeforeText, editMarker, KINDS_OF_MARKER, linkMarker, projectOfMarker, readDays, remindBefore, removeMarker, setMarkerTime } from "@/logic/setup-markers";
import { fillsDay } from "@/logic/typed-fields";
import { cn } from "@/lib/utils";
import { GeneratesList } from "./event-generates";
import { ExamWork } from "./exam-work";
import { DateField, DurationField, FlexField, NativeSelect } from "./fields";
import { TimeField } from "./pickers";
import { PlaceSelect } from "./places-section";
import { ProjectSelect, ProjectTag } from "./project-select";
import { rovingKey, useRoving } from "./roving";
import { Body, ClockFace, FaceRing, Head, Line, Part, Row } from "./selected-frame";
import { ExpandableRange } from "./time-range-field";
import { useNow, useToday } from "./use-now";
import { DayChips } from "./week-pattern";
import { WorkDuring, type WorkAmount } from "./work-during";

/** An event and a marker in the Selection view's look (selected-frame.tsx): the same panel from Today and from the lists. */

type Update = (m: Mutator, key?: string) => void;
const box = "h-7 rounded-md border border-input bg-input/30 px-1 text-xs";
const nameBox = "-ml-1 block field-sizing-content w-full resize-none rounded border border-transparent bg-transparent px-1 text-base leading-snug font-semibold break-words hover:border-border focus:border-border focus:outline-none";

function Name({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  return <textarea data-first-field rows={1} value={value} aria-label={label} onChange={(e) => onChange(e.target.value.replace(/\s*[\r\n]+\s*/g, " "))} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} className={nameBox} />;
}
function Shell({ label, children }: { label: string; children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  useRoving(root);
  return (
    <section ref={root} data-selected onKeyDown={rovingKey} aria-label={label} className="@container/sel text-sm">
      {children}
    </section>
  );
}
function focusOn(selector: string) {
  const el = (document.activeElement?.closest("[data-selected]") ?? document).querySelector<HTMLElement>(selector);
  el?.scrollIntoView({ block: "nearest" });
  el?.focus();
}

export function EventPanel({ e, inputs, update, day, list = false, takes, between, onEvent, color, title, links = [], onClose, closeLabel, onGone }: {
  /** the event itself; none for a trip, which has only its day */
  e: CalendarEvent | undefined;
  inputs: PlanInput;
  update: Update;
  /** the day of it picked in Today: what the head's buttons are about */
  day?: EventDay;
  /** that day is a List day, and the minutes it takes of it */
  list?: boolean;
  takes?: number;
  between?: { label: string; title: string; onPick: () => void };
  onEvent?: (action: EventAction, amount?: WorkAmount) => void;
  color?: string;
  title?: string;
  /** ways to it elsewhere */
  links?: MenuAct[];
  onClose?: () => void;
  closeLabel?: string;
  /** it was deleted */
  onGone?: () => void;
}) {
  const today = useToday();
  const now = useNow();
  const c = color ?? (e ? eventDot(inputs.colorRules, e) : undefined) ?? "#94a3b8";
  const name = title ?? e?.title ?? "";
  const act = (a: EventAction) => (onEvent && day ? () => onEvent(a) : undefined);
  const none = "no day picked";
  const freed = day?.event.freeFrom !== undefined;
  const project = e && projectOfEvent(inputs, e);
  const canWork = !!day && !!onEvent && !list && !day.past && !day.event.commute;
  const note = day && changeNote(inputs.events, day.event);
  const menu: MenuAct[][] = [
    [
      { label: "Other day", title: "It happens on another day this week instead, at its time (the big ride on Sunday)", ...(act("day") ? { run: act("day") } : { why: none }) },
      { label: "Replaced", title: "Something else in this slot (e.g. an exam)", ...(act("replace") ? { run: act("replace") } : { why: none }) },
      { label: "Busy again", title: "It takes your time again", ...(act("busy") && freed ? { run: act("busy") } : { why: day ? "you aren’t working in it" : none }) },
      { label: "Takes…", title: "How much of this List day's hours it takes: by itself, what of it falls in your work time", ...(act("takes") && list && !day?.event.commute ? { run: act("takes") } : { why: day ? "only on List days" : none }) },
      ...(between ? [{ label: between.label, title: between.title, run: between.onPick }] : []),
    ],
    links,
    e ? [{ label: day && e.date === undefined ? "Delete the event, every time" : "Delete the event", title: "Undo brings it back", danger: true, run: () => (update((d) => removeEvent(d, e.id)), onGone?.()) }] : [],
  ];
  const [from, to] = day ? [day.start, day.end] : e ? [toMinutes(e.start), toMinutes(e.start) + eventLength(e)] : [0, 0];
  const clock = day ? eventState(e, day, today, now) : null;
  return (
    <Shell label={day ? "Event details" : `Edit ${name}`}>
      <Head
        kind="Event"
        color={c}
        place={project?.name ?? e?.project ?? day?.event.category}
        state={eventState(e, day, today, now)}
        facts={eventFacts(e, day, today)}
        onClose={onClose}
        closeLabel={closeLabel ?? "Close the event"}
        actsLabel="Event actions"
        acts={eventActs({ day, list, work: () => focusOn('[data-part="sessions"] button'), cancel: act("cancel"), move: act("move"), usual: e ? () => focusOn('[aria-label="Starts"]') : null })}
        menu={menu}
        ring={
          <ClockFace start={from} end={to} color={c} says={clock ? `${clock.word} ${clock.text}` : `${e?.start}–${e?.end}`}>
            <span className="text-[14px] font-bold tabular-nums">{`${String(Math.floor(from / 60) % 24).padStart(2, "0")}:${String(from % 60).padStart(2, "0")}`}</span>
            <span className="mt-0.5 text-[9.5px] text-muted-foreground">{day ? "this day" : "usually"}</span>
          </ClockFace>
        }
        name={e && !day?.event.commute ? <Name label="Title" value={e.title} onChange={(v) => update((d) => editEvent(d, e.id, (x) => void (x.title = v)), `evr-t-${e.id}`)} /> : <h3 className="text-base leading-snug font-semibold break-words">{name}</h3>}
        notes={
          <>
            {day && name !== (e?.title ?? name) && <p className="text-sky-300">This day: {name}</p>}
            {note && <p className="text-sky-300">{note.detail}</p>}
            {day && freed && <p className="text-emerald-300">{workingLabel(day.event)}</p>}
            {day && list && <p className="text-muted-foreground">{takesLabel(takes) ?? "takes nothing of the day's hours"}</p>}
            {day && e && !day.event.commute && e.date === undefined && <p className="text-muted-foreground">The buttons change this day. What is below changes every time it happens ({everyText(e)}).</p>}
          </>
        }
      />
      {e && !day?.event.commute ? (
        <Settings e={e} inputs={inputs} update={update} work={canWork ? <WorkDuring eventId={e.id} title={name} freed={freed} onPick={(a) => onEvent!("free", a)} /> : null} why={!day ? "Pick one of its days in Today to say how much of it you can work in." : list ? "On a List day it takes some of the hours instead: Takes… under ⋯." : "It's over."} />
      ) : null}
    </Shell>
  );
}

function Settings({ e, inputs, update, work, why }: { e: CalendarEvent; inputs: PlanInput; update: Update; work: ReactNode; why: string }) {
  const set = (fn: (x: CalendarEvent) => void, key?: string) => update((d) => editEvent(d, e.id, fn), key);
  const length = eventLength(e);
  return (
    <Body
      left={
        <>
          <Part id="when" title="When">
            <Row label="Repeats">
              <select aria-label="Repeats" value={e.date !== undefined ? "once" : "weekly"} onChange={(ev) => set((x) => setEventOnce(x, ev.target.value === "once", inputs.horizon.start))} className={cn(box, "self-start")}>
                <option value="weekly">{e.cycle ? "In a cycle" : e.everyDays ? "Every N days" : "Weekly"}</option>
                <option value="once">Once</option>
              </select>
            </Row>
            <Row label="On">
              {e.date !== undefined ? (
                <DateField className="w-36" value={e.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" refs={fillsDay(inputs, (v) => set((x) => void (x.date = v)))} />
              ) : e.everyDays ? (
                <span className="text-muted-foreground">{everyText(e)}: change it in the Weekly routine</span>
              ) : (
                <div data-roving>
                  <DayChips value={e.weekdays ?? []} onChange={(v) => set((x) => void (x.weekdays = v))} />
                </div>
              )}
            </Row>
            <Row label="Time">
              <ExpandableRange className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground" start={e.start} end={e.end} onChange={(a, b) => set((x) => setEventTimes(x, { start: a, end: b }), `evr-r-${e.id}`)}>
                <TimeField step={900} value={e.start} onChange={(ev) => ev.target.value && set((x) => setEventTimes(x, { start: ev.target.value }), `evr-s-${e.id}`)} className={box} aria-label="Starts" />–
                <TimeField step={900} value={e.end} onChange={(ev) => ev.target.value && set((x) => setEventTimes(x, { end: ev.target.value }), `evr-e-${e.id}`)} className={box} aria-label="Ends" />
                {/* one date: it may end on another (a night flight); an end before its start is the next day */}
                {e.date !== undefined && !e.follows && (
                  <span className="flex items-center gap-1" title="The day it ends, by the clock where it ends: 22:00–05:00 ends the next day">
                    on
                    <DateField className="w-36" value={addDays(e.date, e.endDay ?? 0)} min={e.end <= e.start ? addDays(e.date, 1) : e.date} max={addDays(e.date, 14)} onChange={(v) => set((x) => setEventEndDate(x, v))} aria-label="Ends on" />
                  </span>
                )}
              </ExpandableRange>
            </Row>
            <Row label="Where">
              <Line>
                <PlaceSelect inputs={inputs} value={e.place} project={e.project} update={update} onChange={(v) => set((x) => setEventPlace(x, v))} />
              </Line>
            </Row>
          </Part>
          <Part id="how" title="How firm">
            {e.date === undefined && (
              <Row label="May move">
                <FlexField id={e.title} flex={e.flex} onChange={(f) => set((x) => setEventFlex(x, f), `evr-flex-${e.id}`)} />
              </Row>
            )}
            {e.date !== undefined && (
              <Row label="Shown as">
                <label className="flex items-center gap-1.5 text-muted-foreground" title="Draw it as a small flag in the Dates week, so a short or tight event is readable. It still takes its time.">
                  <input type="checkbox" checked={!!e.marker} onChange={(ev) => set((x) => setEventFlag(x, ev.target.checked), `evr-marker-${e.id}`)} aria-label="Show as a marker" />a marker (a small flag)
                </label>
              </Row>
            )}
            {(eventTakesOf(e) !== "usual" || hasListDays(inputs)) && (
              <Row label="List days" title="A Timeline day is planned around it. A List day has no clock times, so it loses hours instead: this says how many">
                <Line>
                  <NativeSelect
                    className="h-7 max-w-full text-xs"
                    value={e.takes !== undefined ? "set" : e.takesNothing ? "none" : "usual"}
                    onChange={(v) => set((x) => setEventTakes(x, v === "set" ? "all" : (v as "usual" | "none")), `evr-takes-${e.id}`)}
                    aria-label="On List days it takes"
                    options={[
                      { value: "usual", label: "takes its part in your work time" },
                      { value: "set", label: "takes a set time" },
                      { value: "none", label: "takes nothing" },
                    ]}
                  />
                  {e.takes !== undefined && <DurationField value={e.takes === "all" ? length : e.takes} onChange={(m) => set((x) => setEventTakes(x, Math.round(m) === length ? "all" : Math.max(1, Math.round(m))), `evr-takes-${e.id}`)} unit="m" min={1} className="w-20" aria-label="How much it takes" />}
                </Line>
              </Row>
            )}
          </Part>
          <Part id="sessions" title="Work in it">
            {work ? <Line>{work}</Line> : <p className="text-xs text-muted-foreground">{why}</p>}
          </Part>
        </>
      }
      right={
        <>
          <Part id="deps" title="Depends on">
            {/* a routine that follows others: after every ride; on other days its own time (or none) */}
            {!e.endDay && (
              <>
                <Row label="Comes after" title="After every event that day whose title contains this (or whose category is it), e.g. bike">
                  <Line>
                    <input value={e.follows?.match ?? ""} placeholder="e.g. bike" onChange={(ev) => set((x) => setEventFollows(x, ev.target.value), `evr-fol-${e.id}`)} className={cn(box, "w-28")} aria-label="Follows events matching" />
                    {e.follows && (
                      <label className="flex items-center gap-1" title="On a day without one: nothing, instead of its own time">
                        <input type="checkbox" checked={!!e.follows.only} onChange={(ev) => set((x) => setFollowsOnly(x, ev.target.checked))} />
                        only then
                      </label>
                    )}
                  </Line>
                </Row>
                <Row label="Rather after" title="At its own time, it would rather come right after the day's last event like this (if within how far it may move)">
                  <input value={e.prefersAfter ?? ""} placeholder="e.g. class" onChange={(ev) => set((x) => setPrefersAfter(x, ev.target.value), `evr-pa-${e.id}`)} className={cn(box, "w-28 self-start")} aria-label="Prefers after events matching" />
                </Row>
              </>
            )}
            <GeneratesList e={e} update={update} />
            <ExamWork inputs={inputs} update={update} kind="event" id={e.id} />
          </Part>
          <Part id="plan" title="In the plan">
            <Row label="Project">
              <Line>
                <ProjectSelect work={inputs.work} value={projectOfEvent(inputs, e)?.id} onChange={(id) => update((d) => linkEvent(d, e.id, id))} />
                {!e.project && <ProjectTag project={projectOfEvent(inputs, e)} />}
                {e.project && (
                  <span className="text-muted-foreground">
                    in {e.project}
                    {e.kind ? ` · ${e.kind}` : ""}
                  </span>
                )}
              </Line>
            </Row>
            <Row label="Category">
              <input value={e.category} placeholder="category" onChange={(ev) => set((x) => void (x.category = ev.target.value), `evr-c-${e.id}`)} className={cn(box, "w-36 self-start px-2")} aria-label="Category" />
            </Row>
          </Part>
        </>
      }
    />
  );
}

export function MarkerPanel({ m, inputs, update, links = [], onClose, onGone }: { m: Marker; inputs: PlanInput; update: Update; links?: MenuAct[]; onClose?: () => void; onGone?: () => void }) {
  const today = useToday();
  const set = (fn: (x: Marker) => void, key?: string) => update((d) => editMarker(d, m.id, fn), key);
  const remind = inputs.reminders.find((x) => x.on === m.id)?.offsets ?? [];
  const project = projectOfMarker(inputs, m);
  const exam = examOf(inputs, { kind: "marker", id: m.id }, today);
  const n = daysLeft(m.date, today);
  const color = project?.color ?? "#f472b6";
  return (
    <Shell label={`Edit ${m.title}`}>
      <Head
        kind="Marker"
        color={color}
        place={project?.name}
        state={markerState(m, today)}
        facts={markerFacts(m, today, exam ? linkedWork(inputs, exam).length : null, remind)}
        onClose={onClose}
        actsLabel="Marker actions"
        acts={markerActs(() => focusOn('[aria-label="Date"]'))}
        menu={[links, [{ label: "Delete the marker", title: "Undo brings it back", danger: true, run: () => (update((d) => removeMarker(d, m.id)), onGone?.()) }]]}
        ring={
          // the last four weeks before it
          <FaceRing part={n < 0 ? 1 : 1 - Math.min(28, n) / 28} color={color} says={n < 0 ? `It was ${-n} days ago` : `${n} days to go`}>
            <span className="text-[20px] font-bold tabular-nums">{Math.abs(n)}</span>
            <span className="mt-0.5 text-[9.5px] text-muted-foreground">{n < 0 ? "days ago" : n === 1 ? "day to go" : "days to go"}</span>
          </FaceRing>
        }
        name={<Name label="Marker title" value={m.title} onChange={(v) => set((x) => void (x.title = v), `mk-t-${m.id}`)} />}
      />
      <Body
        left={
          <Part id="when" title="When">
            <Row label="Kind">
              <select aria-label="Kind" value={m.kind} onChange={(e) => set((x) => void (x.kind = e.target.value as Marker["kind"]))} className={cn(box, "self-start")}>
                {KINDS_OF_MARKER.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="Day">
              <Line>
                <DateField className="w-36" value={m.date} onChange={(v) => set((x) => void (x.date = v))} aria-label="Date" refs={fillsDay(inputs, (v) => set((x) => void (x.date = v)))} />
                <TimeField step={900} value={m.time ?? ""} onChange={(e) => set((x) => setMarkerTime(x, e.target.value), `mk-h-${m.id}`)} className={box} aria-label="Time (optional)" />
              </Line>
            </Row>
            <Row label="Remind me" title="Days before to remind you, e.g. 7, 1 (0 = that day; 2w = two weeks)">
              <Line>
                <input key={daysBeforeText(remind)} defaultValue={daysBeforeText(remind)} placeholder="7, 1" onBlur={(e) => update((d) => remindBefore(d, m.id, readDays(e.target.value)))} className={cn(box, "w-20 px-2")} aria-label="Reminder, days before" />
                <span className="text-muted-foreground">days before</span>
              </Line>
            </Row>
          </Part>
        }
        right={
          <>
            {exam && (
              <Part id="deps" title="Its work">
                <ExamWork inputs={inputs} update={update} kind="marker" id={m.id} />
              </Part>
            )}
            <Part id="plan" title="In the plan">
              <Row label="Project">
                <ProjectSelect work={inputs.work} value={project?.id} onChange={(id) => update((d) => linkMarker(d, m.id, id))} className={cn(box, "max-w-full self-start")} />
              </Row>
            </Part>
          </>
        }
      />
    </Shell>
  );
}
