import { genTag, windowToText, parseWindow, type Generator } from "./generate";
import { formatHours, parseHours } from "./text-format";
import { keepIds, keyOf } from "./text-ids";

/**
 * What an event (or a project's rule) generates, as one piece of text:
 * `Pack 1h day before start`, `Review notes 30m day after end`,
 * `review 1h until next theory`, `prep 15m day before evening #SO`.
 * Shared by an event's `makes …` option and a project's rule lines, so the two
 * can't drift apart.
 *
 * The window is days around the occurrence: "day before", "same day", "within 2
 * days after", "1-3 days before", or an end at the next occurrence. A trailing
 * `start` or `end` says which edge of the event it counts from; `before start`
 * and `after end` are the same day, ahead of it or once it's over.
 */

/** "day before start" · "before start" (the same day, ahead of it) · "after end" · "within 2 days after end" · "until next theory". */
export function generatorWindowText(g: Generator): string {
  if (g.until)
    return g.until.on ? `after, due next${g.until.kind ? ` ${g.until.kind}` : ""}` : `until next${g.until.kind ? ` ${g.until.kind}` : ""}`;
  if (!g.edge) return windowToText(g.from, g.to);
  if (g.from === 0 && g.to === 0) return g.edge === "start" ? "before start" : "after end";
  return `${windowToText(g.from, g.to)} ${g.edge}`;
}

export function genToText(g: Generator): string {
  const lo = g.min ?? g.hours;
  const hi = g.max ?? g.hours;
  const time = lo === g.hours && hi === g.hours ? formatHours(g.hours) : `${formatHours(lo)}-${formatHours(hi)}`;
  return `${g.name} ${time} ${generatorWindowText(g)}${g.when ? ` ${g.when}` : ""}${(g.projects ?? []).map((p) => ` #${p}`).join("")}`;
}

export function parseGen(raw: string): Generator | string {
  let t = raw.trim();
  const tags = [...t.matchAll(/\s#(\S+)/g)].map((m) => m[1]);
  t = t.replace(/\s#\S+/g, "").trim();
  const when = t.match(/\s(morning|afternoon|evening)$/i);
  if (when) t = t.slice(0, when.index).trim();
  // a length with its unit first: "Read ch 2 1h day before" is "Read ch 2", 1h
  const m = t.match(/^(.+?)\s+(\d[\d.]*[hm][\dhm.]*(?:\s*-\s*\d[\dhm.]*)?)\s+(.+)$/i) ?? t.match(/^(.+?)\s+(\d[\dhm.]*(?:\s*-\s*\d[\dhm.]*)?)\s+(.+)$/i);
  if (!m) return `"${raw.trim()}" should look like "review 1h until next theory" or "Pack 1h day before start".`;
  const [lo, hi] = m[2].includes("-") ? m[2].split("-").map((x) => parseHours(x.trim())) : [parseHours(m[2]), parseHours(m[2])];
  if (lo === null || hi === null || lo === undefined || hi === undefined || lo > hi) return `can't read "${m[2]}" as a length.`;
  const planned = lo === hi ? lo : Math.round(((lo + hi) / 2) * 4) / 4;
  let w = m[3].trim().toLowerCase();
  const g: Generator = { name: m[1].trim(), hours: planned, from: 0, to: 7, ...(lo < planned && { min: lo }), ...(hi > planned && { max: hi }) };
  const until = w.match(/^until next(?:\s+(\S+))?$/);
  const due = w.match(/^(?:after,?\s*)?due next(?:\s+(\S+))?$/);
  if (until) g.until = { ...(until[1] && !/^(class|one|session)$/.test(until[1]) && { kind: until[1] }) };
  else if (due) g.until = { ...(due[1] && !/^(class|one|session)$/.test(due[1]) && { kind: due[1] }), on: true };
  else {
    // "day before start", "within 2 days after end", "before start" (the same day, ahead of it)
    const edge = w.match(/^(.*?)\s*\b(start|end)$/);
    if (edge) {
      g.edge = edge[2] as "start" | "end";
      w = edge[1].replace(/\s*\bthe$/, "").trim();
      if (w === "" || w === "before" || w === "after") w = "same day";
    }
    const win = parseWindow(w);
    if (!win) return `"${m[3]}" should be like "day before start", "day after end", "within 2 days after", "until next theory" or "after, due next lab".`;
    Object.assign(g, win);
  }
  if (when) g.when = when[1].toLowerCase() as Generator["when"];
  if (tags.length) g.projects = tags;
  return g;
}

/**
 * A parsed event's generators with the ids of the ones it had (found by content, like events' own ids in
 * text-ids.ts: everything, then name and window, then name, then length and window for a rename), a new one
 * getting a fresh id. Editing the text, inserting or deleting a line therefore keeps each task's logged time and pins.
 */
export function keepGenIds(parsed: Generator[], existing: Generator[] | undefined, newId: () => string): Generator[] {
  // nothing before: positions name them, as for any plan from before ids
  if (!existing?.length) return parsed;
  const old = existing.map((g, k) => ({ ...g, id: genTag(g, k) }));
  const all = (g: Generator) => keyOf(g.name, g.hours, g.min, g.max, g.from, g.to, g.edge, g.when, g.until, g.projects, g.topic);
  const keys = [all, (g: Generator) => keyOf(g.name, g.from, g.to, g.edge, g.until), (g: Generator) => keyOf(g.name), (g: Generator) => keyOf(g.hours, g.from, g.to, g.edge)];
  // a plan from before generators had ids stays as it was while a line keeps its place: its position is its name
  return keepIds(parsed.map((g) => ({ ...g, id: "" })), old, keys, () => `g${newId()}`).map(({ id, ...g }, k) => (id === String(k) ? g : { ...g, id }));
}
