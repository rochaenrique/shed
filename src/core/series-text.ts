import { flexText, followerLength, followsText, lengthAsRange, parseFlex, parseFollows, timesText, timesProblem } from "./events-text";
import { WEEKDAY_SHORT } from "./dates";
import { parseWeekdays } from "./events-text";
import { parseWindow, windowToText, type Generator } from "./generate";
import type { CalendarEvent, Horizon, PlanInput, Series } from "./schema";
import { formatHours, parseHours, type ParseResult } from "./text-format";

/**
 * A project's recurring events in text (TODO C): classes, meetings, rides,
 * tutoring; anything that repeats and generates work. One block per project:
 *
 *   SO
 *     category: class
 *     Tue 09:00-11:00, room IWM32
 *     Fri 09:00-11:00 lab, room IWM32
 *     kinds by week: theory, lab
 *     from 2026-12-10: theory
 *     theory: prep 30m day before evening; review 1h until next theory
 *     lab: finish 1h after, due next lab
 *     sequence: theory Intro, lab L1 Processes, theory Scheduling
 *
 * Time lines are events in the project (a kind after the time is that
 * slot's default); `category:` applies to all of them. `kinds by week` labels
 * the 1st, 2nd… occurrence of each week; `from <date>[..<date>]: [weekday]
 * <kind>` changes kinds from a date; a `<kind>:` (or `each:`) line lists what
 * each occurrence of that kind generates; `sequence:` gives the sessions in
 * order (kind and topic).
 */

const pad = (h: string) => h.padStart(5, "0");
const minutesText = (m: number) => formatHours(m / 60);

export function genToText(g: Generator): string {
  const lo = g.min ?? g.hours;
  const hi = g.max ?? g.hours;
  const time = lo === g.hours && hi === g.hours ? formatHours(g.hours) : `${formatHours(lo)}-${formatHours(hi)}`;
  const win = g.until
    ? g.until.on
      ? `after, due next${g.until.kind ? ` ${g.until.kind}` : ""}`
      : `until next${g.until.kind ? ` ${g.until.kind}` : ""}`
    : windowToText(g.from, g.to);
  return `${g.name} ${time} ${win}${g.when ? ` ${g.when}` : ""}${(g.projects ?? []).map((p) => ` #${p}`).join("")}`;
}

export function parseGen(raw: string): Generator | string {
  let t = raw.trim();
  const tags = [...t.matchAll(/\s#(\S+)/g)].map((m) => m[1]);
  t = t.replace(/\s#\S+/g, "").trim();
  const when = t.match(/\s(morning|afternoon|evening)$/i);
  if (when) t = t.slice(0, when.index).trim();
  const m = t.match(/^(.+?)\s+(\d[\dhm.]*(?:\s*-\s*\d[\dhm.]*)?)\s+(.+)$/i);
  if (!m) return `"${raw.trim()}" should look like "review 1h until next theory".`;
  const [lo, hi] = m[2].includes("-") ? m[2].split("-").map((x) => parseHours(x.trim())) : [parseHours(m[2]), parseHours(m[2])];
  if (lo === null || hi === null || lo === undefined || hi === undefined || lo > hi) return `can't read "${m[2]}" as a length.`;
  const planned = lo === hi ? lo : Math.round(((lo + hi) / 2) * 4) / 4;
  const w = m[3].trim().toLowerCase();
  const g: Generator = { name: m[1].trim(), hours: planned, from: 0, to: 7, ...(lo < planned && { min: lo }), ...(hi > planned && { max: hi }) };
  const until = w.match(/^until next(?:\s+(\S+))?$/);
  const due = w.match(/^(?:after,?\s*)?due next(?:\s+(\S+))?$/);
  if (until) g.until = { ...(until[1] && !/^(class|one|session)$/.test(until[1]) && { kind: until[1] }) };
  else if (due) g.until = { ...(due[1] && !/^(class|one|session)$/.test(due[1]) && { kind: due[1] }), on: true };
  else {
    const win = parseWindow(w);
    if (!win) return `"${m[3]}" should be like "day before", "within 2 days after", "until next theory" or "after, due next lab".`;
    Object.assign(g, win);
  }
  if (when) g.when = when[1].toLowerCase() as Generator["when"];
  if (tags.length) g.projects = tags;
  return g;
}

/** Projects with classes: those with a series, and those whose events name them. */
function projectsWithClasses(input: Pick<PlanInput, "events" | "series">): string[] {
  const names: string[] = [];
  for (const s of input.series) if (!names.includes(s.project)) names.push(s.project);
  for (const e of input.events) if (e.project && !names.includes(e.project)) names.push(e.project);
  return names;
}

export function seriesToText(input: Pick<PlanInput, "events" | "series" | "horizon">): string {
  return projectsWithClasses(input)
    .map((name) => {
      const s = input.series.find((x) => x.project === name);
      const lines = [name];
      const mine = input.events.filter((x) => x.project === name);
      // a category shared by all of the project's events is said once
      const shared = mine.length > 0 && mine.every((e) => (e.category ?? "") === (mine[0].category ?? "")) ? mine[0].category ?? "" : null;
      if (shared) lines.push(`  category: ${shared}`);
      for (const e of mine) {
        const when = e.date ?? (e.weekdays ?? []).map((d) => WEEKDAY_SHORT[d]).join(", ");
        const opts: string[] = [];
        if (e.date === undefined && ((e.from && e.from !== input.horizon.start) || (e.to && e.to !== input.horizon.end))) opts.push(`${e.from ?? input.horizon.start}..${e.to ?? input.horizon.end}`);
        if (e.place) opts.push(`at ${e.place}`);
        if (e.before) opts.push(`before ${minutesText(e.before)}`);
        if (e.after) opts.push(`after ${minutesText(e.after)}`);
        if (e.flex) opts.push(flexText(e.flex));
        if (e.follows) opts.push(followsText(e.follows));
        if (e.prefersAfter) opts.push(`prefer after ${e.prefersAfter}`);
        if (shared === null && e.category) opts.push(`category ${e.category}`);
        for (const g of e.generates ?? []) opts.push(`makes ${genToText(g)}`);
        lines.push(`  ${when} ${e.follows?.only ? followerLength(e) : timesText(e)}${e.kind ? ` ${e.kind}` : ""}${e.title !== name ? ` "${e.title}"` : ""}${opts.map((o) => `, ${o}`).join("")}`);
      }
      if (s?.place) lines.push(`  at: ${s.place}`);
      if (s?.byPosition?.length) lines.push(`  kinds by week: ${s.byPosition.join(", ")}`);
      if (s?.generatedNames) lines.push(`  names: ${s.generatedNames}`);
      for (const c of s?.changes ?? []) lines.push(`  from ${c.from}${c.to ? `..${c.to}` : ""}: ${c.weekday !== undefined ? `${WEEKDAY_SHORT[c.weekday]} ` : ""}${c.kind}`);
      const kinds = [...new Set((s?.rules ?? []).map((r) => r.kind ?? ""))];
      for (const k of kinds) lines.push(`  ${k || "each"}: ${(s?.rules ?? []).filter((r) => (r.kind ?? "") === k).map((r) => genToText(r.generates)).join("; ")}`);
      if (s?.sequence?.length) lines.push(`  sequence: ${s.sequence.map((x) => [x.kind, x.topic].filter(Boolean).join(" ") || "-").join(", ")}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

/**
 * Parses blocks into the events of those projects and their series. Events
 * keep their ids when the project, days and time match; series keep theirs
 * by project.
 */
export function parseSeriesText(
  text: string,
  existing: Pick<PlanInput, "events" | "series" | "horizon">,
  newId: () => string,
): ParseResult<{ projects: string[]; events: CalendarEvent[]; series: Series[] }> {
  const errors: string[] = [];
  const projects: string[] = [];
  const events: CalendarEvent[] = [];
  const series: Series[] = [];
  let cur: Series | null = null;
  let name = "";
  let blockCategory = "";
  const kindsSeen = new Set<string>();
  const seqRaw: { line: number; text: string }[] = [];
  const close = () => {
    if (!cur) return;
    const s = cur;
    // sequence items read kinds known in this block
    const last = seqRaw.pop();
    if (last) {
      s.sequence = last.text
        .split(/\s*,\s*/)
        .filter(Boolean)
        .map((item) => {
          if (item === "-") return {};
          const [first, ...rest] = item.split(/\s+/);
          return kindsSeen.has(first.toLowerCase()) ? { kind: first.toLowerCase(), ...(rest.length && { topic: rest.join(" ") }) } : { topic: item };
        });
    }
    const meaningful = s.byPosition?.length || s.changes?.length || s.rules.length || s.sequence?.length || s.generatedNames || s.place;
    if (meaningful) series.push(s);
    cur = null;
    kindsSeen.clear();
  };
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const at = `Line ${i + 1}`;
    if (!/^\s/.test(line)) {
      close();
      name = line.trim();
      if (projects.includes(name)) return void errors.push(`${at}: ${name} appears twice.`);
      projects.push(name);
      blockCategory = "";
      cur = { id: existing.series.find((x) => x.project === name)?.id ?? newId(), project: name, rules: [] };
      return;
    }
    if (!cur) return void errors.push(`${at}: start with a project name (not indented).`);
    const t = line.trim();
    const s: Series = cur;
    let m = t.match(/^at:\s*(.+)$/i);
    if (m) {
      s.place = m[1].trim();
      return;
    }
    m = t.match(/^names:\s*(date|weekdates|week|none)$/i);
    if (m) {
      s.generatedNames = m[1].toLowerCase() as "date" | "week" | "weekdates" | "none";
      return;
    }
    m = t.match(/^kinds by (?:week|position):\s*(.+)$/i);
    if (m) {
      s.byPosition = m[1].split(/\s*,\s*/).map((x) => x.toLowerCase()).filter(Boolean);
      s.byPosition.forEach((k) => kindsSeen.add(k));
      return;
    }
    m = t.match(/^from (\d{4}-\d{2}-\d{2})(?:\s*\.\.\s*(\d{4}-\d{2}-\d{2}))?:\s*(?:(\S+)\s+)?(\S+)$/i);
    if (m) {
      const wd = m[3] ? parseWeekdays(m[3]) : null;
      if (m[3] && (!wd || wd.length !== 1)) return void errors.push(`${at}: "${m[3]}" should be one weekday.`);
      (s.changes ??= []).push({ from: m[1], ...(m[2] && { to: m[2] }), ...(wd && { weekday: wd[0] }), kind: m[4].toLowerCase() });
      kindsSeen.add(m[4].toLowerCase());
      return;
    }
    m = t.match(/^sequence:\s*(.+)$/i);
    if (m) return void seqRaw.push({ line: i + 1, text: m[1] });
    // a class line: days, a time range, an optional kind / "title", options
    m = t.match(/^(.+?)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2}(?:\+\d+)?)(.*)$/);
    // a routine that follows others gives its length instead: "daily 20m "Shower", follows bike"
    let lengthOnly = false;
    if (!m && /,\s*follows\s/i.test(t)) {
      const lf = t.match(/^(.+?)\s+(\d+(?:[.,]\d+)?\s*(?:h|m|min)\S*)(.*)$/i);
      const h = lf ? parseHours(lf[2]) : null;
      if (lf && h !== null) {
        const r = lengthAsRange(Math.max(5, Math.round(h * 60)));
        m = [lf[0], lf[1], r.start, r.end, lf[3]] as unknown as RegExpMatchArray;
        lengthOnly = true;
      }
    }
    if (m) {
      const days = /^\d{4}-\d{2}-\d{2}$/.test(m[1]) ? null : parseWeekdays(m[1]);
      if (!days && !/^\d{4}-\d{2}-\d{2}$/.test(m[1])) return void errors.push(`${at}: "${m[1]}" should be days (Tue, Fri) or a date.`);
      const [head, ...opts] = m[4].split(/\s*,\s*/);
      const titleM = head.match(/"([^"]+)"/);
      const kind = head.replace(/"[^"]*"/, "").trim().toLowerCase() || undefined;
      if (kind) kindsSeen.add(kind);
      const e: CalendarEvent = {
        id: "",
        title: titleM ? titleM[1] : name,
        category: blockCategory,
        project: name,
        start: pad(m[2]),
        end: pad(m[3].split("+")[0]),
        ...(Number(m[3].split("+")[1]) > 0 && { endDay: Number(m[3].split("+")[1]) }),
        ...(days ? { weekdays: days } : { date: m[1] }),
        ...(kind && { kind }),
      };
      for (const o of opts.filter(Boolean)) {
        const r = o.match(/^(\d{4}-\d{2}-\d{2})\s*\.\.\s*(\d{4}-\d{2}-\d{2})$/);
        if (r) [e.from, e.to] = [r[1], r[2]];
        else if (/^(?:at|room|in)\s+/i.test(o)) e.place = o.replace(/^(?:at|room|in)\s+/i, "").trim();
        else if (/^category\s+/i.test(o)) e.category = o.replace(/^category\s+/i, "").trim();
        else if (/^makes\s+/i.test(o)) {
          const g = parseGen(o.replace(/^makes\s+/i, ""));
          if (typeof g === "string") return void errors.push(`${at}: ${g}`);
          (e.generates ??= []).push(g);
        }
        else if (/^follows\s/i.test(o)) {
          const fw = parseFollows(o);
          if (typeof fw === "string" || !fw) return void errors.push(`${at}: ${fw ?? `can't read "${o}"`}`);
          e.follows = lengthOnly ? { ...fw, only: true } : fw;
        } else if (/^prefers?\s+after\s+/i.test(o)) {
          e.prefersAfter = o.replace(/^prefers?\s+after\s+/i, "").trim();
        } else if (/^flex(?:ible)?(\s|$)/i.test(o)) {
          const f = parseFlex(o.replace(/^flex(?:ible)?/i, ""));
          if (typeof f === "string") return void errors.push(`${at}: ${f}`);
          e.flex = f;
        } else if (/^(before|after)\s+\S+$/i.test(o)) {
          const [k, v] = o.split(/\s+/);
          const h = parseHours(v);
          if (h === null) return void errors.push(`${at}: can't read "${v}" as minutes.`);
          e[k.toLowerCase() as "before" | "after"] = Math.round(h * 60);
        } else return void errors.push(`${at}: unknown option "${o}" (a date range, at <place>, before 15m, after 15m, flex -30m +3h, follows bike, prefer after class).`);
      }
      const wrong = e.endDay ? timesProblem({ ...e, ...(!days && { date: m[1] }) }) : null;
      if (wrong) return void errors.push(`${at}: ${wrong}`);
      const prev = existing.events.find((x) => x.project === name && x.start === e.start && JSON.stringify(x.weekdays ?? x.date) === JSON.stringify(e.weekdays ?? e.date) && !events.some((y) => y.id === x.id));
      e.id = prev?.id ?? newId();
      events.push(e);
      return;
    }
    m = t.match(/^category:\s*(.*)$/i);
    if (m) {
      blockCategory = m[1].trim();
      for (const e of events) if (e.project === name && !e.category) e.category = blockCategory;
      return;
    }
    // a rule line: "<kind>: gen; gen" or "each: …"
    m = t.match(/^([^:]+):\s*(.+)$/);
    if (m) {
      const k = m[1].trim().toLowerCase();
      const kind = /^(each|every|every class|every time|any|all)$/.test(k) ? undefined : k;
      if (kind) kindsSeen.add(kind);
      for (const part of m[2].split(/\s*;\s*/).filter(Boolean)) {
        const g = parseGen(part);
        if (typeof g === "string") return void errors.push(`${at}: ${g}`);
        s.rules.push({ ...(kind && { kind }), generates: g });
      }
      return;
    }
    errors.push(`${at}: expected a class ("Tue 09:00-11:00 lab, at uni"), "at: uni", "kinds by week: …", "from <date>: <kind>", "<kind>: …" or "sequence: …".`);
  });
  close();
  return errors.length ? { ok: false, errors } : { ok: true, value: { projects, events, series } };
}

/** Applies parsed blocks: those projects' events and series are replaced; everything else stays. */
export function applySeries(d: PlanInput, v: { projects: string[]; events: CalendarEvent[]; series: Series[] }, all = false): void {
  const covered = (p: string | undefined) => (all ? !!p : !!p && v.projects.includes(p));
  const kept = d.events.filter((e) => !covered(e.project));
  d.events = [...kept, ...v.events];
  const ids = new Set(d.events.map((e) => e.id));
  d.eventChanges = d.eventChanges.filter((c) => ids.has(c.eventId));
  d.series = [...d.series.filter((s) => !covered(s.project)), ...v.series];
}

export type { Horizon };
