import type { Schedule } from "./schedule";
import type { CalendarEvent, PlanInput, Work } from "./schema";

/**
 * Label-only edits: renaming an event or a task changes no model (the LP has no names), but a request's key
 * and the plan's text carry them, so a rename re-compiled and re-planned the whole plan on every keystroke.
 * Here the rename is recognised (`labelOnly`) and shown by patching the plan on screen (`relabel`), with no
 * compile and no solve. Both are conservative: anything that could make the name matter returns null, and the
 * caller plans as before.
 */
export type Rename = { kind: "event" | "task"; id: string; from: string; to: string };

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const lower = (s: string) => s.toLowerCase();

/**
 * The renames that turn `prev` into `next`, when that is all that changed and none of them can change
 * the plan; else null. Events: no work generated from them (it is named after the event), no series rule on their
 * project, and no routine that follows / prefers an event by a match text found in the old or the new title.
 * Tasks: only a part (not a project, which events find by name), with no parts of its own and no repeat in its line.
 */
export function labelOnly(prev: PlanInput, next: PlanInput): Rename[] | null {
  // a link to a project (project-link.ts) is display only: with it set aside, markers and reminders must be the same
  // and events differ by names alone; when only links differ, there is nothing to rename (an empty list: show the plan as it is)
  const [a, b] = [unlinked(prev), unlinked(next)];
  const out = renames(a, b);
  // the plans differ, and by their links alone
  return out ?? (same(a, b) && !same(prev, next) ? [] : null);
}

const dropLink = <T extends { projectId?: string }>(list: T[]): T[] => (list.some((x) => x.projectId !== undefined) ? list.map(({ projectId: _, ...x }) => (void _, x) as T) : list);
/** The plan without what only the screen reads: project links, colour rules, a List day's order, when a task was kept (stale.ts), exams that need no work. */
function unlinked(plan: PlanInput): PlanInput {
  const { colorRules: _, dayOrders: __, keepHours: ___, staleAfter: ____, noExamWork: _____, ...rest } = plan;
  void [_, __, ___, ____, _____];
  const q: PlanInput = plan.colorRules || plan.dayOrders || plan.keepHours || plan.staleAfter || plan.noExamWork ? rest : plan;
  const p: PlanInput = q.work.some((w) => w.kept) ? { ...q, work: q.work.map(({ kept: _k, ...w }) => (void _k, w)) } : q;
  const [events, markers, reminders] = [dropLink(p.events), dropLink(p.markers), dropLink(p.reminders)];
  return events === p.events && markers === p.markers && reminders === p.reminders ? p : { ...p, events, markers, reminders };
}

function renames(prev: PlanInput, next: PlanInput): Rename[] | null {
  for (const k of new Set([...Object.keys(next), ...Object.keys(prev)]) as Set<keyof PlanInput>) if (k !== "events" && k !== "work" && !same(prev[k], next[k])) return null;
  if (prev.events.length !== next.events.length || prev.work.length !== next.work.length) return null;
  const out: Rename[] = [];
  // an event's marker (drawn as a flag) and what it can give (Review's numbers) are display only: they change nothing the plan reads
  let displayOnly = false;
  const matchers = next.events.flatMap((e) => [e.follows?.match, e.prefersAfter]).flatMap((m) => (m?.trim() ? [lower(m.trim())] : []));
  for (let i = 0; i < next.events.length; i++) {
    const [a, b] = [prev.events[i], next.events[i]];
    if (a === b) continue;
    if (a.id !== b.id) return null;
    if (!!a.marker !== !!b.marker || !same(a.give, b.give)) displayOnly = true;
    if (a.title === b.title) {
      if (!same({ ...a, marker: undefined, give: undefined }, { ...b, marker: undefined, give: undefined })) return null;
      continue;
    }
    if (!same({ ...a, title: "", marker: undefined, give: undefined }, { ...b, title: "", marker: undefined, give: undefined })) return null;
    if (!eventRenameSafe(prev, a, b.title, matchers)) return null;
    out.push({ kind: "event", id: a.id, from: a.title, to: b.title });
  }
  for (let i = 0; i < next.work.length; i++) {
    const [a, b] = [prev.work[i], next.work[i]];
    if (a === b) continue;
    if (a.id !== b.id) return null;
    if (a.name === b.name) {
      if (!same(a, b)) return null;
      continue;
    }
    if (!same({ ...a, name: "" }, { ...b, name: "" })) return null;
    if (!taskRenameSafe(prev.work, a)) return null;
    out.push({ kind: "task", id: a.id, from: a.name, to: b.name });
  }
  return out.length || displayOnly ? out : null;
}

function eventRenameSafe(prev: PlanInput, e: CalendarEvent, to: string, matchers: string[]): boolean {
  if (!e.title.trim() || !to.trim() || e.generates?.length) return false;
  if (e.project && prev.series?.some((s) => s.rules.length)) return false;
  // another event or a one-off change under the same title: the old title in the output would be ambiguous
  if (prev.events.some((x) => x.id !== e.id && x.title === e.title) || prev.eventChanges.some((c) => c.title === e.title)) return false;
  const [from, now] = [lower(e.title), lower(to)];
  return !matchers.some((m) => from.includes(m) || now.includes(m));
}

function taskRenameSafe(work: Work[], w: Work): boolean {
  if (!w.name.trim() || !w.parent) return false;
  if (work.some((x) => x.parent === w.id)) return false;
  for (let x: Work | undefined = w; x; x = x.parent ? work.find((y) => y.id === x!.parent) : undefined) if (x.repeat) return false;
  return true;
}

/** Does any string below `v` contain `text`? */
function mentions(v: unknown, text: string): boolean {
  if (typeof v === "string") return v.includes(text);
  if (typeof v !== "object" || v === null) return false;
  if (Array.isArray(v)) return v.some((x) => mentions(x, text));
  for (const x of Object.values(v)) if (mentions(x, text)) return true;
  return false;
}

/**
 * `s` with the names changed, or null when the old name shows anywhere else in it (a warning, an explanation,
 * another task's label): that text would need the plan's own wording, so the caller plans again.
 */
export function relabel(s: Schedule, renames: Rename[]): Schedule | null {
  let cur: Schedule | null = s;
  for (const r of renames) {
    cur = cur && relabelOne(cur, r);
    if (!cur) return null;
  }
  return cur;
}

/** `v` with `f` applied to every string; the same object where nothing changed. */
function mapStrings<T>(v: T, f: (s: string) => string): T {
  if (typeof v === "string") return f(v) as T;
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) {
    const out = v.map((x) => mapStrings(x, f));
    return (out.every((x, i) => x === v[i]) ? v : out) as T;
  }
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    out[k] = mapStrings(x, f);
    if (out[k] !== x) changed = true;
  }
  return (changed ? out : v) as T;
}

function relabelOne(s: Schedule, r: Rename): Schedule | null {
  const { days, buckets, ...others } = s;
  if (r.kind === "task") {
    const mine = buckets.find((b) => b.id === r.id);
    if (!mine || mine.name !== r.from || !mine.label.endsWith(r.from)) return null;
    // the label is the name with its project in front: the plan's text (explanation, warnings) says it that way
    const [was, now] = [mine.label, mine.label.slice(0, mine.label.length - r.from.length) + r.to];
    // the old label inside another's, or the bare old name left where the label isn't (a name alone: overcommit)
    if (buckets.some((b) => b !== mine && b.label.includes(was))) return null;
    let bad = false;
    const swap = (t: string) => {
      const parts = t.split(was);
      if (parts.some((x) => x.includes(r.from))) bad = true;
      return parts.join(now);
    };
    const text = mapStrings(others, swap);
    const out = buckets.map((b) => {
      if (b === mine) return { ...b, name: r.to, label: now };
      if (mentions(b, r.from)) bad = true;
      return b;
    });
    if (bad || days.some((d) => mentions(d.events, r.from))) return null;
    return { ...s, ...text, buckets: out };
  }
  if (mentions(others, r.from)) return null;
  if (buckets.some((b) => mentions(b, r.from))) return null;
  let bad = false;
  const out = days.map((d) => {
    let changed = false;
    const events = d.events.map((o) => {
      const { title, followsTitle, stuck, ...more } = o;
      const mine = o.eventId === r.id;
      if (mentions(more, r.from)) bad = true;
      // the old title may stand only as this event's own title, or as the anchor / blocker named after it
      if (title.includes(r.from) && !(mine && title === r.from)) bad = true;
      if (!mine && title === r.from) bad = true;
      for (const t of [followsTitle, stuck]) if (t?.includes(r.from) && t !== r.from) bad = true;
      const [t, f, st] = [mine ? r.to : title, followsTitle === r.from ? r.to : followsTitle, stuck === r.from ? r.to : stuck];
      if (t === title && f === followsTitle && st === stuck) return o;
      changed = true;
      return { ...o, title: t, ...(f !== undefined && { followsTitle: f }), ...(st !== undefined && { stuck: st }) };
    });
    return changed ? { ...d, events } : d;
  });
  return bad ? null : { ...s, days: out };
}
