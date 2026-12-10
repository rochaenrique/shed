import { readDay, readMonthDay } from "./capture";
import { addDays, weekStart, type ISODate } from "./dates";
import type { TaskRow } from "./task-rows";

/**
 * Searching tasks: a small query language, the same in every task search.
 *
 *   plan essay          words, in any order, each in the name, its groups, its
 *                       project or its notes; close spellings count ("esay")
 *   "plan essay"        the exact text (also: the Exact toggle for the whole search)
 *   #RC  p:RC           in project / group RC (several: any of them)
 *   overdue             past its due date and not done (also: late, overdone)
 *   today, tomorrow, mon, dec 9, 2026-12-09, this week, next week, last week,
 *   this weekend, this month, next month, next 7 days
 *                       due then, or planned then
 *   due <when>          only the due date; "due" alone: has one; "no due": none
 *   planned <when>      only the plan (its next block)
 *   by <when>           due on or before
 *   open, done, inbox, backlog, dropped, short (behind), pick (time to pick),
 *   essential, repeat (made again each time), big3, reminder (also: reminders, recordatorio)
 *   <1h  >=2h  left<30m hours still needed
 *   -word  -#RC  -done  leave out what matches
 *   is:done  due:fri    the same with a prefix
 *
 * Spanish works for the common ones (hoy, mañana, semana que viene, atrasado,
 * hecho). A word that is also a filter ("today") is searched as text when quoted.
 */

export type SearchMode = "words" | "exact";

export interface QueryChip {
  label: string;
  neg?: boolean;
  /** text, not a filter */
  text?: boolean;
}

export interface ParsedQuery {
  test: (r: TaskRow) => boolean;
  /** how it was read, to show under the search box */
  chips: QueryChip[];
  /** it says which tasks by state (done, dropped…): a list's own "open only" should step aside */
  status: boolean;
}

type Pred = (r: TaskRow) => boolean;

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Edit distance, stopping early past `max`. */
function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** A word typed close to one in the text: the start of it, with a typo or two in longer words. */
export function near(q: string, word: string): boolean {
  if (q.length < 4) return false;
  const max = q.length >= 7 ? 2 : 1;
  for (const L of [q.length - 1, q.length, q.length + 1]) if (L > 0 && L <= word.length && lev(q, word.slice(0, L), max) <= max) return true;
  return false;
}

interface Hay {
  text: string;
  /** with spaces and marks taken out: "mar21" finds "MAR2-1" */
  compact: string;
  words: string[];
}
const hay = (s: string): Hay => {
  const text = fold(s);
  return { text, compact: text.replace(/[^a-z0-9]/g, ""), words: text.split(/[^a-z0-9]+/).filter(Boolean) };
};
const hays = new WeakMap<TaskRow, Hay>();
const hayOf = (r: TaskRow): Hay => {
  let h = hays.get(r);
  if (!h) hays.set(r, (h = hay([r.w.name, ...(r.path ?? []), r.project?.name ?? "", r.w.notes ?? ""].join(" \u0001 "))));
  return h;
};

function wordIn(q: string, h: Hay): boolean {
  if (h.text.includes(q)) return true;
  const c = q.replace(/[^a-z0-9]/g, "");
  if (c.length >= 3 && h.compact.includes(c)) return true;
  return h.words.some((w) => near(q, w));
}

/** In a project or group whose name starts with (or nearly) what's after "#". */
function inGroup(r: TaskRow, q: string): boolean {
  const names = [r.project?.name ?? "", ...(r.path ?? [])].filter(Boolean).map(fold);
  const c = q.replace(/[^a-z0-9]/g, "");
  return names.some((n) => {
    const nc = n.replace(/[^a-z0-9]/g, "");
    return n.startsWith(q) || (c.length > 0 && nc.startsWith(c)) || n.split(/[^a-z0-9]+/).some((w) => w.startsWith(q) || near(q, w));
  });
}

const live = (r: TaskRow) => !r.done && r.status === "next";

const KEYWORDS: Record<string, { label: string; test: (r: TaskRow, today: ISODate) => boolean; status?: boolean }> = {
  overdue: { label: "overdue", test: (r, t) => live(r) && r.deadline !== null && r.deadline < t, status: true },
  open: { label: "open", test: live, status: true },
  done: { label: "done", test: (r) => r.done, status: true },
  inbox: { label: "inbox", test: (r) => !r.done && r.status === "inbox", status: true },
  backlog: { label: "backlog", test: (r) => !r.done && r.status === "backlog", status: true },
  dropped: { label: "dropped", test: (r) => !r.done && r.status === "dropped", status: true },
  short: { label: "short", test: (r) => r.shortfall >= 0.25 },
  pick: { label: "time to pick", test: (r) => !r.done && r.toPick },
  essential: { label: "essential", test: (r) => !!r.w.essential },
  repeat: { label: "made again each time", test: (r) => r.w.id.includes("@") },
  big3: { label: "Big 3", test: (r, t) => r.w.today === t },
  reminder: { label: "reminders", test: (r) => !!r.w.reminder },
};
const ALIASES: Record<string, string> = {
  reminder: "reminder", reminders: "reminder", recordatorio: "reminder", recordatorios: "reminder",
  overdue: "overdue", overdone: "overdue", late: "overdue", atrasado: "overdue", atrasada: "overdue", vencido: "overdue", vencida: "overdue", vencidos: "overdue", atrasados: "overdue",
  open: "open", pending: "open", todo: "open", abierto: "open", pendiente: "open", pendientes: "open",
  done: "done", finished: "done", completed: "done", hecho: "done", hecha: "done", hechos: "done", terminado: "done",
  inbox: "inbox", backlog: "backlog", someday: "backlog", dropped: "dropped", cancelled: "dropped",
  short: "short", behind: "short",
  pick: "pick", essential: "essential", esencial: "essential",
  repeat: "repeat", repeats: "repeat", repeating: "repeat", recurring: "repeat", "↻": "repeat",
  big3: "big3",
};

interface Tok {
  neg: boolean;
  quoted: boolean;
  raw: string;
  /** folded */
  k: string;
}

function tokenize(q: string): Tok[] {
  const out: Tok[] = [];
  for (const m of q.matchAll(/(-?)(?:"([^"]*)"?|(\S+))/g)) {
    const quoted = m[2] !== undefined;
    const raw = quoted ? m[2] : m[3];
    if (!raw) continue;
    out.push({ neg: m[1] === "-", quoted, raw, k: fold(raw) });
  }
  return out;
}

type Range = { from: ISODate; to: ISODate; label: string };

const WEEK_WORDS: Record<string, number> = { "this week": 0, "esta semana": 0, "next week": 1, "proxima semana": 1, "semana que viene": 1, "la semana que viene": 1, "last week": -1, "semana pasada": -1, "la semana pasada": -1 };

/** A time span at tokens[i..]: how many tokens it takes, or null. */
function readRange(t: Tok[], i: number, today: ISODate): [Range, number] | null {
  const at = (n: number) => (t[i + n] && !t[i + n].quoted && !t[i + n].neg ? t[i + n].k : null);
  const two = at(0) && at(1) ? `${at(0)} ${at(1)}` : null;
  const three = two && at(2) ? `${two} ${at(2)}` : null;
  const four = three && at(3) ? `${three} ${at(3)}` : null;
  for (const [phrase, n] of [[four, 4], [three, 3], [two, 2]] as const) {
    if (phrase && phrase in WEEK_WORDS) {
      const from = addDays(weekStart(today), 7 * WEEK_WORDS[phrase]);
      return [{ from, to: addDays(from, 6), label: phrase }, n];
    }
  }
  if (two === "this weekend" || two === "este finde" || at(0) === "weekend" || at(0) === "finde") {
    const from = addDays(weekStart(today), 5);
    return [{ from, to: addDays(from, 1), label: "this weekend" }, two === "this weekend" || two === "este finde" ? 2 : 1];
  }
  if (two === "this month" || two === "next month" || two === "este mes") {
    const [y, m] = today.split("-").map(Number);
    const k = two === "next month" ? 1 : 0;
    const first = new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 10);
    const last = new Date(Date.UTC(y, m + k, 0)).toISOString().slice(0, 10);
    return [{ from: first, to: last, label: two }, 2];
  }
  const nd = three?.match(/^next (\d{1,3}) days?$/);
  if (nd) return [{ from: today, to: addDays(today, Number(nd[1]) - 1), label: three! }, 3];
  if (at(0) === "yesterday" || at(0) === "ayer") return [{ from: addDays(today, -1), to: addDays(today, -1), label: "yesterday" }, 1];
  const md = at(0) && at(1) ? readMonthDay(t[i].raw, t[i + 1].raw, today) : null;
  if (md) return [{ from: md, to: md, label: `${t[i].raw} ${t[i + 1].raw}` }, 2];
  const d = at(0) ? readDay(t[i].raw, today) : null;
  if (d) return [{ from: d, to: d, label: t[i].raw.toLowerCase() }, 1];
  return null;
}

const hoursOf = (s: string) => {
  const m = s.match(/^(\d+(?:\.\d+)?)(h|m|min)?$/);
  return m ? Number(m[1]) / (m[2] && m[2] !== "h" ? 60 : 1) : null;
};

const cache = new Map<string, ParsedQuery>();

export function parseQuery(q: string, today: ISODate, mode: SearchMode = "words"): ParsedQuery {
  const key = `${mode}|${today}|${q}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t = tokenize(q);
  const filters: Pred[] = [];
  const groups: { q: string; label: string; neg: boolean }[] = [];
  const chips: QueryChip[] = [];
  const free: Tok[] = [];
  let status = false;
  const add = (p: Pred, label: string, neg: boolean) => {
    filters.push(neg ? (r) => !p(r) : p);
    chips.push({ label, neg });
  };

  for (let i = 0; i < t.length; i++) {
    const tok = t[i];
    if (tok.quoted) {
      free.push(tok);
      continue;
    }
    let k = tok.k;
    // prefixed forms: is:done, due:fri, p:RC, project:RC, left<2h
    const pre = k.match(/^(is|due|p|project|in|planned|by):(.+)$/);
    if (pre) {
      if (pre[1] === "p" || pre[1] === "project" || pre[1] === "in") {
        groups.push({ q: pre[2], label: tok.raw.slice(tok.raw.indexOf(":") + 1), neg: tok.neg });
        continue;
      }
      if (pre[1] !== "is") {
        // "due:fri" reads as "due fri"
        t.splice(i + 1, 0, { ...tok, neg: false, raw: tok.raw.slice(tok.raw.indexOf(":") + 1), k: pre[2] });
        k = pre[1];
      } else k = pre[2];
    }
    if (k.startsWith("#") && k.length > 1) {
      groups.push({ q: k.slice(1), label: tok.raw.slice(1), neg: tok.neg });
      continue;
    }
    const cmp = k.match(/^(?:left)?(<=|>=|<|>)(.+)$/);
    if (cmp && hoursOf(cmp[2]) !== null) {
      const h = hoursOf(cmp[2])!;
      const ok = (x: number) => (cmp[1] === "<" ? x < h - 1e-9 : cmp[1] === "<=" ? x <= h + 1e-9 : cmp[1] === ">" ? x > h + 1e-9 : x >= h - 1e-9);
      add((r) => r.left !== null && ok(r.left), `${cmp[1]} ${cmp[2]} left`, tok.neg);
      continue;
    }
    const kw = ALIASES[k] ?? (k === "big" && t[i + 1]?.k === "3" ? "big3" : k === "to" && t[i + 1]?.k === "pick" ? "pick" : undefined);
    if (kw) {
      if ((k === "big" || k === "to") && kw !== k) i++;
      const K = KEYWORDS[kw];
      add((r) => K.test(r, today), K.label, tok.neg);
      status ||= !!K.status;
      continue;
    }
    if (k === "no" && (t[i + 1]?.k === "due" || t[i + 1]?.k === "deadline")) {
      add((r) => r.deadline === null, "no due date", tok.neg);
      i++;
      continue;
    }
    if (k === "nodue") {
      add((r) => r.deadline === null, "no due date", tok.neg);
      continue;
    }
    // "due …", "planned …", "by …", or a span by itself (due or planned then)
    const how = k === "due" || k === "deadline" || k === "vence" ? "due" : k === "planned" || k === "scheduled" ? "planned" : k === "by" || k === "before" ? "by" : null;
    const span = readRange(t, how ? i + 1 : i, today);
    if (span) {
      const [{ from, to, label }, n] = span;
      const due = (r: TaskRow) => r.deadline !== null && r.deadline >= from && r.deadline <= to;
      const planned = (r: TaskRow) => (r.next !== null && r.next.date >= from && r.next.date <= to) || (from <= today && today <= to && r.today > 0);
      if (how === "by") add((r) => r.deadline !== null && r.deadline <= to, `due by ${label}`, tok.neg);
      else if (how === "due") add(due, `due ${label}`, tok.neg);
      else if (how === "planned") add(planned, `planned ${label}`, tok.neg);
      else add((r) => due(r) || planned(r), `${label} (due or planned)`, tok.neg);
      i += n - (how ? 0 : 1);
      continue;
    }
    if (how === "due") {
      add((r) => r.deadline !== null, "has a due date", tok.neg);
      continue;
    }
    free.push(tok);
  }

  if (groups.length) {
    const yes = groups.filter((g) => !g.neg);
    const no = groups.filter((g) => g.neg);
    if (yes.length) filters.push((r) => yes.some((g) => inGroup(r, fold(g.q))));
    for (const g of no) filters.push((r) => !inGroup(r, fold(g.q)));
    for (const g of groups) chips.push({ label: `#${g.label}`, neg: g.neg });
  }

  // the text: words in any order (close spellings count), or the exact text
  const pos = free.filter((x) => !x.neg);
  const negs = free.filter((x) => x.neg);
  const text: Pred[] = [];
  if (mode === "exact" && pos.some((x) => !x.quoted)) {
    const phrase = fold(pos.map((x) => x.raw).join(" "));
    text.push((r) => hayOf(r).text.includes(phrase));
  } else for (const x of pos) text.push(x.quoted ? (r) => hayOf(r).text.includes(x.k) : (r) => wordIn(x.k, hayOf(r)));
  for (const x of negs) text.push((r) => !(x.quoted ? hayOf(r).text.includes(x.k) : hayOf(r).text.includes(x.k)));
  for (const x of free) chips.push({ label: x.quoted ? `"${x.raw}"` : x.raw, neg: x.neg, text: true });

  const all = [...filters, ...text];
  const parsed: ParsedQuery = { test: (r) => all.every((p) => p(r)), chips, status };
  if (cache.size > 200) cache.clear();
  cache.set(key, parsed);
  return parsed;
}
