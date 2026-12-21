import { categoryColor } from "./categories";
import type { ColorRule, PlanInput } from "./schema";
import { keepIds, keyOf } from "./text-ids";
import type { ParseResult } from "./text-format";

/**
 * Colour rules (DESIGN §3.11): "exams are red". A rule colours what it matches
 * and tints the days it is on. Display only; planning never reads them. The
 * first rule in the list that matches wins.
 */

export const RULE_COLORS: readonly [name: string, hex: string][] = [
  ["red", "#f87171"],
  ["orange", "#fb923c"],
  ["yellow", "#facc15"],
  ["green", "#4ade80"],
  ["teal", "#2dd4bf"],
  ["blue", "#60a5fa"],
  ["purple", "#c084fc"],
  ["pink", "#f472b6"],
  ["grey", "#94a3b8"],
];
export const colorName = (hex: string) => RULE_COLORS.find(([, h]) => h === hex.toLowerCase())?.[0] ?? hex;
export const colorHex = (name: string): string | null => {
  const t = name.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  return RULE_COLORS.find(([n]) => n === (t === "gray" ? "grey" : t))?.[1] ?? null;
};

/** An event, or a marker: its title, and the words that say what it is. */
export interface Colourable {
  title: string;
  category?: string | null;
  /** an event's kind ("lab"), a marker's ("exam") */
  kind?: string | null;
}

export function ruleMatches(r: ColorRule, x: Colourable): boolean {
  const want = r.match.trim().toLowerCase();
  if (!want) return false;
  if (r.by === "title") return x.title.toLowerCase().includes(want);
  return [x.category, x.kind].some((k) => k?.trim().toLowerCase() === want);
}

export const ruleColor = (rules: ColorRule[] | undefined, x: Colourable): string | undefined => rules?.find((r) => ruleMatches(r, x))?.color;

/** An occurrence's colour: a rule's (its event's kind counts too), else its category's. */
export function eventColor(input: Pick<PlanInput, "events" | "colorRules">, o: { eventId: string; title: string; category: string }): string {
  return (input.colorRules?.length ? ruleColor(input.colorRules, { ...o, kind: input.events.find((e) => e.id === o.eventId)?.kind }) : undefined) ?? categoryColor(o.category);
}

/** A day's colour: the first rule that matches anything on it. */
export const dayRule = (rules: ColorRule[] | undefined, items: Colourable[]): ColorRule | undefined => rules?.find((r) => items.some((x) => ruleMatches(r, x)));

/** The soft tint of a coloured day: stronger in one corner, gone before the other. */
export const dayTint = (color: string) => `linear-gradient(160deg, ${color}38 0%, ${color}14 45%, transparent 80%)`;

/** The words the plan uses, to suggest in a rule: categories, kinds, marker kinds. */
export function colourWords(events: { category: string; kind?: string }[], markers: { kind: string }[]): string[] {
  return [...new Set(["exam", ...events.flatMap((e) => [e.category, e.kind ?? ""]), ...markers.map((m) => m.kind)].map((w) => w.trim().toLowerCase()).filter(Boolean))].sort();
}

export const colorRulesToText = (rules: ColorRule[]) => rules.map((r) => `${r.by} ${r.match}: ${colorName(r.color)}`).join("\n");

/** "kind exam: red" · "title Final: #f472b6" */
export function parseColorRulesText(text: string, existing: ColorRule[], newId: () => string): ParseResult<ColorRule[]> {
  const errors: string[] = [];
  const out: ColorRule[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const m = line.trim().match(/^(kind|title)\s+(.+)\s*:\s*(\S+)$/i);
    const color = m && colorHex(m[3]);
    if (!m || !color) return void errors.push(`Line ${i + 1}: expected "kind exam: red" or "title Final: #f472b6" (colours: ${RULE_COLORS.map(([n]) => n).join(", ")}).`);
    out.push({ id: "", by: m[1].toLowerCase() as ColorRule["by"], match: m[2].trim(), color });
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: keepIds(out, existing, [(r) => keyOf(r.by, r.match.toLowerCase())], newId) };
}
