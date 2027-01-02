import { addDays, isDate, toUTC } from "./dates";
import { inZone, zoneNamed, type Wall } from "./ics-zones";

/**
 * Reading another calendar's file (.ics, RFC 5545): its text into events as the file has them, each time with its zone
 * and its rule taken apart. Nothing is decided here about the plan (ics-in.ts does). What can't be read is said in
 * `problems`, never left out quietly.
 */

export interface IcsWhen extends Wall {
  /** a date with no time */
  day?: true;
  /** the zone it is written in; null: no zone ("floating"), the clock where you are */
  zone: string | null;
}

export interface IcsRule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  count?: number;
  until?: IcsWhen;
  /** `n`: the 2nd (2) or the last (-1) of the month; 0 is every one */
  byDay: { n: number; day: number }[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  /** Monday 0 */
  weekStart: number;
}

export interface IcsEvent {
  uid: string;
  title: string;
  where?: string;
  category?: string;
  start: IcsWhen;
  /** of a timed event */
  minutes: number;
  /** of one that is whole days: how many */
  days: number;
  rule?: IcsRule;
  /** why its rule can't be followed */
  ruleProblem?: string;
  extra: IcsWhen[];
  except: IcsWhen[];
  /** it is one date of the series with this uid, changed */
  instead?: IcsWhen;
  cancelled?: true;
  /** the calendar shows you as free during it */
  free?: true;
}

export interface IcsProblem {
  /** what it is about: an event's title, or the file */
  what: string;
  why: string;
}

export interface IcsFile {
  name?: string;
  /** the one it says it is in, for every event */
  zone?: string;
  /** shed wrote it */
  byShed: boolean;
  events: IcsEvent[];
  problems: IcsProblem[];
}

interface Line {
  name: string;
  params: Record<string, string>;
  value: string;
}
interface Part {
  name: string;
  lines: Line[];
  parts: Part[];
}

/** One line: NAME;PARAM="a:b";X=y:value. */
function readLine(s: string): Line | null {
  let quoted = false;
  let colon = -1;
  const cuts: number[] = [];
  for (let i = 0; i < s.length && colon < 0; i++) {
    if (s[i] === '"') quoted = !quoted;
    else if (!quoted && s[i] === ";") cuts.push(i);
    else if (!quoted && s[i] === ":") colon = i;
  }
  if (colon < 1) return null;
  const ends = [...cuts, colon];
  const params: Record<string, string> = {};
  cuts.forEach((c, i) => {
    const p = s.slice(c + 1, ends[i + 1]);
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  });
  return { name: s.slice(0, ends[0]).toUpperCase(), params, value: s.slice(colon + 1) };
}

/** The file's components, one inside another. */
function components(text: string): Part {
  const root: Part = { name: "", lines: [], parts: [] };
  const open = [root];
  // (a long line goes on in the next, after a space or a tab)
  for (const raw of text.replace(/^\uFEFF/, "").replace(/\r\n?|\n/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    const l = raw.trim() ? readLine(raw) : null;
    if (!l) continue;
    const at = open[open.length - 1];
    if (l.name === "BEGIN") {
      const p: Part = { name: l.value.trim().toUpperCase(), lines: [], parts: [] };
      at.parts.push(p);
      open.push(p);
    } else if (l.name === "END") {
      if (open.length > 1) open.pop();
    } else at.lines.push(l);
  }
  return root;
}

/** Text as people wrote it, on one line. */
const plain = (s: string) => s.replace(/\\([nN])/g, " ").replace(/\\([\\;,:"])/g, "$1").replace(/\s+/g, " ").trim();
/** The first of a list whose own commas are escaped. */
const firstOf = (s: string) => plain(s.match(/^(?:\\.|[^,\\])*/)![0]);

const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** "P1DT2H30M" in minutes; null when it isn't a length. */
export function icsLength(s: string): number | null {
  const m = s.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const [w, d, h, min, sec] = m.slice(2).map((x) => Number(x ?? 0));
  return (m[1] === "-" ? -1 : 1) * Math.round(((w * 7 + d) * 24 + h) * 60 + min + sec / 60);
}

/** Reads the text of a calendar file. Throws when it isn't one. */
export function readIcs(text: string): IcsFile {
  if (/^PK\u0003/.test(text)) throw new Error("This is a zip file. Take the .ics out of it first (Google Calendar packs one for each calendar).");
  const calendars = components(text).parts.filter((p) => p.name === "VCALENDAR");
  if (!calendars.length) throw new Error("This isn't a calendar file (.ics): it has no calendar in it.");
  const problems: IcsProblem[] = [];
  const events: IcsEvent[] = [];
  const prop = (p: Part, name: string) => p.lines.find((l) => l.name === name);
  const unknown = new Map<string, number>();
  const others = new Map<string, number>();

  for (const cal of calendars) {
    // a zone of the file's own may say which real one it is
    const own = new Map<string, string>();
    for (const z of cal.parts) {
      if (z.name !== "VTIMEZONE") continue;
      const [id, real] = [prop(z, "TZID")?.value, prop(z, "X-LIC-LOCATION")?.value];
      const known = real && zoneNamed(real);
      if (id && known) own.set(id, known);
    }
    const when = (value: string, params: Record<string, string>): IcsWhen | null => {
      const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
      const date = m ? `${m[1]}-${m[2]}-${m[3]}` : "";
      if (!m || !isDate(date)) return null;
      if (m[4] === undefined) return { date, minute: 0, day: true, zone: null };
      const minute = Number(m[4]) * 60 + Number(m[5]);
      if (Number(m[4]) > 24 || Number(m[5]) > 59 || minute > 24 * 60) return null;
      const at = minute === 24 * 60 ? { date: addDays(date, 1), minute: 0 } : { date, minute };
      if (m[7]) return { ...at, zone: "UTC" };
      if (!params.TZID) return { ...at, zone: null };
      const zone = zoneNamed(params.TZID) ?? own.get(params.TZID) ?? null;
      if (!zone) unknown.set(params.TZID, (unknown.get(params.TZID) ?? 0) + 1);
      return { ...at, zone };
    };
    for (const p of cal.parts) {
      if (p.name !== "VEVENT") {
        if (p.name !== "VTIMEZONE") others.set(p.name, (others.get(p.name) ?? 0) + 1);
        continue;
      }
      const title = plain(prop(p, "SUMMARY")?.value ?? "") || "(no title)";
      const ds = prop(p, "DTSTART");
      const start = ds && when(ds.value, ds.params);
      if (!start) {
        problems.push({ what: title, why: ds ? `its start can't be read ("${ds.value}")` : "it has no start" });
        continue;
      }
      const list = (name: string) => p.lines.filter((l) => l.name === name).flatMap((l) => l.value.split(",").flatMap((v) => when(v.split("/")[0], l.params) ?? []));
      const de = prop(p, "DTEND");
      const end = de && when(de.value, de.params);
      const long = prop(p, "DURATION") ? icsLength(prop(p, "DURATION")!.value) : null;
      if ((de && !end) || (prop(p, "DURATION") && long === null)) {
        problems.push({ what: title, why: "its end can't be read" });
        continue;
      }
      const between = end ? minutesBetween(start, end) : null;
      const minutes = start.day ? 0 : (between ?? long ?? 0);
      const days = start.day ? Math.max(1, end ? Math.round((between ?? 0) / 1440) : Math.round((long ?? 1440) / 1440)) : 0;
      if (minutes < 0) {
        problems.push({ what: title, why: "it ends before it starts" });
        continue;
      }
      const rules = p.lines.filter((l) => l.name === "RRULE");
      const rule = rules.length === 1 ? readRule(rules[0].value, (v) => when(v, {})) : undefined;
      const re = prop(p, "RECURRENCE-ID");
      const instead = re && when(re.value, re.params);
      if (re && !instead) {
        problems.push({ what: title, why: `one changed date of it can't be read ("${re.value}")` });
        continue;
      }
      if (re?.params.RANGE) problems.push({ what: title, why: "it changes every date from one on; only that date was read as changed" });
      const where = plain(prop(p, "LOCATION")?.value ?? "");
      const category = firstOf(prop(p, "CATEGORIES")?.value ?? "");
      events.push({
        uid: prop(p, "UID")?.value.trim() || `${title}|${ds!.value}`,
        title,
        ...(where && { where }),
        ...(category && { category }),
        start,
        minutes,
        days,
        ...(typeof rule === "object" && { rule }),
        ...((typeof rule === "string" || rules.length > 1) && { ruleProblem: typeof rule === "string" ? rule : "it has several rules" }),
        extra: list("RDATE"),
        except: list("EXDATE"),
        ...(instead && { instead }),
        ...(prop(p, "STATUS")?.value.trim().toUpperCase() === "CANCELLED" && { cancelled: true as const }),
        ...(prop(p, "TRANSP")?.value.trim().toUpperCase() === "TRANSPARENT" && { free: true as const }),
      });
    }
  }
  for (const [zone, n] of unknown) problems.push({ what: `Time zone "${zone}"`, why: `shed doesn't know it, so ${n === 1 ? "one time was" : `${n} times were`} read as your own` });
  const NAMES: Record<string, [string, string]> = { VTODO: ["to-do", "to-dos"], VJOURNAL: ["journal entry", "journal entries"], VFREEBUSY: ["free or busy time", "free or busy times"] };
  for (const [name, n] of others) problems.push({ what: `${n} ${(NAMES[name] ?? [name, name])[n === 1 ? 0 : 1]}`, why: "only events are read" });
  return {
    ...(calendars[0] && prop(calendars[0], "X-WR-CALNAME") && { name: plain(prop(calendars[0], "X-WR-CALNAME")!.value) }),
    ...(calendars[0] && zoneNamed(prop(calendars[0], "X-WR-TIMEZONE")?.value ?? "") && { zone: zoneNamed(prop(calendars[0], "X-WR-TIMEZONE")!.value)! }),
    byShed: calendars.some((c) => /\/\/shed\/\//i.test(prop(c, "PRODID")?.value ?? "")),
    events,
    problems,
  };
}

/** Real minutes from one time to another: their zones may differ (a flight). */
function minutesBetween(a: IcsWhen, b: IcsWhen): number {
  const there = b.zone && a.zone ? inZone(b, b.zone, a.zone) : b;
  return Math.round((toUTC(there.date) - toUTC(a.date)) / 60_000) + there.minute - a.minute;
}

/** A rule taken apart, or why it can't be followed. */
function readRule(value: string, when: (v: string) => IcsWhen | null): IcsRule | string {
  const parts = new Map(value.split(";").filter(Boolean).map((p) => [p.slice(0, p.indexOf("=")).trim().toUpperCase(), p.slice(p.indexOf("=") + 1).trim().toUpperCase()] as const));
  const freq = parts.get("FREQ") ?? "";
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return `it repeats ${freq.toLowerCase() || "by a rule with no frequency"}`;
  const odd = [...parts.keys()].find((k) => !["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYSETPOS", "WKST"].includes(k));
  if (odd) return `it repeats by a rule shed doesn't follow (${odd})`;
  const nums = (k: string) => (parts.get(k) ? parts.get(k)!.split(",").map(Number) : []);
  const byDay = (parts.get("BYDAY") ?? "").split(",").filter(Boolean).map((d) => d.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/));
  const until = parts.get("UNTIL") ? when(parts.get("UNTIL")!) : undefined;
  const [interval, count] = [Number(parts.get("INTERVAL") ?? 1), parts.has("COUNT") ? Number(parts.get("COUNT")) : undefined];
  const lists = [nums("BYMONTHDAY"), nums("BYMONTH"), nums("BYSETPOS")];
  if (until === null || byDay.some((d) => !d) || !(interval >= 1) || (count !== undefined && !(count >= 1)) || lists.flat().some((n) => !Number.isInteger(n) || n === 0)) return `its rule can't be read ("${value}")`;
  const rule: IcsRule = {
    freq: freq as IcsRule["freq"],
    interval,
    ...(count !== undefined && { count }),
    ...(until && { until }),
    byDay: byDay.map((d) => ({ n: Number(d![1] ?? 0), day: DAYS.indexOf(d![2]) })),
    byMonthDay: lists[0],
    byMonth: lists[1],
    bySetPos: lists[2],
    weekStart: Math.max(0, DAYS.indexOf(parts.get("WKST") ?? "MO")),
  };
  const daily = rule.freq === "DAILY" || rule.freq === "WEEKLY";
  if ((daily && (rule.byMonthDay.length || rule.bySetPos.length || rule.byDay.some((d) => d.n))) || (rule.freq === "YEARLY" && rule.byDay.length && !rule.byMonth.length)) return `it repeats by a rule shed doesn't follow ("${value}")`;
  return rule;
}
