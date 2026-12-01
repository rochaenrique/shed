"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WEEKDAY_SHORT } from "@/core/dates";
import { windowToText, type Generator } from "@/core/generate";
import { ensureProject, findProject } from "@/core/projects";
import type { CalendarEvent, PlanInput, Series } from "@/core/schema";
import { applySeries } from "@/core/series-text";
import { cn } from "@/lib/utils";
import { PALETTE, uid } from "./fields";
import type { Mutator } from "./use-planner";

// the grid: 07:00 to 22:00 in half hours
const FIRST = 7 * 60;
const LAST = 22 * 60;
const STEP = 30;
const ROWS = (LAST - FIRST) / STEP;
const ROW_PX = 18;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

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

type Draft = { events: CalendarEvent[]; series: Series[] };

/**
 * A temporary editor for recurring events (TODO C): a weekly grid to place
 * each project's times (drag on a day to add, click to edit) and, per
 * project, the kinds and the rules for what each occurrence generates.
 * Works on a copy; Save writes it back like the text block does.
 */
export function TimetableEditor({ open, onOpenChange, inputs, update }: { open: boolean; onOpenChange: (o: boolean) => void; inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const [draft, setDraft] = useState<Draft>(() => ({
    events: structuredClone(inputs.events.filter((e) => e.project && e.weekdays?.length)),
    series: structuredClone(inputs.series),
  }));
  const projects = [...new Set([...draft.series.map((s) => s.project), ...draft.events.map((e) => e.project!)])];
  const [project, setProject] = useState(projects[0] ?? "");
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [drag, setDrag] = useState<{ day: number; a: number; b: number } | null>(null);
  const dirty = useRef(false);

  const color = (p: string) => findProject(inputs.work, p)?.color ?? PALETTE[Math.max(0, projects.indexOf(p)) % PALETTE.length];
  const change = (fn: (d: Draft) => void) => {
    dirty.current = true;
    setDraft((d) => {
      const n = structuredClone(d);
      fn(n);
      return n;
    });
  };
  const series = draft.series.find((s) => s.project === project);
  const withSeries = (d: Draft, fn: (s: Series) => void) => {
    let s = d.series.find((x) => x.project === project);
    if (!s) {
      s = { id: uid(), project, rules: [] };
      d.series.push(s);
    }
    fn(s);
  };
  const mine = draft.events.filter((e) => e.project === project);
  const kinds = [...new Set([...(series?.byPosition ?? []), ...mine.map((e) => e.kind).filter((k): k is string => !!k), ...(series?.rules ?? []).map((r) => r.kind).filter((k): k is string => !!k)])];
  const category = mine.length && mine.every((e) => e.category === mine[0].category) ? mine[0].category : "";
  const sel = draft.events.find((e) => e.id === selected);

  // dragging on a day column marks a new time for the chosen project
  const rowAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(ROWS - 1, Math.floor((e.clientY - r.top) / ROW_PX)));
  };
  const finishDrag = () => {
    if (!drag) return;
    const lo = Math.min(drag.a, drag.b);
    const hi = Math.max(drag.a, drag.b);
    setDrag(null);
    if (!project) return;
    const id = uid();
    const start = FIRST + lo * STEP;
    // a single click makes a 2-hour slot, the usual class or meeting
    const end = hi > lo ? FIRST + (hi + 1) * STEP : Math.min(LAST, start + 120);
    change((d) => {
      const like = d.events.find((e) => e.project === project);
      d.events.push({ id, title: project, category: like?.category ?? "", project, weekdays: [drag.day], start: toClock(start), end: toClock(end), ...(like?.place && { place: like.place }) });
    });
    setSelected(id);
  };

  const addProject = () => {
    const n = newName.trim();
    if (!n) return;
    if (!projects.includes(n)) change((d) => d.series.push({ id: uid(), project: n, rules: [] }));
    setProject(n);
    setNewName("");
  };

  const save = () => {
    update((d) => {
      for (const p of projects) ensureProject(d, p, uid, PALETTE);
      // events with a project but only a date (one-offs) aren't in the grid; keep them
      const dated = d.events.filter((e) => e.project && !e.weekdays?.length);
      applySeries(d, { projects, events: [...draft.events, ...dated], series: draft.series.filter((s) => projects.includes(s.project)) }, true);
    }, "timetable-editor");
    dirty.current = false;
    onOpenChange(false);
  };
  const close = (o: boolean) => {
    if (!o && dirty.current && !window.confirm("Close without saving the timetable changes?")) return;
    onOpenChange(o);
  };

  const input = "h-7 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground";
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>Timetable</DialogTitle>
          <DialogDescription>
            Pick a project, then drag on a day to add its time (a click adds 2 hours). Click a time to edit it. On the right, what each occurrence generates. Save writes it all to Recurring.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Projects">
          {projects.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={p === project}
              onClick={() => setProject(p)}
              className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs", p === project ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
            >
              <span className="size-2 rounded-full" style={{ background: color(p) }} />
              {p}
            </button>
          ))}
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addProject()}
            placeholder="New project"
            aria-label="New project name"
            className={cn(input, "w-32")}
          />
          <Button size="xs" variant="ghost" onClick={addProject} disabled={!newName.trim()}>
            <Plus /> Add
          </Button>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          {/* the week */}
          <div className="flex select-none text-[10px]" aria-label="Weekly grid">
            <div className="w-10 shrink-0 pt-5">
              {Array.from({ length: ROWS }, (_, i) => (
                <div key={i} style={{ height: ROW_PX }} className="pr-1 text-right text-muted-foreground tabular-nums">
                  {i % 2 === 0 ? toClock(FIRST + i * STEP) : ""}
                </div>
              ))}
            </div>
            {WEEKDAY_SHORT.map((name, day) => (
              <div key={day} className="min-w-0 flex-1">
                <div className="h-5 text-center text-xs text-muted-foreground">{name}</div>
                <div
                  className="relative cursor-crosshair border-l border-border/60"
                  style={{ height: ROWS * ROW_PX }}
                  onPointerDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const r = rowAt(e);
                    setDrag({ day, a: r, b: r });
                  }}
                  onPointerMove={(e) => drag?.day === day && setDrag({ ...drag, b: rowAt(e) })}
                  onPointerUp={finishDrag}
                >
                  {Array.from({ length: ROWS }, (_, i) => (
                    <div key={i} className={cn("pointer-events-none border-t", i % 2 === 0 ? "border-border/50" : "border-border/20")} style={{ height: ROW_PX }} />
                  ))}
                  {drag?.day === day && (
                    <div
                      className="pointer-events-none absolute inset-x-0.5 rounded bg-sky-400/30 ring-1 ring-sky-400"
                      style={{ top: Math.min(drag.a, drag.b) * ROW_PX, height: (Math.abs(drag.a - drag.b) + 1) * ROW_PX }}
                    />
                  )}
                  {draft.events
                    .filter((e) => e.weekdays!.includes(day))
                    .map((e) => {
                      const top = ((Math.max(FIRST, toMin(e.start)) - FIRST) / STEP) * ROW_PX;
                      const h = ((Math.min(LAST, toMin(e.end)) - Math.max(FIRST, toMin(e.start))) / STEP) * ROW_PX;
                      if (h <= 0) return null;
                      const c = color(e.project!);
                      return (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => {
                            setSelected(e.id);
                            setProject(e.project!);
                          }}
                          className={cn("absolute inset-x-0.5 overflow-hidden rounded px-1 text-left leading-tight", e.id === selected && "ring-2 ring-foreground", e.project !== project && "opacity-60")}
                          style={{ top, height: h, background: `${c}33`, borderLeft: `3px solid ${c}` }}
                          title={`${e.project} ${e.start}–${e.end}${e.kind ? ` ${e.kind}` : ""}${e.place ? ` · ${e.place}` : ""}`}
                        >
                          <span className="font-medium text-foreground">{e.project}</span>
                          {e.kind && <span className="block text-muted-foreground">{e.kind}</span>}
                          {e.place && <span className="block text-muted-foreground">{e.place}</span>}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>

          {/* the chosen time, then the project's kinds and rules */}
          <div className="flex flex-col gap-3 text-xs">
            {sel ? (
              <fieldset className="flex flex-col gap-1.5 rounded-md border border-border p-2" aria-label="Selected time">
                <legend className="px-1 text-muted-foreground">
                  {sel.project} · {WEEKDAY_SHORT[sel.weekdays![0]]}
                </legend>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select aria-label="Day" value={sel.weekdays![0]} onChange={(e) => change((d) => (d.events.find((x) => x.id === sel.id)!.weekdays = [Number(e.target.value)]))} className={input}>
                    {WEEKDAY_SHORT.map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <input type="time" step={900} aria-label="Starts" value={sel.start} onChange={(e) => e.target.value && change((d) => (d.events.find((x) => x.id === sel.id)!.start = e.target.value))} className={input} />
                  –
                  <input type="time" step={900} aria-label="Ends" value={sel.end} onChange={(e) => e.target.value && change((d) => (d.events.find((x) => x.id === sel.id)!.end = e.target.value))} className={input} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    aria-label="Kind"
                    placeholder="kind (theory, lab…)"
                    list="tt-kinds"
                    value={sel.kind ?? ""}
                    onChange={(e) =>
                      change((d) => {
                        const x = d.events.find((y) => y.id === sel.id)!;
                        if (e.target.value.trim()) x.kind = e.target.value.trim();
                        else delete x.kind;
                      })
                    }
                    className={cn(input, "w-32")}
                  />
                  <input
                    aria-label="Room"
                    placeholder="room / place"
                    value={sel.place ?? ""}
                    onChange={(e) =>
                      change((d) => {
                        const x = d.events.find((y) => y.id === sel.id)!;
                        if (e.target.value.trim()) x.place = e.target.value.trim();
                        else delete x.place;
                      })
                    }
                    className={cn(input, "w-28")}
                  />
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Delete this time"
                    title="Delete this time"
                    className="ml-auto hover:text-red-300"
                    onClick={() => {
                      change((d) => (d.events = d.events.filter((x) => x.id !== sel.id)));
                      setSelected(null);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {sel.end <= sel.start && <p className="text-red-300">Ends before it starts.</p>}
              </fieldset>
            ) : (
              <p className="text-muted-foreground">Click a time in the grid to change its day, hours, kind or room.</p>
            )}

            {project ? (
              <div className="flex flex-col gap-2" aria-label={`${project} rules`}>
                <h3 className="text-sm font-medium">{project}</h3>
                <label className="flex items-center gap-1.5 text-muted-foreground">
                  Category
                  <input
                    aria-label="Category"
                    placeholder="class, meeting…"
                    value={category}
                    onChange={(e) => change((d) => d.events.filter((x) => x.project === project).forEach((x) => (x.category = e.target.value.trim())))}
                    className={cn(input, "w-32")}
                    disabled={mine.length === 0}
                  />
                  <span className="text-[11px]">(holidays cancel by category)</span>
                </label>
                <label className="flex items-center gap-1.5 text-muted-foreground" title="The 1st, 2nd… occurrence of each week is this kind (overrides the kind on each time)">
                  Kinds by week
                  <input
                    aria-label="Kinds by week"
                    placeholder="theory, lab"
                    defaultValue={(series?.byPosition ?? []).join(", ")}
                    key={project}
                    onBlur={(e) =>
                      change((d) =>
                        withSeries(d, (s) => {
                          const k = e.target.value
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean);
                          if (k.length) s.byPosition = k;
                          else delete s.byPosition;
                        }),
                      )
                    }
                    className={cn(input, "flex-1")}
                  />
                </label>

                <span className="text-muted-foreground">Each occurrence generates</span>
                {(series?.rules ?? []).length === 0 && <p className="text-[11px] text-muted-foreground">Nothing yet.</p>}
                {(series?.rules ?? []).map((r, i) => {
                  const g = r.generates;
                  const wk = windowKey(g, r.kind);
                  const setRule = (fn: (x: { kind?: string; generates: Generator }) => void) => change((d) => withSeries(d, (s) => fn(s.rules[i])));
                  return (
                    <div key={i} className="flex flex-col gap-1 rounded-md border border-border/60 p-1.5" aria-label={`Rule ${i + 1}`}>
                      <div className="flex items-center gap-1">
                        <select
                          aria-label="For which occurrences"
                          value={r.kind ?? ""}
                          onChange={(e) =>
                            setRule((x) => {
                              const wasKey = windowKey(x.generates, x.kind);
                              if (e.target.value) x.kind = e.target.value;
                              else delete x.kind;
                              x.generates = applyWindow(x.generates, wasKey, x.kind);
                            })
                          }
                          className={input}
                        >
                          <option value="">each one</option>
                          {kinds.map((k) => (
                            <option key={k} value={k}>
                              each {k}
                            </option>
                          ))}
                        </select>
                        <input aria-label="Task" value={g.name} placeholder="task (prep, review…)" onChange={(e) => setRule((x) => (x.generates.name = e.target.value))} className={cn(input, "min-w-0 flex-1")} />
                        <Button size="icon-xs" variant="ghost" aria-label={`Delete rule ${g.name}`} className="hover:text-red-300" onClick={() => change((d) => withSeries(d, (s) => s.rules.splice(i, 1)))}>
                          <Trash2 />
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <input
                          type="number"
                          min={5}
                          step={5}
                          aria-label="Minutes"
                          value={Math.round(g.hours * 60)}
                          onChange={(e) =>
                            setRule((x) => {
                              x.generates.hours = Math.max(0, Number(e.target.value) || 0) / 60;
                              delete x.generates.min;
                              delete x.generates.max;
                            })
                          }
                          className={cn(input, "w-16")}
                        />
                        <span className="text-muted-foreground">min</span>
                        <select aria-label="When" value={wk} onChange={(e) => setRule((x) => (x.generates = applyWindow(x.generates, e.target.value, x.kind)))} className={cn(input, "min-w-0 flex-1")}>
                          {wk === "custom" && <option value="custom">{g.until ? `until next ${g.until.kind}` : windowToText(g.from, g.to)}</option>}
                          {WINDOWS.filter((w) => r.kind || !w.key.endsWith("Same")).map((w) => (
                            <option key={w.key} value={w.key}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Time of day"
                          value={g.when ?? ""}
                          onChange={(e) =>
                            setRule((x) => {
                              if (e.target.value) x.generates.when = e.target.value as Generator["when"];
                              else delete x.generates.when;
                            })
                          }
                          className={input}
                        >
                          <option value="">any time</option>
                          <option value="morning">morning</option>
                          <option value="afternoon">afternoon</option>
                          <option value="evening">evening</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
                <Button
                  size="xs"
                  variant="outline"
                  className="self-start"
                  onClick={() => change((d) => withSeries(d, (s) => s.rules.push({ ...(kinds.length === 1 && { kind: kinds[0] }), generates: { name: "review", hours: 0.5, from: 0, to: 2 } })))}
                >
                  <Plus /> Add a rule
                </Button>
              </div>
            ) : (
              <p className="text-muted-foreground">Add a project above to start.</p>
            )}
          </div>
        </div>
        <datalist id="tt-kinds">
          {kinds.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>

        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
