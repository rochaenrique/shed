import type { ISODate } from "./dates";
import type { Marker, PlanInput, Work } from "./schema";
import { nameWithoutProjects } from "./projects";
import { parseHours } from "./text-format";

/**
 * One-time import from a Notion database exported as CSV (TODO 6, R4.5).
 *
 * - A column mapper picks title, status, area, date and estimate columns
 *   (guessed from the headers; the UI remembers the choice per header set).
 * - **Duration is never inferred from dates.** Rows without an estimate go
 *   to the inbox (or become markers), flagged "needs an estimate".
 * - **Marker heuristic:** a row whose name sounds like planning or a reminder
 *   ("Plan", "Planear", "2w", "Remind", "REPLAN", "Entrega", "due"), or that
 *   has a date but no estimate, is proposed as a marker: a date to remember,
 *   not work. The user confirms every row in the preview.
 * - Done rows are skipped by default.
 */

export type Column = "title" | "status" | "area" | "date" | "estimate";
export type Mapping = Partial<Record<Column, number>>;

export interface ImportRow {
  include: boolean;
  kind: "task" | "marker";
  name: string;
  area?: string;
  /** every area in the cell ("SO, IRM"): one task per area */
  areas?: string[];
  start?: ISODate;
  date?: ISODate;
  hours?: number;
  status: "next" | "inbox" | "backlog" | "done";
  /** why it was classified this way, for the preview */
  why: string;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, a BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const GUESS: Record<Column, RegExp> = {
  title: /^(name|title|task|tarea|nombre|t[ií]tulo)$/i,
  status: /^(status|estado|state|done|progress)$/i,
  area: /^(area|área|project|proyecto|category|categor[ií]a|tags?|subject|asignatura)$/i,
  date: /^(date|due|due date|deadline|fecha|when|do date|scheduled)$/i,
  estimate: /^(estimate|estimación|estimacion|hours|horas|duration|duración|time|tiempo|effort)$/i,
};

export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = {};
  for (const col of Object.keys(GUESS) as Column[]) {
    const i = headers.findIndex((h) => GUESS[col].test(h.trim()));
    if (i >= 0) m[col] = i;
  }
  if (m.title === undefined && headers.length) m.title = 0; // Notion's first column is the title
  return m;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** One Notion date: "2026-12-12", "December 12, 2026", "Dec 12, 2026 9:00 AM", "12/12/2026", "12 de diciembre de 2026". */
export function parseDate(raw: string): ISODate | null {
  const t = raw.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^([a-zé]+)\.?\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mo >= 0) return iso(Number(m[3]), mo + 1, Number(m[2]));
  }
  m = t.match(/^(\d{1,2})\s+(?:de\s+)?([a-zé]+)\.?\s+(?:de\s+)?(\d{4})/i);
  if (m) {
    const k = m[2].slice(0, 3).toLowerCase();
    const mo = Math.max(MONTHS.indexOf(k), MESES.indexOf(k));
    if (mo >= 0) return iso(Number(m[3]), mo + 1, Number(m[1]));
  }
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return iso(Number(m[3]), Number(m[1]), Number(m[2])); // Notion exports US order
  return null;
}

/** A Notion date cell, maybe a range "A → B". */
export function parseDateCell(raw: string): { start?: ISODate; end?: ISODate } {
  const [a, b] = raw.split(/\s*(?:→|->)\s*/);
  const start = a ? parseDate(a) : null;
  const end = b ? parseDate(b) : null;
  if (start && end) return { start, end };
  if (start) return { end: start };
  return {};
}

const iso = (y: number, mo: number, d: number) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

/** "2h", "1h30", "45m", "1.5" (hours), "90 min" → hours */
export function parseEstimate(raw: string): number | null {
  const t = raw.trim().toLowerCase().replace(/\s*(min|mins|minutes|minutos)$/, "m").replace(/\s*(hours?|horas?|hrs?)$/, "h");
  if (!t) return null;
  const h = parseHours(t.replace(",", "."));
  return h !== null && h > 0 && h <= 200 ? h : null;
}

export const MARKERISH = /(^|[^a-z])(plan|planear|planificar|replan|re-plan|\d+\s*w|remind\w*|remeinder|recordar|recordatorio|entrega|due|deadline|pregame)([^a-z]|$)/i;
const DONE = /^(done|completed?|complete|hecho|terminad[oa]|listo|finished|✅)$/i;
const BACKLOG = /^(backlog|someday|later|algún día|algun dia|ideas?|maybe)$/i;

export function classify(rows: string[][], map: Mapping): ImportRow[] {
  const cell = (r: string[], c: Column) => (map[c] === undefined ? "" : (r[map[c]!] ?? "").trim());
  return rows.flatMap((r): ImportRow[] => {
    const name = cell(r, "title");
    if (!name) return [];
    const st = cell(r, "status");
    const { start, end } = parseDateCell(cell(r, "date"));
    const hours = parseEstimate(cell(r, "estimate")) ?? undefined;
    const areas = cell(r, "area").split(/\s*,\s*/).filter(Boolean);
    const area = areas.length ? areas.join(", ") : undefined;
    const base = { name, ...(area && { area }), ...(areas.length > 1 && { areas }), ...(start && { start }), ...(end && { date: end }), ...(hours !== undefined && { hours }) };
    if (DONE.test(st)) return [{ ...base, include: false, kind: "task", status: "done", why: "done in Notion" }];
    if (MARKERISH.test(name) && end) return [{ ...base, include: true, kind: "marker", status: "next", why: "sounds like a date to remember" }];
    if (hours === undefined && end) return [{ ...base, include: true, kind: "marker", status: "next", why: "a date but no estimate" }];
    if (BACKLOG.test(st)) return [{ ...base, include: true, kind: "task", status: "backlog", why: "backlog in Notion" }];
    if (hours === undefined) return [{ ...base, include: true, kind: "task", status: "inbox", why: "needs an estimate" }];
    return [{ ...base, include: true, kind: "task", status: "next", why: "" }];
  });
}

/** Adds the included rows to a draft plan: tasks under one group per area, markers as markers. */
export function applyImport(d: PlanInput, rows: ImportRow[], newId: () => string, palette: string[]): { tasks: number; markers: number } {
  let tasks = 0;
  let markers = 0;
  const groupFor = (area: string | undefined): Work | undefined => {
    if (!area) return undefined;
    const found = d.work.find((w) => !w.parent && w.name.toLowerCase() === area.toLowerCase());
    if (found) return found;
    const g: Work = { id: newId(), name: area, color: palette[d.work.filter((w) => !w.parent).length % palette.length], demand: { kind: "fixed", hours: 0 } };
    d.work.push(g);
    return g;
  };
  for (const r of rows) {
    if (!r.include) continue;
    if (r.kind === "marker") {
      if (!r.date) continue;
      const m: Marker = { id: newId(), date: r.date, title: uniqueTitle(d.markers, r.name), kind: MARKERISH.test(r.name) ? "other" : "deadline" };
      d.markers.push(m);
      markers++;
      continue;
    }
    // several areas: the same task once in each project
    for (const a of r.areas ?? [r.area]) {
      const g = groupFor(a);
      d.work.push({
        id: newId(),
        name: r.areas ? nameWithoutProjects(r.name, r.areas) : r.name,
        color: g?.color ?? palette[d.work.filter((w) => !w.parent).length % palette.length],
        ...(g && { parent: g.id }),
        demand: { kind: "fixed", hours: r.hours ?? 0.5 },
        ...(r.date && { deadline: r.date }),
        ...(r.start && { start: r.start }),
        ...(r.status === "inbox" && { status: "inbox" as const, notes: "needs an estimate (imported from Notion)" }),
        ...(r.status === "backlog" && { status: "backlog" as const }),
      });
      tasks++;
    }
  }
  return { tasks, markers };
}

function uniqueTitle(markers: Marker[], title: string): string {
  let t = title;
  for (let i = 2; markers.some((m) => m.title === t); i++) t = `${title} (${i})`;
  return t;
}
