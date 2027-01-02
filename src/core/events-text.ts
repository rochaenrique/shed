import { isDate, weekdayIndex, WEEKDAY_SHORT } from "./dates";
import type { CalendarEvent, EventChange, Holiday, Horizon, Work } from "./schema";
import { giveText, parseGive } from "./event-give-text";
import { genToText, keepGenIds, parseGen } from "./gen-text";
import { projectTag, type FindProject } from "./project-tag";
import { formatHours, parseDay, parseHours, type ParseResult } from "./text-format";
import { keepIds, keyOf } from "./text-ids";

/** "50%" / "30m" / "" (all of it): how much of a freed event counts as work. */
export function freeAmountText(c: { freeShare?: number; freeMinutes?: number }): string {
  if (c.freeMinutes !== undefined) return `${c.freeMinutes}m`;
  if (c.freeShare !== undefined && c.freeShare < 1) return `${Math.round(c.freeShare * 100)}%`;
  return "";
}

/**
 * Text forms for events, one-off changes and holidays (TODO 4, 4b, 5).
 *
 * Events, one per line:
 *   Mon, Wed 09:00-10:30 class: Calculus II, 2026-12-01..2026-12-18, before 30m, after 15m
 *   Mon-Fri 08:00-08:45 commute: Bus
 *   2026-12-12 19:00-23:00 Dinner with family
 *   2026-12-12 22:00-05:00+1 travel: Flight   (one date only: it ends the next day; +2 the day after that)
 * The category (before the colon) is optional; the date range defaults to the whole plan.
 *
 * Changes to single occurrences, one per line (the event by its title):
 *   2026-12-15 Calculus II: cancel
 *   2026-12-16 Calculus II: 10:00-11:00
 *   2026-12-18 Calculus II: replace with exam: Calculus II final
 *
 * Holidays (cancel categories over dates):
 *   2026-12-22..2027-01-07 no class, commute: Christmas
 */

const TIME = /^(\d{1,2}):?(\d{2})?$/;

/** "9", "09:30", "930" → "09:30"; null if unreadable. */
export function parseClockTime(raw: string): string | null {
  const t = raw.trim();
  if (t === "24:00" || t === "24") return "24:00";
  const m = t.match(TIME);
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2] ?? 0)];
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function parseTimeRange(raw: string): { start: string; end: string } | null {
  const m = raw.match(/^(\d{1,2}(?::\d{2})?)\s*-\s*(\d{1,2}(?::\d{2})?)$/);
  if (!m) return null;
  const [start, end] = [parseClockTime(m[1]), parseClockTime(m[2])];
  if (!start || !end) return null;
  return { start, end };
}

/** "Mon, Wed" · "Mon-Fri" · "daily" · "weekdays" · "weekends" → weekday indices */
export function parseWeekdays(raw: string): number[] | null {
  const t = raw.trim().toLowerCase();
  if (t === "daily" || t === "every day") return [0, 1, 2, 3, 4, 5, 6];
  if (t === "weekdays") return [0, 1, 2, 3, 4];
  if (t === "weekends") return [5, 6];
  const out = new Set<number>();
  for (const part of t.split(/\s*,\s*|\s+/).filter(Boolean)) {
    const r = part.split("-");
    if (r.length === 2) {
      const [a, b] = [parseDay(r[0]), parseDay(r[1])];
      if (a === null || b === null) return null;
      // "Fri-Mon" wraps around the week; "Mon-Sun" is all of it
      for (let k = 0; k <= (b - a + 7) % 7; k++) out.add((a + k) % 7);
    } else {
      const d = parseDay(part);
      if (d === null) return null;
      out.add(d);
    }
  }
  return out.size ? [...out].sort() : null;
}

export function weekdaysToText(ds: number[]): string {
  const s = [...ds].sort().join(",");
  if (s === "0,1,2,3,4,5,6") return "daily";
  if (s === "0,1,2,3,4") return "Mon-Fri";
  if (s === "5,6") return "Sat, Sun";
  return ds.map((d) => WEEKDAY_SHORT[d]).join(", ");
}

const minutesText = (m: number) => formatHours(m / 60);

/** "follows bike" · "follows bike +10m": after every event that day matching it. */
export function parseFollows(raw: string): { match: string; gap?: number } | string | null {
  const m = raw.trim().match(/^follows\s+(.+?)(?:\s+\+(\S+))?$/i);
  if (!m) return null;
  if (!m[2]) return { match: m[1].trim() };
  const h = parseHours(m[2]);
  if (h === null || h > 4) return `can't read "+${m[2]}" as a gap, e.g. +10m.`;
  return { match: m[1].trim(), gap: Math.round(h * 60) };
}

export const followsText = (f: NonNullable<CalendarEvent["follows"]>) => `follows ${f.match}${f.gap ? ` +${minutesText(f.gap)}` : ""}`;

/** A follower's length, as written in place of its time range. */
export const followerLength = (e: Pick<CalendarEvent, "start" | "end">) => minutesText(Math.max(5, toMinutesHHMM(e.end) - toMinutesHHMM(e.start)));
const toMinutesHHMM = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const lengthAsRange = (minutes: number) => ({ start: "00:00", end: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}` });

/** "22:00-05:00", and "+1" when it ends the day after. */
export const timesText = (e: Pick<CalendarEvent, "start" | "end" | "endDay">) => `${e.start}-${e.end}${e.endDay ? `+${e.endDay}` : ""}`;

/** What's wrong with a line's times and "+N"; null when they're fine. */
export function timesProblem(e: Pick<CalendarEvent, "date" | "start" | "end" | "endDay" | "flex" | "follows">): string | null {
  if (!e.endDay) return e.end !== "24:00" && e.end <= e.start ? `the event ends before it starts.${e.date ? ` If it ends the next day, write ${e.start}-${e.end}+1.` : ""}` : null;
  if (e.endDay > 14) return `"+${e.endDay}": an event can end up to 14 days after it starts.`;
  if (!e.date || e.flex || e.follows) return `"+${e.endDay}" (ending on another day) is for an event on one date, at a set time.`;
  return null;
}

/** Commas split a line, so one in a name or an option is written `\,`; so is the `:` or `#` of a title that would read as its category or its project. */
const commas = (s: string) => s.replace(/,/g, "\\,");
const plain = (s: string) => s.replace(/\\([,:#])/g, "$1");
const titleText = (e: Pick<CalendarEvent, "title" | "category">) => {
  const t = commas(e.title).replace(/(\s)#(\S+\s*)$/, "$1\\#$2");
  return e.category ? t : t.replace(/^([^:]{1,30}):/, "$1\\:");
};
/** Its project is written as `#SO`: only on a one-off that makes no work and has no kind (there `#SO` is the series of a project's classes). */
const saysLink = (e: CalendarEvent) => !!e.date && !e.generates?.length && !e.kind;

/** `work`: the plan's, to write a linked event's project (`#SO`, project-link.ts); without it the link isn't written. */
export function eventsToText(events: CalendarEvent[], horizon: Horizon, work?: Work[]): string {
  return events
    .map((e) => {
      const when = e.date ?? (e.everyDays ? `every ${e.everyDays} ${e.everyDays === 1 ? "day" : "days"}` : weekdaysToText(e.weekdays ?? []));
      const opts: string[] = [];
      if (e.date === undefined && ((e.from && e.from !== horizon.start) || (e.to && e.to !== horizon.end))) opts.push(`${e.from ?? horizon.start}..${e.to ?? horizon.end}`);
      // "every 2 days" counts from this day
      if (e.everyDays && e.anchor) opts.push(`from ${e.anchor}`);
      if (e.everyDays && e.cycle) opts.push(`cycle ${e.cycle.name} day ${e.cycle.day + 1}`);
      if (e.kind) opts.push(`kind ${e.kind}`);
      if (e.place) opts.push(`at ${e.place}`);
      if (e.marker) opts.push("marker");
      if (e.takesNothing || e.takes !== undefined) opts.push(takesText(e.takesNothing ? "none" : e.takes!));
      if (e.before) opts.push(`before ${minutesText(e.before)}`);
      if (e.after) opts.push(`after ${minutesText(e.after)}`);
      if (e.flex) opts.push(flexText(e.flex));
      if (e.give && !e.date) opts.push(giveText(e.give, minutesText));
      if (e.follows) opts.push(followsText(e.follows));
      if (e.prefersAfter) opts.push(`prefer after ${e.prefersAfter}`);
      for (const g of e.generates ?? []) opts.push(`makes ${genToText(g).replace(/\safter, due next/, " due next")}`);
      return `${when} ${e.follows?.only ? followerLength(e) : timesText(e)} ${e.category ? `${e.category}: ` : ""}${titleText(e)}${e.project ? ` #${e.project}` : saysLink(e) ? projectTag(work, e.projectId) : ""}${opts.map((o) => `, ${commas(o)}`).join("")}`;
    })
    .join("\n");
}

/** Ids are kept by content (text-ids.ts), so editing, inserting or moving a line keeps each one's identity (and its one-off changes). */
export function parseEventsText(text: string, existing: CalendarEvent[], newId: () => string, find?: FindProject): ParseResult<CalendarEvent[]> {
  const errors: string[] = [];
  const out: CalendarEvent[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    // when … time range … rest
    // a routine that follows others gives its length instead: "daily 20m Shower, follows bike"
    const lenForm = /,\s*follows\s/i.test(t) ? t.match(/^(.*?)\s+(\d+(?:[.,]\d+)?\s*(?:h|m|min)\S*)\s+(.+)$/i) : null;
    const lenH = lenForm ? parseHours(lenForm[2]) : null;
    const m = lenForm && lenH !== null ? lenForm : t.match(/^(.*?)\s+(\d{1,2}(?::\d{2})?\s*-\s*\d{1,2}(?::\d{2})?)(?:\+(\d+))?\s+(.+)$/);
    if (!m) return void errors.push(`${at}: expected "Mon, Wed 09:00-10:30 class: Calculus II" or "2026-12-12 19:00-23:00 Dinner".`);
    const range = lenForm && lenH !== null ? lengthAsRange(Math.max(5, Math.round(lenH * 60))) : parseTimeRange(m[2]);
    if (!range) return void errors.push(`${at}: can't read "${m[2]}" as a time range, e.g. 09:00-10:30.`);
    const lengthOnly = lenForm && lenH !== null;
    const plus = lengthOnly ? 0 : Number(m[3] ?? 0);
    const e: CalendarEvent = { id: "", title: "", category: "", ...range, ...(plus > 0 && { endDay: plus }) };
    const every = m[1].trim().match(/^every\s+(\d+)\s+days?$/i);
    if (isDate(m[1])) e.date = m[1];
    else if (every) {
      const n = Number(every[1]);
      if (n < 1 || n > 365) return void errors.push(`${at}: "every ${every[1]} days" should be from 1 to 365 days.`);
      e.everyDays = n;
    } else {
      const wd = parseWeekdays(m[1]);
      if (!wd) return void errors.push(`${at}: "${m[1]}" should be a date (2026-12-12), days (Mon, Wed · Mon-Fri · daily) or "every 2 days".`);
      e.weekdays = wd;
    }
    const [rawHead, ...rawOpts] = (lengthOnly ? m[3] : m[4]).split(/\s*(?<!\\),\s*/);
    const opts = rawOpts.map(plain);
    // "#SO" after the title: the project the event belongs to
    const proj = rawHead.match(/\s#(\S+)\s*$/);
    const head = proj ? rawHead.slice(0, proj.index).trim() : rawHead;
    if (proj) e.project = proj[1];
    const cat = head.match(/^([^:]{0,29}[^:\\]):\s*(.+)$/);
    [e.category, e.title] = (cat ? [cat[1].trim(), cat[2].trim()] : ["", head.trim()]).map(plain);
    for (const o of opts) {
      const r = o.match(/^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2})$/i);
      if (r) {
        if (!isDate(r[1]) || !isDate(r[2]) || r[2] < r[1]) return void errors.push(`${at}: "${o}" is not a valid date range.`);
        if (e.date) return void errors.push(`${at}: a one-off event can't have a date range.`);
        [e.from, e.to] = [r[1], r[2]];
        continue;
      }
      const an = o.match(/^(?:from|counted from|starting)\s+(\d{4}-\d{2}-\d{2})$/i);
      if (an && e.everyDays) {
        if (!isDate(an[1])) return void errors.push(`${at}: "${an[1]}" is not a date.`);
        e.anchor = an[1];
        continue;
      }
      const cy = o.match(/^cycle\s+(.+?)\s+day\s+(\d+)$/i);
      if (cy) {
        const day = Number(cy[2]);
        if (!e.everyDays) return void errors.push(`${at}: a cycle's event repeats "every N days".`);
        if (day < 1 || day > e.everyDays) return void errors.push(`${at}: "day ${day}" should be from 1 to ${e.everyDays}.`);
        e.cycle = { name: cy[1], day: day - 1 };
        continue;
      }
      const kd = o.match(/^kind\s+(\S+)$/i);
      if (kd) {
        e.kind = kd[1];
        continue;
      }
      if (/^marker$/i.test(o)) {
        e.marker = true;
        continue;
      }
      const tk = parseTakes(o);
      if (tk === null) return void errors.push(`${at}: can't read "${o}"; use "takes time", "takes 30m" or "takes no time".`);
      if (tk !== undefined) {
        if (tk === "none") e.takesNothing = true;
        else e.takes = tk;
        continue;
      }
      const rm = o.match(/^(?:room|in|at)\s+(.+)$/i);
      if (rm && !/^\d/.test(rm[1])) {
        e.place = rm[1].trim();
        continue;
      }
      const fw = parseFollows(o);
      if (typeof fw === "string") return void errors.push(`${at}: ${fw}`);
      if (fw) {
        e.follows = lenForm && lenH !== null ? { ...fw, only: true } : fw;
        continue;
      }
      const pa = o.match(/^prefers?\s+after\s+(.+)$/i);
      if (pa) {
        e.prefersAfter = pa[1].trim();
        continue;
      }
      const fx = o.match(/^flex(?:ible)?(?:\s+(.+))?$/i);
      if (fx) {
        const r = parseFlex(fx[1] ?? "");
        if (typeof r === "string") return void errors.push(`${at}: ${r}`);
        e.flex = r;
        continue;
      }
      const gv = parseGive(o, parseHours);
      if (typeof gv === "string") return void errors.push(`${at}: ${gv}`);
      if (gv) {
        if (e.date) return void errors.push(`${at}: "${o}" is for repeating events.`);
        e.give = gv;
        continue;
      }
      const b = o.match(/^(before|after)\s+(\S+)$/i);
      if (b) {
        const h = parseHours(b[2]);
        if (h === null || h > 12) return void errors.push(`${at}: can't read "${b[2]}" as a buffer, e.g. 30m.`);
        e[b[1].toLowerCase() as "before" | "after"] = Math.round(h * 60);
        continue;
      }
      // `makes Pack 1h day before start #SO #IRM`: the tags are one task per project
      const mk = o.match(/^makes\s+(.+)$/i);
      if (mk) {
        const g = parseGen(mk[1]);
        if (typeof g === "string") return void errors.push(`${at}: ${g}`);
        (e.generates ??= []).push(g);
        continue;
      }
      return void errors.push(`${at}: unknown option "${o}". Options: a date range (2026-12-01..2026-12-18), marker, before 30m, after 15m, takes time, takes 30m, flex -30m +3h, gives down to 30m, gives down to 2 a week, never gives, follows bike, prefer after class, makes prep 15m day before, makes Pack 1h day before start.`);
    }
    const wrong = timesProblem(e);
    if (wrong) return void errors.push(`${at}: ${wrong}`);
    if (!e.title) return void errors.push(`${at}: the event needs a title.`);
    if (e.cycle && !e.anchor) return void errors.push(`${at}: a cycle's event needs "from 2026-12-21", its first date.`);
    // "#SO" on a one-off that makes no work is a link to the project (project-link.ts), not the series of its classes
    const linked = e.project && saysLink(e) ? find?.(e.project) : undefined;
    if (linked) {
      e.projectId = linked;
      delete e.project;
    }
    out.push(e);
  });
  if (errors.length) return { ok: false, errors };
  // ids by content (an inserted line doesn't shift the others'): all of it, then title, time and days, then title
  // and time, then title (a new time), then time and days (a new title)
  const days = (e: CalendarEvent) => e.date ?? (e.everyDays ? `every ${e.everyDays}` : (e.weekdays?.join(",") ?? ""));
  const all = (e: CalendarEvent) => JSON.stringify(Object.entries({ ...e, ...(e.generates && { generates: e.generates.map((g) => ({ ...g, id: undefined })) }) }).filter(([k]) => k !== "id").sort(([a], [b]) => (a < b ? -1 : 1)));
  // a cycle's event by its place in the cycle first: two days may hold the same title at the same time
  let outside = 0;
  const inCycle = (e: CalendarEvent) => (e.cycle ? keyOf(e.cycle.name, e.cycle.day, e.title) : `\u0000${++outside}`);
  const kept = keepIds(out, existing, [all, inCycle, (e) => keyOf(e.title, e.start, days(e), e.from, e.to), (e) => keyOf(e.title, e.start, days(e)), (e) => keyOf(e.title, e.start), (e) => e.title, (e) => keyOf(e.start, e.end, days(e))], newId);
  // each event's generators keep their ids too (what they made keeps its logged time when a line moves)
  const withGens = kept.map((e) => (e.generates?.length ? { ...e, generates: keepGenIds(e.generates, existing.find((x) => x.id === e.id)?.generates, newId) } : e));
  // a link that isn't written (`saysLink`; or the text has no projects) is kept from the event the line matches
  return { ok: true, value: withGens.map((e) => ((find && saysLink(e)) || e.projectId ? e : (([was]) => (was?.projectId ? { ...e, projectId: was.projectId } : e))(existing.filter((x) => x.id === e.id)))) };
}

/** Could the event happen on `date` (weekday and its own date range; the plan's range isn't checked)? */
function onDate(e: CalendarEvent, date: string): boolean {
  if (e.date !== undefined) return e.date === date;
  // every N days from a set date: the count says
  if (e.everyDays && e.anchor && (date < e.anchor || Math.round((Date.parse(date) - Date.parse(e.anchor)) / 86_400_000) % e.everyDays !== 0)) return false;
  // without one, which days depends on the routine's ranges; any day in its own dates could be one
  return (!!e.everyDays || !!e.weekdays?.includes(weekdayIndex(date))) && (!e.from || date >= e.from) && (!e.to || date <= e.to);
}

/** How a change names its event: the title, or "title @HH:MM" when titles repeat. */
export function eventRef(events: CalendarEvent[], id: string): string {
  const e = events.find((x) => x.id === id);
  if (!e) return id;
  return events.filter((x) => x.title === e.title).length > 1 ? `${e.title} @${e.start}` : e.title;
}

export function eventChangesToText(changes: EventChange[], events: CalendarEvent[]): string {
  const body = (c: EventChange): string => {
    const ev = events.find((e) => e.id === c.eventId);
    // "+1": an event across days ends the next day ("+0": the same)
    const times = `${c.start ?? ev?.start}-${c.end ?? ev?.end}${c.endDay !== undefined ? `+${c.endDay}` : ""}`;
    if (c.title !== undefined || c.category !== undefined) {
      const time = c.start || c.end || c.endDay !== undefined ? ` ${times}` : "";
      const cat = c.category ?? ev?.category ?? "";
      return `replace with ${cat ? `${cat}: ` : ""}${c.title ?? ev?.title ?? ""}${time}`;
    }
    if (c.start === undefined && c.end === undefined && c.endDay === undefined) return "";
    return times;
  };
  const what = (c: EventChange, ref: string): string => {
    if (c.cancel) return `${c.date} ${ref}: cancel`;
    // "move to 2026-12-13" (then its new time or replacement, if any): it happens on that day instead
    const text = [c.day !== undefined && c.day !== c.date ? `move to ${c.day}` : "", body(c)].filter(Boolean).join(" ");
    return text ? `${c.date} ${ref}: ${text}` : "";
  };
  return [...changes]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((c) => {
      const ref = eventRef(events, c.eventId);
      const line = what(c, ref);
      // "· work from 17:30": it still happens, but doesn't take your time from then on
      const amount = freeAmountText(c);
      const free = c.free ? `work from ${c.free}${c.freeDay ? `+${c.freeDay}` : ""}${amount ? ` at ${amount}` : ""}` : "";
      // "· set off at 09:30 · leave at 18:00 · home after": the trips around it, that day
      const trip = [c.setOff ? `set off at ${c.setOff}` : "", c.leave ? `leave at ${c.leave}` : "", c.homeAfter ? "home after" : ""];
      const more = [c.place ? `in ${c.place}` : "", ...trip, free, c.takes !== undefined ? takesText(c.takes) : ""].filter(Boolean).join(" · ");
      return line && more ? `${line} · ${more}` : line || `${c.date} ${ref}: ${more}`;
    })
    .join("\n");
}

export function parseEventChangesText(text: string, existing: EventChange[], events: CalendarEvent[], newId: () => string): ParseResult<EventChange[]> {
  const errors: string[] = [];
  const out: EventChange[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    // the event's name may end in "@09:00" (when titles repeat), so try that first
    const m = t.match(/^(\d{4}-\d{2}-\d{2})\s+(.+?\s@\d{1,2}:\d{2}):\s*(.+)$/) ?? t.match(/^(\d{4}-\d{2}-\d{2})\s+(.+?):\s*(.+)$/);
    if (!m || !isDate(m[1])) return void errors.push(`${at}: expected "2026-12-15 Calculus II: cancel" (or a time range, or "replace with …").`);
    const ref = m[2].trim();
    // the events this name could mean; the one that happens on that date wins
    // (SO on Tue and Fri at 09:00 are both "SO @09:00")
    const named = events.filter((e) => eventRef(events, e.id) === ref || e.title === ref);
    const that = named.filter((e) => onDate(e, m[1]));
    const exact = that.filter((e) => eventRef(events, e.id) === ref);
    // a change the plan already holds stays, even if its event no longer happens that day (its days changed since)
    const kept = named.filter((e) => eventRef(events, e.id) === ref && existing.some((c) => c.eventId === e.id && c.date === m[1]));
    const ev = that.length === 1 ? that[0] : exact.length === 1 ? exact[0] : kept.length === 1 ? kept[0] : undefined;
    if (!ev)
      return void errors.push(
        named.length === 0
          ? `${at}: no event called "${ref}".`
          : that.length === 0
            ? `${at}: "${ref}" doesn't happen on ${m[1]} (${WEEKDAY_SHORT[weekdayIndex(m[1])]}).`
            : `${at}: "${ref}" happens more than once on ${m[1]}; add the start time, e.g. "${that[0].title} @${that[0].start}".`,
      );
    const prev = existing.find((c) => c.eventId === ev.id && c.date === m[1]);
    const c: EventChange = { id: prev?.id ?? newId(), eventId: ev.id, date: m[1] };
    let what = m[3].trim();
    // "… · takes 30m": what it takes from a List day, that day only
    const tk = what.match(/(?:^|\s*·\s*)(takes\s+[^·]+)$/i);
    const takes = tk ? parseTakes(tk[1].trim()) : undefined;
    if (takes === null) return void errors.push(`${at}: can't read "${tk![1]}"; use "takes time", "takes 30m" or "takes no time".`);
    if (tk && takes !== undefined) {
      c.takes = takes;
      what = what.slice(0, tk.index).trim();
    }
    // "… · work from 17:30" (or just "work from 17:30"): it doesn't take your time from then on
    // "… at 50%" / "at 30m": how much of it counts as work
    const fr = what.match(/(?:^|\s*·\s*)work from\s+([^\s+]+)(?:\+(\d+))?(?:\s+at\s+(\d+)\s*(%|m|min))?$/i);
    if (fr) {
      const t = parseClockTime(fr[1]);
      if (!t) return void errors.push(`${at}: "work from" needs a time like 17:30.`);
      c.free = t;
      if (Number(fr[2]) > 0) {
        if (!ev.endDay || Number(fr[2]) > 14) return void errors.push(`${at}: "+${fr[2]}" is a later day of an event across days.`);
        c.freeDay = Number(fr[2]);
      }
      if (fr[3] && fr[4] === "%") {
        const pct = Number(fr[3]);
        if (pct < 5 || pct > 100) return void errors.push(`${at}: "at ${pct}%" should be between 5% and 100%.`);
        if (pct < 100) c.freeShare = pct / 100;
      } else if (fr[3]) c.freeMinutes = Math.max(5, Number(fr[3]));
      what = what.slice(0, fr.index).trim();
    }
    // "… · set off at 09:30 · leave at 18:00 · home after": the trips around it, that day only
    for (;;) {
      const tr = what.match(/(?:^|\s*·\s*)(?:(set off|leave) at\s+([^\s·]+)|home after)$/i);
      if (!tr) break;
      const clock = tr[1] ? parseClockTime(tr[2]) : null;
      if (tr[1] && !clock) return void errors.push(`${at}: "${tr[1].toLowerCase()} at" needs a time like 18:00.`);
      if (!tr[1]) c.homeAfter = true;
      else c[/^leave$/i.test(tr[1]) ? "leave" : "setOff"] = clock!;
      what = what.slice(0, tr.index).trim();
    }
    // "… · in TIT41": there that day only
    const pl = what.match(/(?:^|\s*·\s*)in\s+([^·]+)$/i);
    if (pl) {
      c.place = pl[1].trim();
      what = what.slice(0, pl.index).trim();
    }
    // "move to 2026-12-13" first: it happens that day instead (then maybe its time or a replacement)
    const mv = what.match(/^move\s+to\s+(\S+)\s*(.*)$/i);
    if (mv) {
      if (!isDate(mv[1])) return void errors.push(`${at}: "move to" needs a date like 2026-12-13.`);
      if (mv[1] !== c.date) c.day = mv[1];
      what = mv[2].trim();
    }
    const trip = !!(c.setOff || c.leave || c.homeAfter);
    if (!what && (c.free || c.day || c.place || trip || c.takes !== undefined)) {
      // only freed, or only its trips
    } else if (/^cancel(led)?$/i.test(what)) c.cancel = true;
    else {
      const rep = what.match(/^replace(?:d)?\s+with\s+(.+?)(?:\s+(\d{1,2}(?::\d{2})?\s*-\s*\d{1,2}(?::\d{2})?(?:\+\d+)?))?$/i);
      const body = rep ? rep[2] : what;
      if (rep) {
        const cat = rep[1].match(/^([^:]{1,30}):\s*(.+)$/);
        if (cat) [c.category, c.title] = [cat[1].trim(), cat[2].trim()];
        else c.title = rep[1].trim();
      }
      if (body) {
        const [clock, days] = [body.replace(/\+\d+$/, ""), body.match(/\+(\d+)$/)?.[1]];
        const r = parseTimeRange(clock);
        if (!r) return void errors.push(`${at}: expected "cancel", a time range like 10:00-11:00, or "replace with exam: Final".`);
        if (!ev.endDay && r.end !== "24:00" && r.end <= r.start) return void errors.push(`${at}: the new time ends before it starts.`);
        if (days !== undefined && (!ev.endDay || Number(days) > 14)) return void errors.push(`${at}: "+${days}" (ending on another day) is for an event across days.`);
        if (days !== undefined) c.endDay = Number(days);
        if (r.start !== ev.start) c.start = r.start;
        if (r.end !== ev.end) c.end = r.end;
      }
      if (!rep && c.start === undefined && c.end === undefined && c.endDay === undefined && !c.free && !c.day && !c.place && !trip) return void errors.push(`${at}: that's the event's usual time; nothing changes.`);
    }
    if (out.some((x) => x.eventId === c.eventId && x.date === c.date)) return void errors.push(`${at}: ${ref} already has a change on ${c.date}.`);
    out.push(c);
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

export function holidaysToText(holidays: Holiday[]): string {
  return holidays.map((h) => `${h.from === h.to ? h.from : `${h.from}..${h.to}`} no ${h.categories.join(", ") || "nothing"}${h.label ? `: ${h.label}` : ""}`).join("\n");
}

// an unnamed holiday matches no other by label (a new one would take a deleted one's id)
let unnamedHolidays = 0;

export function parseHolidaysText(text: string, existing: Holiday[], newId: () => string): ParseResult<Holiday[]> {
  const errors: string[] = [];
  const out: Holiday[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const m = t.match(/^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?\s+no\s+([^:]+?)(?::\s*(.*))?$/i);
    if (!m) return void errors.push(`${at}: expected "2026-12-22..2027-01-07 no class, commute: Christmas".`);
    const [from, to] = [m[1], m[2] ?? m[1]];
    if (!isDate(from) || !isDate(to) || to < from) return void errors.push(`${at}: not a valid date range.`);
    const categories = m[3].split(/\s*,\s*/).map((c) => c.trim()).filter(Boolean);
    // "no nothing: Christmas": it cancels no kind of event (yet)
    if (categories.length === 1 && categories[0].toLowerCase() === "nothing") categories.pop();
    out.push({ id: "", from, to, categories, label: (m[4] ?? "").trim() });
  });
  if (errors.length) return { ok: false, errors };
  const cats = (h: Holiday) => [...h.categories].sort().join(",");
  return { ok: true, value: keepIds(out, existing, [(h) => keyOf(h.from, h.to, cats(h), h.label), (h) => keyOf(h.from, h.to, cats(h)), (h) => (h.label ? keyOf(h.label, cats(h)) : `\u0000${++unnamedHolidays}`)], newId) };
}


/** "takes time", "takes 30m", "takes no time": what an event takes from a List day's hours (CalendarEvent.takes). */
const takesText = (t: NonNullable<EventChange["takes"]>) => (t === "all" ? "takes time" : t === "none" ? "takes no time" : `takes ${minutesText(t)}`);
/** undefined: something else; null: can't be read. */
function parseTakes(raw: string): EventChange["takes"] | null {
  const m = raw.match(/^takes\s+(.+)$/i);
  if (!m) return undefined;
  if (/^(its |all its )?time$/i.test(m[1])) return "all";
  if (/^no(thing| time)$/i.test(m[1])) return "none";
  const h = parseHours(m[1]);
  return h === null || h <= 0 || h > 24 ? null : Math.round(h * 60);
}

/** "flex -30m +3h", "flex ±30m", "flex +3h": how far a flexible event may move. */
export function flexText(f: { earlier: number; later: number }): string {
  if (f.earlier === f.later) return `flex ±${minutesText(f.earlier)}`;
  return ["flex", f.earlier ? `-${minutesText(f.earlier)}` : "", f.later ? `+${minutesText(f.later)}` : ""].filter(Boolean).join(" ");
}

export function parseFlex(raw: string): { earlier: number; later: number } | string {
  const t = raw.trim();
  if (!t) return { earlier: 30, later: 30 };
  const out = { earlier: 0, later: 0 };
  for (const part of t.split(/\s+/)) {
    const m = part.match(/^(±|\+-|-|\+)(.+)$/);
    const h = m ? parseHours(m[2]) : null;
    if (!m || h === null || h > 12) return `"${t}" should be like "flex -30m +3h" or "flex ±30m".`;
    const min = Math.round(h * 60);
    if (m[1] === "-" || m[1] === "±" || m[1] === "+-") out.earlier = min;
    if (m[1] === "+" || m[1] === "±" || m[1] === "+-") out.later = min;
  }
  return out;
}
