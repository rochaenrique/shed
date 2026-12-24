import { isDate } from "./dates";
import type { DayKind, DaySwitch, PlanInput } from "./schema";
import { formatHours, parseHours, type ParseResult } from "./text-format";
import { keepIds, keyOf } from "./text-ids";

/**
 * The `# days` section of the plan's text (day-kind.ts): which days are List days (hours and an order) and which
 * are Timeline days (clock times).
 *
 *   usually list
 *   2026-12-24 list 3h
 *   2026-12-27..2027-01-06 list 2h, 1h over
 *   2026-12-28 timeline
 *   keep to the hours
 *
 * Without hours, a List day has what its week gives. A Timeline day's hours are those it goes back to as a List day.
 */
export interface DaysText {
  dayKind?: DayKind;
  dayKinds: DaySwitch[];
  keepHours?: true;
}

export const daysToText = (p: Pick<PlanInput, "dayKind" | "dayKinds" | "keepHours">): string =>
  [
    ...(p.dayKind ? [`usually ${p.dayKind}`] : []),
    ...(p.keepHours ? ["keep to the hours"] : []),
    ...(p.dayKinds ?? []).map((k) => `${k.from === k.to ? k.from : `${k.from}..${k.to}`} ${k.kind}${k.hours !== undefined ? ` ${formatHours(k.hours)}` : ""}${k.over ? `, ${formatHours(k.over)} over` : ""}`),
  ].join("\n");

export function parseDaysText(text: string, existing: DaySwitch[], newId: () => string): ParseResult<DaysText> {
  const errors: string[] = [];
  const out: DaysText = { dayKinds: [] };
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const at = `Line ${i + 1}`;
    const usual = t.match(/^usually\s+(list|timeline)$/i);
    if (usual) return void (out.dayKind = usual[1].toLowerCase() as DayKind);
    if (/^keep to the hours$/i.test(t)) return void (out.keepHours = true);
    const m = t.match(/^(\S+?)(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?\s+(list|timeline)(?:\s+(\d[^,]*?))?(?:\s*,\s*(\S+)\s+over)?$/i);
    if (!m) return void errors.push(`${at}: expected "2026-12-24 list 3h", "2026-12-24..2027-01-06 list", "2026-12-24 timeline" or "usually list".`);
    const [from, to] = [m[1], m[2] ?? m[1]];
    if (!isDate(from) || !isDate(to) || to < from) return void errors.push(`${at}: not a valid date or date range.`);
    const read = (raw: string | undefined) => (raw === undefined ? undefined : parseHours(raw.trim()));
    const [hours, over] = [read(m[4]), read(m[5])];
    if (hours === null || over === null || (hours ?? 0) > 24 || (over ?? 0) > 24) return void errors.push(`${at}: can't read "${hours === null || (hours ?? 0) > 24 ? m[4] : m[5]}" as hours, e.g. 3h.`);
    out.dayKinds.push({ id: "", from, to, kind: m[3].toLowerCase() as DayKind, ...(hours !== undefined && { hours }), ...(over && { over }) });
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { ...out, dayKinds: keepIds(out.dayKinds, existing, [(k) => keyOf(k.from, k.to, k.kind, k.hours), (k) => keyOf(k.from, k.to), (k) => k.from], newId) } };
}
