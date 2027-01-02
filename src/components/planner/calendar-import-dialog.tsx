"use client";

import { Check, ChevronRight, Minus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { addCalendar, type CalendarImport, type CalendarRow, IMPORT_DEFAULTS, IMPORT_GROUPS, type ImportAs, type ImportGroup, type ImportOptions, importText, pickRow, readCalendar, roomsIn, rowsAs, zoneFor } from "@/logic/calendar-import";
import type { Mutator } from "@/logic/session";
import { categoriesOfEvents } from "@/logic/setup-lists";
import { ProjectSelect } from "./project-select";
import { keylistKey } from "./roving";
import { useToday } from "./use-now";

const cityOf = (zone: string) => zone.split("/").pop()!.replace(/_/g, " ");
const AS: Record<ImportAs, string> = { event: "event", marker: "marker", off: "day off" };
/** Folded to begin with: nothing in them is picked. */
const FOLDED: ImportGroup[] = ["past", "shed"];

/**
 * Another calendar's .ics file into the plan (logic/calendar-import.ts): chosen here or dropped anywhere on the app.
 * Everything found is shown with what it becomes, and what couldn't be read with why, before anything is added.
 */
export function CalendarImportDialog({ open, onOpenChange, file, inputs, onImport }: { open: boolean; onOpenChange: (o: boolean) => void; /** dropped on the app */ file: File | null; inputs: PlanInput; onImport: (m: Mutator) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import a calendar</DialogTitle>
          <DialogDescription>
            An .ics file from Google Calendar, Outlook, Apple Calendar or a university. It stays on this device, and nothing is added until you press the button. A newer file of the same calendar updates what came from it.
          </DialogDescription>
        </DialogHeader>
        <Body file={file} inputs={inputs} onImport={(m) => (onImport(m), onOpenChange(false))} />
      </DialogContent>
    </Dialog>
  );
}

function Body({ file, inputs, onImport }: { file: File | null; inputs: PlanInput; onImport: (m: Mutator) => void }) {
  const today = useToday();
  const pick = useRef<HTMLInputElement>(null);
  const notes = useRef<HTMLElement>(null);
  const [here] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || null);
  const [zone, setZone] = useState(here);
  const [read, setRead] = useState<(CalendarImport & { file: string; text: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState<ImportOptions>(IMPORT_DEFAULTS);
  const [folded, setFolded] = useState<ImportGroup[]>(FOLDED);

  const load = async (f: File) => {
    try {
      const text = await f.text();
      const z = zoneFor(text, inputs, today, here);
      const r = readCalendar(text, inputs, today, z);
      setZone(z);
      setRead({ ...r, file: f.name, text });
      setFolded(FOLDED.filter((g) => r.rows.some((x) => x.group !== g)));
      setError(null);
    } catch (e) {
      setRead(null);
      setError(`${f.name}: ${(e as Error).message}`);
    }
  };
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    if (file) void latest.current(file);
  }, [file]);

  // the same file for another zone; what was ticked and unticked stays
  const readFor = (z: string) => {
    if (!read) return;
    setZone(z);
    const was = new Map(read.rows.map((r) => [r.id, r]));
    const r = readCalendar(read.text, inputs, today, z);
    setRead({ ...r, file: read.file, text: read.text, rows: r.rows.map((x) => (was.get(x.id)?.state === x.state ? { ...x, include: was.get(x.id)!.include, as: was.get(x.id)!.as } : x)) });
  };

  const rows = useMemo(() => read?.rows ?? [], [read]);
  const setRows = (fn: (rows: CalendarRow[]) => CalendarRow[]) => setRead((r) => r && { ...r, rows: fn(r.rows) });
  const rooms = useMemo(() => roomsIn(rows, inputs), [rows, inputs]);
  const fresh = rows.some((r) => r.include && (r.state === "new" || r.state === "same"));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border px-3 py-2">
        <Button size="sm" variant={read ? "outline" : "default"} onClick={() => pick.current?.click()}>
          {read ? "Another file…" : "Choose a file…"}
        </Button>
        <span className="min-w-0 truncate text-xs text-muted-foreground" title={read?.file}>
          {read ? [read.name, read.file].filter(Boolean).join(" · ") : "or drop it anywhere on the app"}
        </span>
        <input
          ref={pick}
          type="file"
          accept=".ics,.ical,.ifb,text/calendar"
          aria-label="Calendar file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
        {read && read.problems.length > 0 && (
          <Button size="xs" variant="ghost" className="text-amber-200" onClick={() => notes.current?.scrollIntoView({ block: "start" })}>
            {read.problems.length} {read.problems.length === 1 ? "note" : "notes"} on what wasn&apos;t read
          </Button>
        )}
        {read && here && zone && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground" title="The times are turned into this zone. Days the plan has in another zone keep theirs.">
            Times for
            {read.zones.some((z) => z !== here) ? (
              <select value={zone} onChange={(e) => readFor(e.target.value)} aria-label="Times for" className="h-6 rounded border border-border bg-transparent text-xs text-foreground">
                {[here, ...read.zones.filter((z) => z !== here)].map((z) => (
                  <option key={z} value={z}>
                    {cityOf(z)}
                    {z === here ? " (here)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              cityOf(zone)
            )}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      {read && (
        <>
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
            {rows.length === 0 && <p className="text-sm text-muted-foreground">No events in it.</p>}
            <ul data-keylist onKeyDown={(e) => keylistKey(e.nativeEvent)} aria-label="What was found" className="flex flex-col">
              {IMPORT_GROUPS.flatMap((g) => {
                const list = rows.filter((r) => r.group === g.id);
                if (!list.length) return [];
                const shut = folded.includes(g.id);
                return [
                  <GroupRow key={g.id} label={g.label} rows={list} shut={shut} onFold={() => setFolded((f) => (shut ? f.filter((x) => x !== g.id) : [...f, g.id]))} setRows={setRows} />,
                  ...(shut ? [] : list.map((r) => <FoundRow key={r.id} row={r} setRows={setRows} />)),
                ];
              })}
            </ul>
            {read.problems.length > 0 && (
              <section ref={notes} className="mt-3" aria-label="Not read, or not as it was">
                <h3 className="text-[11px] font-medium tracking-wide text-amber-200/80 uppercase">Not read, or not as it was ({read.problems.length})</h3>
                <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                  {read.problems.map((p, i) => (
                    <li key={i}>
                      <span className="text-foreground">{p.what}</span>: {p.why}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          {fresh && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <label className="flex items-center gap-1.5">
                Category
                <Input value={opts.category ?? ""} onChange={(e) => setOpts((o) => ({ ...o, category: e.target.value.trim() ? e.target.value : null }))} list="ics-categories" placeholder="as in the calendar" className="h-7 w-44 text-xs md:text-xs" />
                <datalist id="ics-categories">
                  {categoriesOfEvents(inputs).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
              <label className="flex items-center gap-1.5">
                Project
                <ProjectSelect work={inputs.work} value={opts.project ?? undefined} onChange={(project) => setOpts((o) => ({ ...o, project }))} />
              </label>
              {rooms.length > 0 && (
                <label className="flex items-center gap-1.5" title={`Not places of this plan: ${rooms.slice(0, 12).join(", ")}${rooms.length > 12 ? "…" : ""}`}>
                  <input type="checkbox" checked={opts.rooms} onChange={(e) => setOpts((o) => ({ ...o, rooms: e.target.checked }))} />
                  Rooms after the name (“… ({rooms[0].length > 24 ? `${rooms[0].slice(0, 23)}…` : rooms[0]})”)
                </label>
              )}
            </div>
          )}
        </>
      )}
      <DialogFooter>
        <Button
          disabled={!rows.some((r) => r.include)}
          onClick={() => onImport((d) => addCalendar(d, rows, { ...opts, category: opts.category?.trim() || null }, today))}
        >
          {importText(rows)}
        </Button>
      </DialogFooter>
    </>
  );
}

type SetRows = (fn: (rows: CalendarRow[]) => CalendarRow[]) => void;

function Tick({ on, off }: { on: boolean | "some"; off?: boolean }) {
  return (
    <span aria-hidden className={cn("mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border", on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/60", off && "opacity-30")}>
      {on === "some" ? <Minus className="size-3" /> : on ? <Check className="size-3" /> : null}
    </span>
  );
}

function AsSelect({ value, label, onChange, plural }: { value: ImportAs | ""; label: string; onChange: (as: ImportAs) => void; plural?: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as ImportAs)} aria-label={label} className="h-6 shrink-0 rounded border border-border bg-transparent text-xs">
      {value === "" && <option value="">some of each</option>}
      <option value="marker">{plural ? "markers" : AS.marker}</option>
      <option value="off">{plural ? "days off" : AS.off}</option>
    </select>
  );
}

function GroupRow({ label, rows, shut, onFold, setRows }: { label: string; rows: CalendarRow[]; shut: boolean; onFold: () => void; setRows: SetRows }) {
  const open = rows.filter((r) => r.state !== "there");
  const picked = open.filter((r) => r.include).length;
  const on = picked === 0 ? false : picked === open.length ? true : "some";
  const whole = rows.filter((r) => r.choice);
  return (
    <li className="mt-2 flex items-center gap-2 border-b border-border/60 pb-1 first:mt-0">
      <button type="button" role="checkbox" aria-checked={on === "some" ? "mixed" : on} aria-label={`All of: ${label}`} disabled={!open.length} onClick={() => setRows((all) => pickRow(all, open.map((r) => r.id), on !== true))} className="rounded-sm px-1 py-0.5 hover:bg-muted">
        <Tick on={on} off={!open.length} />
      </button>
      <button type="button" aria-expanded={!shut} onClick={onFold} className="flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground">
        <ChevronRight className={cn("size-3 shrink-0 transition-transform", !shut && "rotate-90")} />
        <span className="truncate">{label}</span>
        <span className="tabular-nums">({picked ? `${picked} of ${rows.length}` : rows.length})</span>
      </button>
      {whole.length > 1 && !shut && (
        <AsSelect plural value={whole.every((r) => r.as === whole[0].as) ? whole[0].as : ""} label={`${label} become`} onChange={(as) => setRows((all) => rowsAs(all, whole.map((r) => r.id), as))} />
      )}
    </li>
  );
}

function FoundRow({ row: r, setRows }: { row: CalendarRow; setRows: SetRows }) {
  const there = r.state === "there";
  return (
    <li className="flex items-start gap-2 border-b border-border/30">
      <button
        type="button"
        role="checkbox"
        aria-checked={r.include}
        disabled={there}
        aria-label={`${r.title}, ${r.when}`}
        onClick={() => setRows((all) => pickRow(all, [r.id], !r.include))}
        className={cn("flex min-w-0 flex-1 items-start gap-2 rounded-sm px-1 py-1 text-left", !there && "hover:bg-muted", !r.include && "text-muted-foreground")}
      >
        <Tick on={r.include} off={there} />
        <span className="flex min-w-0 flex-1 flex-col gap-x-3 sm:flex-row sm:items-baseline">
          <span className="min-w-0 truncate sm:w-52 sm:shrink-0" title={r.title}>
            {r.title}
          </span>
          <span className="min-w-0 flex-1 text-xs text-muted-foreground tabular-nums">
            {r.when}
            {r.times > 1 && ` · ${r.times} times in the plan`}
            {r.where && <span className="text-muted-foreground/80"> · at {r.where}</span>}
            {r.note && <span className={cn(r.state === "changed" || r.state === "gone" ? "text-sky-300" : "text-amber-200/80")}> · {r.note}</span>}
          </span>
        </span>
      </button>
      {r.choice && !there && (
        <span className="py-0.5">
          <AsSelect value={r.as} label={`${r.title} becomes`} onChange={(as) => setRows((all) => rowsAs(all, [r.id], as))} />
        </span>
      )}
    </li>
  );
}
