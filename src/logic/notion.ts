import { applyImport, classify, guessMapping, parseCsv, type Column, type ImportRow, type Mapping } from "@/core/notion-import";
import type { PlanInput } from "@/core/schema";
import { PALETTE, uid } from "./ids";

/** The one-time import of a Notion database, exported as CSV (core/notion-import.ts). */

export type { ImportRow, Mapping };

/** What a column can be. */
export const COLUMNS: { key: Column; label: string }[] = [
  { key: "title", label: "Name" },
  { key: "status", label: "Status" },
  { key: "area", label: "Area / project" },
  { key: "date", label: "Date / due" },
  { key: "estimate", label: "Estimate" },
];

/** The file's rows, its headers first. Throws what is wrong with it. */
export function readNotionFile(text: string): string[][] {
  const r = parseCsv(text);
  if (r.length < 2) throw new Error("The file has no rows.");
  return r;
}
/** Which column is what, by the names of the headers. */
export const guessColumns = (rows: string[][]) => guessMapping(rows[0]);
/** What each row becomes (task, marker, inbox) with these columns. */
export const previewRows = (rows: string[][], columns: Mapping): ImportRow[] => classify(rows.slice(1), columns);
/** Adds the rows that are included. */
export const addNotionRows = (d: PlanInput, rows: ImportRow[]) => void applyImport(d, rows, uid, PALETTE);
