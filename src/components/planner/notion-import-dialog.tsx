"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatShort } from "@/core/dates";
import { applyImport, classify, guessMapping, parseCsv, type Column, type ImportRow, type Mapping } from "@/core/notion-import";
import { fmtH } from "@/core/schedule";
import { cn } from "@/lib/utils";
import { PALETTE, uid } from "@/logic/ids";
import type { Mutator } from "@/logic/session";

const COLUMNS: { key: Column; label: string }[] = [
  { key: "title", label: "Name" },
  { key: "status", label: "Status" },
  { key: "area", label: "Area / project" },
  { key: "date", label: "Date / due" },
  { key: "estimate", label: "Estimate" },
];
const mappingKey = (headers: string[]) => `shed.notionMapping.${headers.join("|")}`;

/**
 * One-time Notion import (TODO P5): a database exported as CSV. Columns are
 * guessed and remembered per export; every row is shown with what it will
 * become (task, marker, inbox) before anything is added, as one version.
 */
export function NotionImportDialog({ open, onOpenChange, onImport }: { open: boolean; onOpenChange: (o: boolean) => void; onImport: (m: Mutator) => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [preview, setPreview] = useState<ImportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const headers = rows?.[0] ?? [];

  const remap = (r: string[][], m: Mapping) => {
    setMapping(m);
    setPreview(classify(r.slice(1), m));
    localStorage.setItem(mappingKey(r[0]), JSON.stringify(m));
  };
  const load = async (f: File) => {
    try {
      const r = parseCsv(await f.text());
      if (r.length < 2) throw new Error("The file has no rows.");
      const saved = localStorage.getItem(mappingKey(r[0]));
      setRows(r);
      setError(null);
      remap(r, saved ? (JSON.parse(saved) as Mapping) : guessMapping(r[0]));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const set = (i: number, patch: Partial<ImportRow>) => setPreview((p) => p.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const included = preview.filter((r) => r.include);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setRows(null);
          setPreview([]);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import from Notion</DialogTitle>
          <DialogDescription>
            In Notion: ⋯ → Export → Markdown &amp; CSV, then pick the database&apos;s .csv here. Nothing is added until you press Import, and undo takes it back. Durations are never guessed
            from dates: rows without an estimate go to the inbox. Rows that look like dates to remember become markers.
          </DialogDescription>
        </DialogHeader>
        <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} aria-label="Notion CSV file" className="text-sm" />
        {error && <p className="text-sm text-red-300">{error}</p>}
        {rows && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {COLUMNS.map((c) => (
                <label key={c.key} className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  {c.label}
                  <select
                    value={mapping[c.key] ?? ""}
                    onChange={(e) => remap(rows, { ...mapping, [c.key]: e.target.value === "" ? undefined : Number(e.target.value) })}
                    className="h-7 rounded-md border border-border bg-transparent px-1 text-sm text-foreground"
                  >
                    <option value="">(none)</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="max-h-[45vh] overflow-y-auto rounded-md border border-border/60">
              <table className="w-full text-sm">
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className={cn("border-b border-border/40", !r.include && "text-muted-foreground")}>
                      <td className="px-2 py-1">
                        <input type="checkbox" checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} aria-label={`Include ${r.name}`} />
                      </td>
                      <td className="max-w-[14rem] truncate px-1 py-1" title={r.name}>
                        {r.name}
                      </td>
                      <td className="px-1 py-1">
                        <select value={r.kind} onChange={(e) => set(i, { kind: e.target.value as ImportRow["kind"] })} className="h-6 rounded border border-border bg-transparent text-xs" aria-label={`${r.name} becomes`}>
                          <option value="task">task</option>
                          <option value="marker" disabled={!r.date}>
                            marker
                          </option>
                        </select>
                      </td>
                      <td className="px-1 py-1 text-xs text-muted-foreground tabular-nums">{r.date ? formatShort(r.date) : ""}</td>
                      <td className="px-1 py-1 text-xs text-muted-foreground tabular-nums">{r.hours !== undefined ? fmtH(r.hours) : ""}</td>
                      <td className="px-1 py-1 text-xs text-muted-foreground">{r.area ?? ""}</td>
                      <td className="px-1 py-1 text-xs text-amber-200/80">{r.kind === "task" && r.status === "inbox" ? "inbox: needs an estimate" : r.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <DialogFooter>
          <Button
            disabled={included.length === 0}
            onClick={() => {
              onImport((d) => void applyImport(d, preview, uid, PALETTE));
              onOpenChange(false);
              setRows(null);
            }}
          >
            Import {included.filter((r) => r.kind === "task").length} tasks and {included.filter((r) => r.kind === "marker").length} markers
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
