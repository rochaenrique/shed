import { score } from "@/core/palette";
import type { ISODate } from "@/core/dates";
import { matchesFind } from "./find";
import { changesShown, daysOffShown, keptShown, roomsShown, stagesShown, whereShown } from "./insights";
import type { MoreSection } from "./insights-more";
import type { Insights } from "@/core/insights";
import { REVIEW_SECTIONS, type ReviewSection } from "./review-sections";

/**
 * Finding in Review (user, 31 Dec 2026), as in Settings: a section by its name or its words, and a task, project or event
 * in any section, its row open. A section found itself shows all it has; one with only something in it, only that.
 */

/** Something with a name; with an id, a task, which its project finds too. */
export interface Named {
  workId?: string;
  name: string;
}
/** A row of a section: its own name when it has one to look for, and the tasks behind it. */
export interface FindRow {
  id: string;
  name?: string;
  behind?: Named[];
}
export type ReviewIndex = Partial<Record<ReviewSection, FindRow[]>>;

/** The tables' rows, under the ids they are drawn with. A row that is only a date has no name here: "mar" is no search for March. */
export function insightRows({ x, more, weeks, today }: { x: Insights; more: MoreSection[]; weeks: MoreSection[]; today: ISODate }): ReviewIndex {
  const w = whereShown(x, today);
  const k = keptShown(x);
  const c = changesShown(x);
  const st = stagesShown(x, today);
  const rooms = roomsShown(x, today);
  const out: ReviewIndex = {
    // not "All logged time": each of its tasks is in its project's row
    where: !w
      ? []
      : [
          ...(w.logged > 0 ? [...w.rows.map((r) => ({ id: `where:${r.id}`, name: r.name, behind: r.tasks })), { id: "where:outside", behind: w.outside.tasks }] : []),
          ...(w.byPeriod ? w.periods.map((p) => ({ id: `day:${p.from}`, behind: p.tasks })) : []),
          ...w.events.map((e) => ({ id: `event:${e.category}`, name: e.category, behind: e.titles.map((t) => ({ name: t.title })) })),
        ],
    kept: [
      ...k.kinds.map((d) => ({ id: `kept:${d.kind}`, name: d.name, behind: d.tasks })),
      ...k.periods.map((p) => ({ id: `keptday:${p.key}`, behind: p.tasks })),
      ...c.replans.map((r) => ({ id: `replan:${r.id}`, behind: r.tasks })),
      ...(c.since ? [{ id: "replan:since", behind: c.since.tasks }] : []),
    ],
    stages: !st
      ? []
      : [
          ...st.stages.flatMap((g) => g.steps.map((t) => ({ id: `step:${t.key}`, name: t.name, behind: t.parts }))),
          ...(st.bottleneck ? [{ id: "stage:bottleneck", behind: st.bottleneck.tasks }] : []),
        ],
    free: !rooms ? [] : [...rooms.rooms.map((d) => ({ id: d.id, name: d.exam, behind: d.tasks })), ...(rooms.short ? [{ id: "room:short", behind: rooms.short.tasks }] : [])],
    off: (daysOffShown(x) ?? []).map((o) => ({ id: `off:${o.key}`, name: o.name, behind: o.misses })),
    give: (x.gives?.rows ?? []).map((r) => ({ id: `give:${r.eventId}`, name: r.title })),
  };
  for (const m of more)
    out[m.part] = [...m.tables, ...(weeks.find((w) => w.part === m.part)?.tables ?? [])].flatMap((t) => t.rows.map((r) => ({ id: r.id, name: m.part === "ahead" ? undefined : r.name, behind: r.behind.filter((b) => b.workId) })));
  return out;
}

/** Rows that are one thing each. */
export const plainRows = (part: ReviewSection, items: { id: string; name: string; task?: boolean }[]): FindRow[] => items.map((i) => ({ id: `${part}:${i.id}`, behind: [{ workId: i.task ? i.id : undefined, name: i.name }] }));

export interface ReviewFound {
  /** how a section was found: itself by its name or its words, or only rows in it; undefined: it leaves the screen */
  part: (id: string) => "name" | "words" | "rows" | undefined;
  /** how a row was: by its own name, or something behind it */
  row: (id: string) => { own: boolean; behind: boolean } | undefined;
  /** a name drawn anywhere matches */
  hit: (x: Named) => boolean;
  /** nothing at all did */
  nothing: boolean;
}

/** What a search leaves of Review; null: nothing is searched. `projectOf`: a task's project, which finds it too. */
export function reviewFound(query: string, index: ReviewIndex, projectOf: (x: Required<Named>) => string | undefined): ReviewFound | null {
  const q = query.trim();
  if (!q) return null;
  const seen = new Map<string, boolean>();
  const hit = (x: Named) => {
    const key = `${x.workId ?? ""}|${x.name}`;
    let is = seen.get(key);
    if (is === undefined) seen.set(key, (is = matchesFind(q, x.name, x.workId && projectOf({ workId: x.workId, name: x.name }))));
    return is;
  };
  const rows = new Map<string, { own: boolean; behind: boolean }>();
  const parts = new Map<string, "name" | "words" | "rows">();
  const there = REVIEW_SECTIONS.filter(([id]) => index[id]);
  for (const [id, name, words] of there) {
    for (const r of index[id]!) {
      const f = { own: !!r.name && hit({ name: r.name }), behind: !!r.behind?.some(hit) };
      if (f.own || f.behind) rows.set(r.id, f);
      if (f.own || f.behind) parts.set(id, "rows");
    }
    if (matchesFind(q, name)) parts.set(id, "name");
    else if (score(q, name, words) >= 50) parts.set(id, "words");
  }
  // a close spelling only when there is nothing else
  if (!parts.size) for (const [id, name, words] of there) if (score(q, name, words) > 0) parts.set(id, "words");
  return { part: (id) => parts.get(id), row: (id) => rows.get(id), hit, nothing: !parts.size };
}
