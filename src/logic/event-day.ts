import { addDays, formatShort } from "@/core/dates";
import { originOf, toClock, type Occurrence } from "@/core/events";
import { applyEdit, moveDayProblem } from "@/core/schedule-edits";
import type { PlanInput } from "@/core/schema";
import { fmtMin } from "@/core/schedule";
import { readRange, writeRange } from "@/core/time-range";
import { dropEmpty, setTakesOn, takesTyped } from "./event-takes";
import { uid } from "./ids";
import type { AskFor } from "./questions";
import type { Update } from "./session";

/** One occurrence of an event changed, this day only (TODO F): cancelled, another time or day, replaced, or worked during. */

export type EventAction = "cancel" | "move" | "day" | "replace" | "free" | "busy" | "takes";
/** How much of an event you can work during: a share of it, or a length in minutes. Unset: all of it. */
type Amount = { share?: number; minutes?: number };
type Change = PlanInput["eventChanges"][number];

/** The change kept for an event on a day, if any. */
const changeOf = (d: Pick<PlanInput, "eventChanges">, eventId: string, key: string) => d.eventChanges.find((c) => c.eventId === eventId && c.date === key);

/** Work during it: from then on it doesn't take your time (keeps any other change to it). `freeDay`: for one across days, the day of it that starts on. */
export function workDuringEvent(d: PlanInput, eventId: string, key: string, from: string, amount: Amount | undefined, freeDay?: number) {
  const prev = changeOf(d, eventId, key);
  const later = freeDay !== undefined ? { freeDay } : {};
  const share = amount?.share !== undefined && amount.share < 1 ? amount.share : undefined;
  if (prev) Object.assign(prev, { free: from, ...later, freeShare: share, freeMinutes: amount?.minutes });
  else d.eventChanges.push({ id: uid(), eventId, date: key, free: from, ...later, ...(share !== undefined && { freeShare: share }), ...(amount?.minutes !== undefined && { freeMinutes: amount.minutes }) });
  if (prev) for (const k of ["freeShare", "freeMinutes"] as const) if (prev[k] === undefined) delete prev[k];
}

/** It takes your time again; a change that said nothing else goes. */
export function busyDuringEvent(d: PlanInput, eventId: string, key: string) {
  const prev = changeOf(d, eventId, key);
  if (!prev) return;
  delete prev.free;
  delete prev.freeShare;
  delete prev.freeMinutes;
  delete prev.freeDay;
  dropEmpty(d, prev);
}

/** What happens to it that day, instead of any change it had; the trips chosen for that day stay (day-trip.ts), unless it's cancelled. */
export function setDayChange(d: PlanInput, eventId: string, key: string, patch: Partial<Change>) {
  const was = patch.cancel ? undefined : changeOf(d, eventId, key);
  const trips = { ...(was?.setOff && { setOff: was.setOff }), ...(was?.leave && { leave: was.leave }), ...(was?.homeAfter && { homeAfter: was.homeAfter }) };
  d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === eventId && c.date === key));
  d.eventChanges.push({ id: uid(), eventId, date: key, ...trips, ...patch });
}

/** One occurrence changed from Today, asking what has to be asked: cancelled frees its time; moved / replaced keep the slot taken. Re-plans today. */
export async function changeEventOn(
  p: { inputs: PlanInput; update: Update; resolve: () => void; ask: AskFor; date: string; today: string; now: number },
  { eventId, title, start, end, span, takes }: { eventId: string; title: string; start: number; end: number; span?: Occurrence["span"]; takes?: number },
  action: EventAction,
  amount?: Amount,
) {
  const { inputs, update, resolve, ask, date, today } = p;
  // an event across days: the day it starts, for one of its later days too
  const on = span?.date ?? date;
  // one moved here from another day keeps its change under that day
  const key = originOf(inputs, eventId, date);
  // another day, at its time: this day and that one re-plan when either is today
  if (action === "day") {
    const v = await ask({
      title: `Move ${title} to another day, ${formatShort(on)}'s only`,
      hint: "It happens that day instead, at its time; what it makes follows it.",
      fields: [{ label: "Day", value: addDays(date, 1), type: "date" }],
      check: ([to]) => (!to ? "Pick a day." : to === on ? "That's the day it's on." : moveDayProblem(inputs, eventId, date, to)),
      ok: "Move",
    });
    if (!v) return;
    const to = v[0];
    const touchesToday = date === today || to === today;
    update((d) => {
      applyEdit(d, { kind: "day", eventId, date, to }, uid);
      if (touchesToday) d.replanFrom = today;
    });
    if (touchesToday) resolve();
    return;
  }
  // on a List day it takes what of it is in the work hours, unless said here (or on the event, for every time)
  if (action === "takes") {
    const v = await ask({
      title: `How much of ${formatShort(date)}'s hours does ${title} take?`,
      hint: "By itself it takes what of it falls in your work hours. A length here is for that day only: 0 for nothing, or empty for as usual. The event itself, in Events, says it for every time.",
      fields: [{ label: "Takes", value: takes === undefined ? "" : fmtMin(takes), placeholder: "as usual" }],
      check: ([t]) => (takesTyped(t, end - start) === null ? "A length: 30m, 1h, 0 for nothing, or empty for as usual." : null),
      ok: "Set",
    });
    const t = v && takesTyped(v[0], end - start);
    if (t === null) return;
    update((d) => {
      setTakesOn(d, eventId, key, t);
      if (date === today) d.replanFrom = today;
    });
    if (date === today) resolve();
    return;
  }
  // work during it: from now on it doesn't take your time (keeps any other change to it); "busy" takes that back
  if (action === "free" || action === "busy") {
    // from now when it's on now, else from its start (keeps an earlier "from" when only the amount changes)
    const old = changeOf(inputs, eventId, key)?.free;
    const from = old ?? toClock(date === today ? Math.max(start, Math.floor(p.now / 5) * 5) : start);
    update((d) => {
      if (action === "free") workDuringEvent(d, eventId, key, from, amount, span && span.part > 0 && !old ? span.part : undefined);
      else busyDuringEvent(d, eventId, key);
      if (date === today) d.replanFrom = today;
    });
    if (date === today) resolve();
    return;
  }
  // moved here from another day: a new time or a replacement keeps it here (cancelled, it's gone from both)
  const here = key !== on ? { day: on } : {};
  let patch: Partial<Change>;
  if (action === "cancel") patch = { cancel: true };
  else if (action === "move") {
    const v = await ask({
      title: `Move ${title}, ${formatShort(date)} only`,
      hint: span ? "Each time by the clock of the place it's in." : "Lock what should stay: the length (to move it), the start or the end.",
      // across days: its two times on their own (the range is one day's)
      fields: span
        ? [
            { label: "Starts", value: toClock(span.start), type: "time" },
            { label: "Ends (before the start: the next day)", value: toClock(span.end === 24 * 60 ? 0 : span.end), type: "time" },
          ]
        : [{ label: "When", value: writeRange({ start, end }), type: "range" }],
      check: ([a, b]) => (span ? (a && b ? null : "Say when it starts and ends.") : readRange(a) ? null : "The end must be after the start."),
      ok: "Move",
    });
    if (!v) return;
    const [a, b] = span ? v : v[0].split("-");
    patch = { ...here, start: a, end: b };
  } else {
    const v = await ask({
      title: `Replace ${title}, ${formatShort(date)} only`,
      hint: "The time stays taken under another name. A category before a colon, e.g. “exam: Midterm”.",
      fields: [{ label: "With", value: "", placeholder: "exam: Midterm" }],
      check: ([t]) => (t.trim() ? null : "Say what replaces it."),
      ok: "Replace",
    });
    if (!v) return;
    const m = v[0].match(/^([^:]{1,30}):\s*(.+)$/);
    patch = { ...here, ...(m ? { category: m[1].trim(), title: m[2].trim() } : { title: v[0].trim() }) };
  }
  update((d) => {
    setDayChange(d, eventId, key, patch);
    if (date === today) d.replanFrom = today;
  });
  if (date === today) resolve();
}
