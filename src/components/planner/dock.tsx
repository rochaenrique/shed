"use client";

import { Plus, X } from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { activate, closeTab, isView, moveTab, panels, resize, split, VIEWS, viewTitle, openView, type DockNode, type Layout, type Panel, type Side, type ViewId } from "@/lib/dock";
import { cn } from "@/lib/utils";

/**
 * The window as panels (dock.ts): splits with lines to drag, panels with a strip of tabs. Drag a
 * tab to another strip, or onto a panel's edge to split it there; + opens any view. Each panel is an
 * area (F6). A view mounts the first time its tab shows and stays mounted, hidden, after.
 */
const DRAG = "application/x-shed-view";

/** A tab's name: the set view's title, or for a pinned Selection its task's name (the planner knows it). */
const TitleOf = createContext<(v: ViewId) => string>(viewTitle);

export function Dock({
  layout,
  onChange,
  render,
  narrow,
  titleOf = viewTitle,
}: {
  layout: Layout;
  onChange: (fn: (l: Layout) => Layout) => void;
  render: (v: ViewId) => ReactNode;
  narrow?: boolean;
  titleOf?: (v: ViewId) => string;
}) {
  return (
    <TitleOf.Provider value={titleOf}>
      <DockTree layout={layout} onChange={onChange} render={render} narrow={narrow} />
    </TitleOf.Provider>
  );
}

function DockTree({ layout, onChange, render, narrow }: { layout: Layout; onChange: (fn: (l: Layout) => Layout) => void; render: (v: ViewId) => ReactNode; narrow?: boolean }) {
  // on a phone: no splits, one panel with every tab of the layout (decided 12 Dec 2026)
  if (narrow) {
    const all = panels(layout.root);
    const tabs = all.flatMap((p) => p.tabs);
    const focusedPanel = all.find((p) => p.id === layout.focus) ?? all[0];
    const flat: Panel = { kind: "panel", id: "narrow", tabs, active: focusedPanel.active ?? tabs[0] ?? null };
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <PanelBox p={flat} focused onChange={(fn) => onChange((l) => fn(l))} render={render} flatten />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 p-1">
      <NodeBox n={layout.root} path={[]} layout={layout} onChange={onChange} render={render} />
    </div>
  );
}

function NodeBox({ n, path, layout, onChange, render }: { n: DockNode; path: number[]; layout: Layout; onChange: (fn: (l: Layout) => Layout) => void; render: (v: ViewId) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  if (n.kind === "panel") return <PanelBox p={n} focused={layout.focus === n.id} onChange={onChange} render={render} />;
  const row = n.dir === "row";
  // drag the line between kid i and i+1: the two share their sizes
  const drag = (i: number) => (e: React.PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const start = row ? e.clientX : e.clientY;
    const total = row ? box.width : box.height;
    const s0 = n.sizes;
    const move = (ev: PointerEvent) => {
      const d = (((row ? ev.clientX : ev.clientY) - start) / total) * 100;
      const sizes = [...s0];
      sizes[i] = s0[i] + d;
      sizes[i + 1] = s0[i + 1] - d;
      onChange((l) => resize(l, path, sizes));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // the keyboard: a line is a separator; arrows move it 2%
  const key = (i: number) => (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: -2, ArrowUp: -2, ArrowRight: 2, ArrowDown: 2 }[e.key];
    if (!d) return;
    e.preventDefault();
    const sizes = [...n.sizes];
    sizes[i] += d;
    sizes[i + 1] -= d;
    onChange((l) => resize(l, path, sizes));
  };
  return (
    <div ref={ref} className={cn("flex min-h-0 min-w-0 flex-1", row ? "flex-row" : "flex-col")}>
      {n.kids.map((k, i) => (
        <Fragment key={k.kind === "panel" ? k.id : `s${i}`}>
          {i > 0 && (
            <div
              role="separator"
              aria-orientation={row ? "vertical" : "horizontal"}
              aria-valuenow={Math.round(n.sizes.slice(0, i).reduce((a, b) => a + b, 0))}
              aria-label="Resize panels"
              tabIndex={0}
              onPointerDown={drag(i - 1)}
              onKeyDown={key(i - 1)}
              className={cn("shrink-0 bg-transparent outline-none hover:bg-sky-500/40 focus-visible:bg-sky-500/60", row ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize")}
            />
          )}
          <div className="flex min-h-0 min-w-0" style={{ flex: `${n.sizes[i]} 1 0` }}>
            <NodeBox n={k} path={[...path, i]} layout={layout} onChange={onChange} render={render} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

function PanelBox({ p, focused, onChange, render, flatten }: { p: Panel; focused: boolean; onChange: (fn: (l: Layout) => Layout) => void; render: (v: ViewId) => ReactNode; flatten?: boolean }) {
  const title = useContext(TitleOf);
  // views shown once stay mounted (their scroll, folds and fields survive a tab switch)
  const [mounted, setMounted] = useState<ViewId[]>(p.active ? [p.active] : []);
  if (p.active && !mounted.includes(p.active)) setMounted([...mounted, p.active]);
  const [drop, setDrop] = useState<Side | "center" | null>(null);
  const [adding, setAdding] = useState<{ left: number; top: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  // on a phone the panel is all panels: act on the view itself
  const act = (v: ViewId) => onChange((l) => (flatten ? openView(l, v) : activate(l, p.id, v)));
  const focusMe = () => !flatten && !focused && onChange((l) => (l.focus === p.id ? l : { ...l, focus: p.id }));

  const sideAt = (e: React.DragEvent, el: HTMLElement): Side | "center" => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const m = Math.min(x, 1 - x, y, 1 - y);
    if (m > 0.25) return "center";
    return m === x ? "left" : m === 1 - x ? "right" : m === y ? "up" : "down";
  };
  const viewOf = (e: React.DragEvent) => {
    const v = e.dataTransfer.getData(DRAG);
    return isView(v) ? v : null;
  };
  const indexAt = (e: React.DragEvent) => {
    const tabs = [...(strip.current?.querySelectorAll<HTMLElement>("[data-tab]") ?? [])];
    const i = tabs.findIndex((t) => e.clientX < t.getBoundingClientRect().left + t.offsetWidth / 2);
    return i === -1 ? tabs.length : i;
  };

  return (
    <section
      data-area={p.active ? title(p.active) : "Empty panel"}
      data-panel={p.id}
      data-focused={focused || undefined}
      aria-label={`${p.active ? title(p.active) : "Empty"} panel`}
      onFocusCapture={focusMe}
      onPointerDownCapture={focusMe}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-sm border bg-background", focused && !flatten ? "border-sky-500/50" : "border-border/70")}
    >
      <div
        ref={strip}
        role="tablist"
        aria-label="Views in this panel"
        className="flex shrink-0 items-stretch overflow-x-auto border-b border-border/70 bg-muted/30 text-xs"
        onDragOver={(e) => {
          if (!flatten && e.dataTransfer.types.includes(DRAG)) e.preventDefault();
        }}
        onDrop={(e) => {
          const v = viewOf(e);
          if (!v) return;
          e.preventDefault();
          const i = indexAt(e);
          onChange((l) => moveTab(l, v, p.id, i));
        }}
        onKeyDown={(e) => {
          // the strip is one Tab stop: arrows go along it and show the tab (as other tab rows)
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          const i = p.active ? p.tabs.indexOf(p.active) : -1;
          const to = e.key === "Home" ? p.tabs[0] : e.key === "End" ? p.tabs.at(-1) : d ? p.tabs[(i + d + p.tabs.length) % p.tabs.length] : undefined;
          if (!to) return;
          e.preventDefault();
          act(to);
          requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>(`[data-tab="${to}"]`)?.focus());
        }}
      >
        {p.tabs.map((v) => {
          const on = v === p.active;
          return (
            <div key={v} data-tab={v} className={cn("group flex shrink-0 items-center border-r border-border/60", on ? "bg-background text-foreground shadow-[inset_0_2px_0_var(--color-sky-500)]" : "text-muted-foreground hover:text-foreground")}>
              <button
                type="button"
                role="tab"
                id={`tab-${p.id}-${v}`}
                aria-selected={on}
                aria-controls={`view-${p.id}-${v}`}
                tabIndex={on ? 0 : -1}
                draggable={!flatten}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG, v);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => act(v)}
                onAuxClick={(e) => e.button === 1 && !flatten && onChange((l) => closeTab(l, v))}
                className="py-1.5 pr-1 pl-3 outline-none focus-visible:underline"
              >
                {title(v)}
              </button>
              {!flatten && (
                <button type="button" tabIndex={-1} aria-label={`Close ${title(v)}`} title="Close (Alt+W)" onClick={() => onChange((l) => closeTab(l, v))} className={cn("mr-1 rounded p-0.5 hover:bg-muted", on ? "opacity-60" : "opacity-0 group-hover:opacity-60")}>
                  <X className="size-3" />
                </button>
              )}
            </div>
          );
        })}
        {!flatten && (
          <div className="relative flex items-center">
            <button type="button" aria-label="Open a view here" aria-expanded={!!adding} title="Open a view here" onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setAdding((a) => (a ? null : { left: Math.min(r.left, window.innerWidth - 190), top: r.bottom + 2 }));
              }} className="mx-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Plus className="size-3.5" />
            </button>
            {adding && <AddMenu at={adding} here={p} onPick={(v) => (setAdding(null), onChange((l) => moveOrOpen(l, v, p.id)))} onClose={() => setAdding(null)} />}
          </div>
        )}
      </div>
      <div
        className="relative min-h-0 flex-1"
        onDragOver={(e) => {
          if (flatten || !e.dataTransfer.types.includes(DRAG)) return;
          e.preventDefault();
          setDrop(sideAt(e, e.currentTarget));
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null);
        }}
        onDrop={(e) => {
          const v = viewOf(e);
          const where = drop;
          setDrop(null);
          if (!v || !where) return;
          e.preventDefault();
          onChange((l) => (where === "center" ? moveTab(l, v, p.id) : split(l, p.id, where, v)));
        }}
      >
        {p.tabs.length === 0 && <EmptyPanel onPick={(v) => onChange((l) => moveOrOpen(l, v, p.id))} />}
        {mounted
          .filter((v) => p.tabs.includes(v))
          .map((v) => (
            <div key={v} role="tabpanel" id={`view-${p.id}-${v}`} aria-labelledby={`tab-${p.id}-${v}`} hidden={v !== p.active} className="absolute inset-0 overflow-auto">
              {render(v)}
            </div>
          ))}
        {drop && <DropHint side={drop} />}
      </div>
    </section>
  );
}

/** Open a view in this panel: moved here when it's open elsewhere (one copy of each). */
const moveOrOpen = (l: Layout, v: ViewId, panelId: string) => (panels(l.root).some((p) => p.tabs.includes(v)) ? moveTab(l, v, panelId) : openView(l, v, panelId));

function DropHint({ side }: { side: Side | "center" }) {
  const pos = { center: "inset-2", left: "inset-y-0 left-0 w-1/2", right: "inset-y-0 right-0 w-1/2", up: "inset-x-0 top-0 h-1/2", down: "inset-x-0 bottom-0 h-1/2" }[side];
  return <div className={cn("pointer-events-none absolute z-20 rounded-sm border-2 border-sky-400/70 bg-sky-500/15", pos)} />;
}

function ViewList({ onPick, here }: { onPick: (v: ViewId) => void; here?: Panel }) {
  const groups = [...new Set(VIEWS.map((v) => v.group))];
  return (
    <div className="flex flex-col gap-2">
      {groups.map((g) => (
        <div key={g} className="flex flex-col">
          <span className="px-2 text-[10px] tracking-wide text-muted-foreground uppercase">{g}</span>
          {VIEWS.filter((v) => v.group === g).map((v) => (
            <button key={v.id} type="button" disabled={here?.tabs.includes(v.id)} onClick={() => onPick(v.id)} className="rounded px-2 py-1 text-left text-xs hover:bg-muted disabled:opacity-40">
              {v.title}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function AddMenu({ at, here, onPick, onClose }: { at: { left: number; top: number }; here: Panel; onPick: (v: ViewId) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Open a view"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
        const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const bs = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        bs[(bs.indexOf(document.activeElement as HTMLButtonElement) + d + bs.length) % bs.length]?.focus();
      }}
      className="fixed z-50 max-h-[70vh] w-44 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-xl"
      style={at}
    >
      <ViewList here={here} onPick={onPick} />
    </div>
  );
}

function EmptyPanel({ onPick }: { onPick: (v: ViewId) => void }) {
  return (
    <div className="flex h-full flex-col items-start gap-3 overflow-auto p-4 text-sm">
      <p className="text-muted-foreground">An empty panel. Open a view in it, or drag a tab here.</p>
      <ViewList onPick={onPick} />
    </div>
  );
}
