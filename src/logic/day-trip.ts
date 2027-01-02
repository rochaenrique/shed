import { commutesOn, toClock, type Occurrence } from "@/core/events";
import { formatShort } from "@/core/dates";
import { homeBetween, tripOf, tripProblem, tripTime, type DayTrip, type HomeBetween } from "@/core/day-trips";
import { applyEdit, type ScheduleEdit } from "@/core/schedule-edits";
import type { PlanInput } from "@/core/schema";
import { fmtMin } from "@/core/schedule";
import { uid } from "./ids";
import type { AskFor } from "./questions";
import type { Update } from "./session";

/** One day's trips from Today and the palette: when you leave, when you set off, and home in between (core/day-trips.ts). */

interface On {
  inputs: PlanInput;
  update: Update;
  resolve: () => void;
  ask: AskFor;
  date: string;
  today: string;
}

function apply({ update, resolve, date, today }: On, edit: ScheduleEdit) {
  update((d) => {
    applyEdit(d, edit, uid);
    if (date === today) d.replanFrom = today;
  });
  if (date === today) resolve();
}

/** What the button on a commute says, and why you'd press it. */
export const tripButton = (t: DayTrip) =>
  t.field === "leave"
    ? { label: "Leave at…", title: `Stay at ${t.from} after ${t.title} and leave later, this day only: work for ${t.from} can go there until then` }
    : { label: "Set off at…", title: `Set off earlier than just in time for ${t.title}, this day only: you're at ${t.to} from then on` };

/** "usually 11:00", on a trip at another time; null on one that is as usual. */
export const tripNote = (t: DayTrip) => (t.at === t.usual ? null : `usually ${toClock(t.usual)}`);

/** Asks when a trip starts that day; its usual time takes the choice back. */
export async function askTrip(p: On, t: DayTrip) {
  const { inputs, date } = p;
  const v = await p.ask({
    title: `${t.field === "leave" ? `Leave ${t.from}` : `Set off for ${t.to}`}, ${formatShort(date)} only`,
    hint: `By itself at ${toClock(t.usual)}, ${t.field === "leave" ? `right after ${t.title}` : `just in time for ${t.title}`}; ${t.to} is ${fmtMin(t.minutes)} away. ${t.field === "leave" ? `Until you leave you're at ${t.from}, so work for ${t.from} can go there.` : `From when you arrive you're at ${t.to}, so work for ${t.to} can go there.`}`,
    fields: [{ label: t.field === "leave" ? "Leave at" : "Set off at", value: toClock(t.at), type: "time" }],
    check: ([at]) => {
      const m = at ? tripTime(at) : t.usual;
      return m === null ? "A time, like 18:00." : tripProblem(inputs, date, t, m);
    },
    ok: "Set",
  });
  if (!v) return;
  const m = (v[0] && tripTime(v[0])) || t.usual;
  apply(p, { kind: "trip", eventId: t.eventId, date, [t.field]: m === t.usual ? null : toClock(m) });
}

/** Home after this event and back out for what's next, or staying out again. */
export const setHomeBetween = (p: On, eventId: string, on: boolean) => apply(p, { kind: "trip", eventId, date: p.date, home: on });

const toHome = (b: HomeBetween) => (b.home.toLowerCase() === "home" ? "home" : `to ${b.home}`);
export const betweenButton = (b: HomeBetween) =>
  b.on
    ? { label: "Stay out", title: `Don't go ${toHome(b)} after it: stay out until what comes next, this day only` }
    : { label: `Go ${toHome(b)}`, title: `Go ${toHome(b)} after it and back out for what comes next, this day only: there from ${toClock(b.from)} to ${toClock(b.to)}` };

/** The trips of a day that have a choice, by when they start, and the events you could go home after. */
export function dayTrips(inputs: PlanInput, date: string): { at: Map<number, DayTrip>; between: Map<string, HomeBetween> } {
  const at = new Map<number, DayTrip>();
  if (!inputs.places?.length || !inputs.travel?.length) return { at, between: new Map() };
  for (const c of commutesOn(inputs, date)) {
    const t = tripOf(inputs, date, c);
    if (t) at.set(c.start, t);
  }
  return { at, between: new Map(homeBetween(inputs, date).map((b) => [b.eventId, b])) };
}

/** The trip a command means: the marked row's, else the next one of that kind that hasn't started (`now`: on today). */
export function tripFor(trips: Map<number, DayTrip>, field: DayTrip["field"], marked: Pick<Occurrence, "start" | "commute"> | null, now: number | null): DayTrip | undefined {
  const own = marked?.commute ? trips.get(marked.start) : undefined;
  if (own?.field === field) return own;
  return [...trips.values()].filter((t) => t.field === field && (now === null || t.at > now)).sort((a, b) => a.at - b.at)[0];
}
