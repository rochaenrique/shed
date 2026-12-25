import { windowToText, type Generator } from "@/core/generate";
import type { PlanInput, Series } from "@/core/schema";
import { uid } from "./ids";

/** A project's recurring setup (TODO C): the category of its times, the kinds by week, and rules for what each occurrence generates. */

/** A rule's window as one choice; anything else keeps its own text as "custom". */
const WINDOWS: { key: string; label: string; set: Pick<Generator, "from" | "to" | "until"> }[] = [
  { key: "before1", label: "the day before", set: { from: -1, to: -1, until: undefined } },
  { key: "before3", label: "within 3 days before", set: { from: -3, to: -1, until: undefined } },
  { key: "same", label: "the same day", set: { from: 0, to: 0, until: undefined } },
  { key: "after1", label: "the day after", set: { from: 1, to: 1, until: undefined } },
  { key: "after2", label: "within 2 days after", set: { from: 0, to: 2, until: undefined } },
  { key: "after7", label: "within a week after", set: { from: 0, to: 7, until: undefined } },
  { key: "untilSame", label: "until the next of this kind", set: { from: 0, to: 7, until: { kind: "*" } } },
  { key: "untilAny", label: "until the next one", set: { from: 0, to: 7, until: {} } },
  { key: "dueSame", label: "after, due at the next of this kind", set: { from: 0, to: 7, until: { kind: "*", on: true } } },
  { key: "dueAny", label: "after, due at the next one", set: { from: 0, to: 7, until: { on: true } } },
];

function windowKey(g: Generator, kind: string | undefined): string {
  if (g.until) {
    const same = g.until.kind !== undefined && g.until.kind === kind;
    if (g.until.kind !== undefined && !same) return "custom";
    return `${g.until.on ? "due" : "until"}${same ? "Same" : "Any"}`;
  }
  return WINDOWS.find((w) => !w.set.until && w.set.from === g.from && w.set.to === g.to)?.key ?? "custom";
}

function applyWindow(g: Generator, key: string, kind: string | undefined): Generator {
  const w = WINDOWS.find((x) => x.key === key);
  if (!w) return g;
  const next: Generator = { ...g, from: w.set.from, to: w.set.to };
  delete next.until;
  if (w.set.until) {
    const k = w.set.until.kind === "*" ? kind : undefined;
    next.until = { ...(k && { kind: k }), ...(w.set.until.on && { on: true }) };
  }
  return next;
}

export type ProjectRule = Series["rules"][number];

/** A project's setup as its form shows it. */
export function projectSetup(inputs: PlanInput, project: string) {
  const series = inputs.series.find((s) => s.project === project);
  const mine = inputs.events.filter((e) => e.project === project);
  const kinds = [
    ...new Set([...(series?.byPosition ?? []), ...mine.map((e) => e.kind).filter((k): k is string => !!k), ...(series?.rules ?? []).map((r) => r.kind).filter((k): k is string => !!k)]),
  ];
  // the one all its times share, else none
  const category = mine.length && mine.every((e) => e.category === mine[0].category) ? mine[0].category : "";
  return { series, hasEvents: mine.length > 0, kinds, category };
}

/** When a rule's task can be done, as one choice (`value`) of the ones it can have. */
export function ruleWindow({ kind, generates: g }: ProjectRule): { value: string; choices: { key: string; label: string }[] } {
  const value = windowKey(g, kind);
  return {
    value,
    choices: [...(value === "custom" ? [{ key: "custom", label: g.until ? `until next ${g.until.kind}` : windowToText(g.from, g.to) }] : []), ...WINDOWS.filter((w) => kind || !w.key.endsWith("Same"))],
  };
}

/** The project's setup in the plan, made when it has none yet. */
export function seriesFor(d: PlanInput, project: string): Series {
  let s = d.series.find((x) => x.project === project);
  if (!s) {
    s = { id: uid(), project, rules: [] };
    d.series.push(s);
  }
  return s;
}
export const setCategory = (d: PlanInput, project: string, category: string) => d.events.filter((x) => x.project === project).forEach((x) => (x.category = category.trim()));
/** "theory, lab": what the 1st, 2nd… time of each week is; empty for each time's own kind. */
export function setKindsByWeek(s: Series, text: string) {
  const k = text
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (k.length) s.byPosition = k;
  else delete s.byPosition;
}
/** Which occurrences a rule is for ("" for each one); a window up to "the next of this kind" follows the kind. */
export function setRuleKind(x: ProjectRule, kind: string) {
  const was = windowKey(x.generates, x.kind);
  if (kind) x.kind = kind;
  else delete x.kind;
  x.generates = applyWindow(x.generates, was, x.kind);
}
export const setRuleWindow = (x: ProjectRule, key: string) => void (x.generates = applyWindow(x.generates, key, x.kind));
/** One length: a range it had goes. */
export function setRuleHours(x: ProjectRule, hours: number) {
  x.generates.hours = hours;
  delete x.generates.min;
  delete x.generates.max;
}
/** A new rule, for the only kind there is when there is one. */
export const addRule = (s: Series, kinds: string[]) => void s.rules.push({ ...(kinds.length === 1 && { kind: kinds[0] }), generates: { name: "review", hours: 0.5, from: 0, to: 2 } });
