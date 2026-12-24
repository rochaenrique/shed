"use client";

import "@xyflow/react/style.css";
import {
  BaseEdge,
  Background,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type OnConnectStart,
} from "@xyflow/react";
import { Check, ChevronDown, ChevronRight, Crosshair, Eye, EyeOff, ListOrdered, Maximize2, Minimize2, Shuffle, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { formatShort } from "@/core/dates";
import { buildGraph, type GraphEdge, type GraphNode } from "@/core/graph";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { ancestors, badDependency, hasChildren } from "@/core/work";
import { MENU_EVENT } from "@/lib/desktop-events";
import { layoutGraph, NODE_H, NODE_W, placeKey, stableLayout, type Box } from "@/lib/graph-layout";
import { nearestInDirection, type Dir, type NavBox } from "@/lib/graph-nav";
import { actionOf } from "@/logic/keymap";
import { useSwitch, useKeymap } from "./use-stores";
import { graphFollows } from "@/logic/switches";
import { useGraphFollow } from "./use-graph-follow";
import { cn } from "@/lib/utils";
import type { Mutator } from "@/logic/session";
import { setShowDone } from "@/logic/tree";
import { useShowDone } from "./use-tree-state";
import { matchesFind, useFindBox, useFindMoves } from "./view-find";

/**
 * Graph view of work (DESIGN §3.7): groups as boxes, links as arrows, laid out
 * by ELK the first time and on Re-layout; after an edit what is placed stays put (stableLayout). Drag from a node's
 * right handle to another node to make it wait; select an arrow and press
 * Delete (or click its ×) to remove a link. Clicking a node reveals it in the
 * outline. Below the desktop breakpoint the graph is view-only.
 *
 * By keys (keymap scope "grid"), the graph is one Tab stop: arrows move a cursor between items,
 * Enter opens one, Space folds a group; L starts a link from the cursor's item, then arrows and
 * Enter pick the one that waits; N / Shift+N pick the item's links, and Delete removes one.
 */

// React Flow wants record-like data
type NodeData = GraphNode & Record<string, unknown>;
type EdgeData = GraphEdge & Record<string, unknown>;
type WorkNodeT = Node<NodeData, "work">;
type BoxNodeT = Node<NodeData, "box">;
type DepEdgeT = Edge<EdgeData, "dep">;

interface Ctx {
  editable: boolean;
  /** while a link is being dragged: the nodes it may end on, plus where it started */
  connecting: { from: string; valid: Set<string> } | null;
  toggle: (id: string) => void;
  removeLinks: (e: GraphEdge) => void;
}
const GraphCtx = createContext<Ctx>({ editable: false, connecting: null, toggle: () => {}, removeLinks: () => {} });

const isElastic = (work: Work[], id: string) => {
  const w = work.find((x) => x.id === id);
  return !!w && !hasChildren(work, id) && (w.demand.kind === "share" || w.demand.kind === "fill");
};

/** Ids `id` could be linked with: as the prerequisite (dragging from its right handle) or as the waiting item (from its left). */
function validEnds(work: Work[], id: string, as: "source" | "target"): Set<string> {
  const out = new Set<string>();
  for (const w of work) {
    const [pre, post] = as === "source" ? [id, w.id] : [w.id, id];
    if (pre === post || isElastic(work, pre)) continue;
    if (work.find((x) => x.id === post)?.after?.includes(pre)) continue;
    if (!badDependency(work, post, pre)) out.add(w.id);
  }
  return out;
}

/**
 * What a search finds: a task by its own name and its groups' ("calculus exam", as in Tasks); `kept` has the groups
 * around a match too, so they don't fade.
 */
function findInWork(work: Work[], query: string): { found: Set<string>; kept: Set<string> } | null {
  if (!query) return null;
  const byId = new Map(work.map((w) => [w.id, w]));
  const found = new Set<string>();
  const kept = new Set<string>();
  for (const w of work) {
    const up = ancestors(work, w.id, byId);
    if (!matchesFind(query, w.name, ...up.map((a) => a.name))) continue;
    found.add(w.id);
    for (const x of [w, ...up]) kept.add(x.id);
  }
  return { found, kept };
}

const useDesktop = () =>
  useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(min-width: 1024px)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => false,
  );

export function GraphView(props: GraphViewProps) {
  return (
    <ReactFlowProvider>
      <Graph {...props} />
    </ReactFlowProvider>
  );
}

interface GraphViewProps {
  inputs: PlanInput;
  sched: Schedule | null;
  update: (m: Mutator, key?: string) => void;
  selectedWork: string | null;
  onSelectWork: (id: string) => void;
  expanded?: boolean;
  /** without it the graph fills its panel (dock.ts) and has no Expand button */
  onToggleExpand?: () => void;
  /** the plan: "show done" is its setting, shared with the Plan tab (use-tree-state.ts) */
  planId?: string;
}

function Graph({ inputs, sched, update, selectedWork, onSelectWork, expanded, onToggleExpand, planId }: GraphViewProps) {
  const work = inputs.work;
  const editable = useDesktop();
  const { fitView, getInternalNode } = useReactFlow();
  const km = useKeymap();
  const [cursor, setCursor] = useState<string | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [kbFocus, setKbFocus] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<{ boxes: Map<string, Box> } | null>(null);
  const [connecting, setConnecting] = useState<Ctx["connecting"]>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const follows = useSwitch(graphFollows);
  const panel = useRef<HTMLDivElement>(null);

  const showDone = useShowDone(planId);
  const graph = useMemo(
    () => buildGraph(work, sched?.buckets, sched?.days.map((d) => d.date) ?? [], collapsed, !showDone),
    [work, sched, collapsed, showDone],
  );
  // only the structure decides the layout; hours and statuses don't move anything
  const layoutKey = JSON.stringify([graph.nodes.map((n) => [n.id, n.kind, n.parent]), graph.edges.map((e) => [e.source, e.target])]);

  // The graph is laid out by ELK once (and again only on "Re-layout"). After an edit, what already
  // has a place keeps it, new items go next to their neighbours and gone ones drop out (stableLayout),
  // and the viewport stays where the user left it: it is fitted only after an ELK layout.
  const latest = useRef(graph);
  const laid = useRef(false);
  // where each node was when last seen, for the ones that come back
  const places = useRef(new Map<string, Box>());
  const [relayouts, setRelayouts] = useState(0);
  useEffect(() => {
    latest.current = graph;
  });

  useEffect(() => {
    let alive = true;
    const g = latest.current;
    layoutGraph(g.nodes, g.edges).then((boxes) => {
      if (!alive) return;
      laid.current = true;
      places.current = new Map();
      // the graph may have changed while ELK worked
      setLayout({ boxes: stableLayout(boxes, latest.current.nodes, latest.current.edges) });
      requestAnimationFrame(() => void fitView({ padding: 0.12, duration: 250 }));
    });
    return () => {
      alive = false;
    };
  }, [relayouts, fitView]);

  useEffect(() => {
    if (!laid.current) return;
    const g = latest.current;
    const was = places.current;
    setLayout((prev) => (prev ? { boxes: stableLayout(prev.boxes, g.nodes, g.edges, was) } : prev));
    // the structure decides the layout; hours and statuses don't move anything
  }, [layoutKey]);
  useEffect(() => {
    for (const n of latest.current.nodes) {
      const b = layout?.boxes.get(n.id);
      if (b) places.current.set(placeKey(n), b);
    }
  }, [layout]);

  // the palette's "Re-layout graph"
  useEffect(() => {
    const h = (e: Event) => {
      if ((e as CustomEvent<string>).detail === "graph-relayout") setRelayouts((n) => n + 1);
    };
    window.addEventListener(MENU_EVENT, h);
    return () => window.removeEventListener(MENU_EVENT, h);
  }, []);

  const removeLinks = (e: GraphEdge) =>
    update((d) => {
      for (const { from, to } of e.links) {
        const w = d.work.find((x) => x.id === to);
        if (!w?.after) continue;
        w.after = w.after.filter((x) => x !== from);
        if (w.after.length === 0) delete w.after;
      }
    });

  // Delete / Backspace removes the selected arrow (outside text fields)
  useEffect(() => {
    if (!selectedEdge || !editable) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Delete" && ev.key !== "Backspace") return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const e = graph.edges.find((x) => x.id === selectedEdge);
      if (e?.kind !== "after") return;
      ev.preventDefault();
      removeLinks(e);
      setSelectedEdge(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // the keyboard's cursor: the item picked by arrows, else the selected one, else the first
  const has = (id: string | null): id is string => !!id && graph.nodes.some((n) => n.id === id);
  const cur = has(cursor) ? cursor : has(selectedWork) ? selectedWork : (graph.nodes[0]?.id ?? null);
  const reveal = useGraphFollow(selectedWork, follows, panel, (id) => graph.nodes.find((n) => n.id === id)?.kind === "group");
  const navBoxes = (): NavBox[] =>
    graph.nodes.flatMap((n) => {
      const i = getInternalNode(n.id);
      if (!i) return [];
      const p = i.internals.positionAbsolute;
      return [{ id: n.id, x: p.x, y: p.y, width: i.measured.width ?? NODE_W, height: i.measured.height ?? NODE_H }];
    });
  const goTo = (id: string) => {
    setCursor(id);
    reveal(id);
  };
  const onGraphKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    // Delete removes the picked link here, and goes no further (not the task's Delete)
    if ((e.key === "Delete" || e.key === "Backspace") && selectedEdge && editable) {
      const edge = graph.edges.find((x) => x.id === selectedEdge);
      if (edge?.kind === "after") removeLinks(edge);
      setSelectedEdge(null);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const a = actionOf(e.nativeEvent, "grid");
    if (!a || !cur) return;
    const dir = /^grid-(left|right|up|down)$/.exec(a)?.[1] as Dir | undefined;
    if (dir) {
      const next = nearestInDirection(navBoxes(), cur, dir);
      if (next) goTo(next);
      setSelectedEdge(null);
    } else if (a === "grid-apply") {
      if (linkFrom) {
        // the cursor's item waits for the one the link started from
        if (cur !== linkFrom && validEnds(work, linkFrom, "source").has(cur)) onConnect({ source: linkFrom, target: cur, sourceHandle: null, targetHandle: null });
        setLinkFrom(null);
      } else if (e.key === " " && graph.nodes.find((n) => n.id === cur)?.kind === "group") ctx.toggle(cur);
      else onSelectWork(cur);
    } else if (a === "grid-cancel") {
      if (linkFrom) setLinkFrom(null);
      else if (selectedEdge) setSelectedEdge(null);
      else return;
    } else if (a === "graph-link") {
      if (!editable) return;
      setLinkFrom(cur);
    } else if (a === "graph-next-link" || a === "graph-prev-link") {
      const mine = graph.edges.filter((x) => x.kind === "after" && (x.source === cur || x.target === cur));
      if (!mine.length || !editable) return;
      const at = mine.findIndex((x) => x.id === selectedEdge);
      const k = at < 0 ? (a === "graph-next-link" ? 0 : mine.length - 1) : (at + (a === "graph-next-link" ? 1 : -1) + mine.length) % mine.length;
      setSelectedEdge(mine[k].id);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const linkValid = linkFrom ? validEnds(work, linkFrom, "source") : null;

  // Find in this view: what doesn't match fades, and the search goes through what does (a folded group stands for what
  // it holds); left there, the cursor is on it, and the arrows go on from it
  const box = useFindBox("graph");
  const finds = useMemo(() => findInWork(work, box.query), [work, box.query]);
  const find = useFindMoves(box, panel, {
    keys: graph.nodes.filter((n) => finds?.found.has(n.id) || (n.collapsed && finds?.kept.has(n.id))).map((n) => n.id),
    el: (id) => panel.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`),
    reveal: (id) => (reveal(id), true),
    focus: (id) => {
      panel.current?.focus();
      setSelectedEdge(null);
      goTo(id);
    },
  });

  const boxes = layout?.boxes;
  const nodes: (WorkNodeT | BoxNodeT)[] = useMemo(() => {
    if (!boxes) return [];
    return graph.nodes.flatMap((n): (WorkNodeT | BoxNodeT)[] => {
      const b = boxes.get(n.id);
      if (!b) return [];
      const base = {
        id: n.id,
        data: n as NodeData,
        position: { x: b.x, y: b.y },
        draggable: false,
        connectable: editable,
        selected: n.id === selectedWork,
        className: cn(
          "rounded-md",
          kbFocus && n.id === cur && "ring-2 ring-sky-400",
          n.id === linkFrom && "ring-2 ring-amber-400",
          kbFocus && linkValid && n.id === cur && !linkValid.has(n.id) && n.id !== linkFrom && "ring-destructive",
          finds && !finds.kept.has(n.id) && "opacity-15",
        ),
        ...(n.parent && boxes.has(n.parent) ? { parentId: n.parent, extent: "parent" as const } : {}),
      };
      return n.kind === "group"
        ? [{ ...base, type: "box" as const, width: b.width, height: b.height, style: { width: b.width, height: b.height }, zIndex: -1 }]
        : [{ ...base, type: "work" as const, width: NODE_W, height: NODE_H }];
    });
  }, [graph.nodes, boxes, editable, selectedWork, kbFocus, cur, linkFrom, linkValid, finds]);

  const edges: DepEdgeT[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    type: "dep",
    data: e as EdgeData,
    selected: e.id === selectedEdge,
    selectable: e.kind === "after",
    deletable: false,
    className: finds && !(finds.kept.has(e.source) && finds.kept.has(e.target)) ? "opacity-15" : undefined,
    zIndex: 1,
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: edgeColor(e) },
  }));

  const onConnectStart: OnConnectStart = (_, { nodeId, handleType }) => {
    if (!nodeId || !handleType) return;
    setConnecting({ from: nodeId, valid: validEnds(work, nodeId, handleType) });
  };
  const onConnect = (c: Connection) => {
    // target waits for source
    if (!c.source || !c.target || badDependency(work, c.target, c.source) || isElastic(work, c.source)) return;
    update((d) => {
      const w = d.work.find((x) => x.id === c.target);
      if (w && !w.after?.includes(c.source)) w.after = [...(w.after ?? []), c.source];
    });
  };

  const ctx: Ctx = {
    editable,
    connecting,
    toggle: (id) =>
      setCollapsed((s) => {
        const next = new Set(s);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    removeLinks,
  };

  const linkCount = work.reduce((s, w) => s + (w.after?.length ?? 0), 0);

  return (
    <GraphCtx.Provider value={ctx}>
      <div className="mb-2 flex items-start gap-3 text-[11px] text-muted-foreground">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span>
            {work.length === 0
              ? "Add work in the sidebar to see it here."
              : editable
                ? linkCount === 0
                  ? "No links yet. Drag from the dot on the right of an item to another item to make it wait."
                  : "Drag from a right dot to another item to link · click an arrow, then Delete to remove · click an item to edit it"
                : "View only on small screens; edit links in the outline."}
          </span>
          {kbFocus && (
            <span id="graph-keys-help">
              {linkFrom
                ? `Linking from “${graph.nodes.find((n) => n.id === linkFrom)?.name ?? ""}”: arrows pick the item that waits, ${km.text("grid-apply")} links, ${km.text("grid-cancel")} stops`
                : `Arrows move · Enter opens · Space folds a group${editable ? ` · ${km.text("graph-link")} links from here · ${km.text("graph-next-link")} picks its links, Delete removes` : ""}`}
            </span>
          )}
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {graph.edges.some((e) => e.critical) && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-0.5 w-4 bg-amber-400" /> critical chain (what the last item waited on)
              </span>
            )}
            {graph.edges.some((e) => e.kind === "order") && (
              <span className="flex items-center gap-1">
                <span className="inline-block w-4 border-t border-dashed border-muted-foreground" /> parts in order
              </span>
            )}
          </span>
        </div>
        <button
          type="button"
          aria-pressed={showDone}
          onClick={() => setShowDone(planId ?? "", !showDone)}
          className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted-foreground hover:text-foreground aria-pressed:text-foreground"
          title={showDone ? "Finished items show (faded): click to hide them" : "Finished items are hidden: click to show them"}
        >
          {showDone ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
          Done
        </button>
        <button
          type="button"
          onClick={() => setRelayouts((n) => n + 1)}
          className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          title="Arrange everything again (items stay where they are until you do)"
        >
          <Shuffle className="size-3.5" />
          Re-layout
        </button>
        <button
          type="button"
          onClick={() => graphFollows.set(!follows)}
          aria-pressed={follows}
          className={cn("flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs", follows ? "border-sky-400 bg-sky-400/15 font-medium text-sky-200 hover:bg-sky-400/25" : "border-border bg-card text-muted-foreground hover:text-foreground")}
          title="Graph follows selection: the graph pans to the task you select"
        >
          <Crosshair className="size-3.5" />
          Follows selection: {follows ? "on" : "off"}
        </button>
        {onToggleExpand && <button
          type="button"
          onClick={onToggleExpand}
          className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          aria-label={expanded ? "Shrink graph" : "Expand graph"}
        >
          {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          {expanded ? "Shrink" : "Expand"}
        </button>}
      </div>
      <p className="sr-only" aria-live="polite">
        {kbFocus && cur ? `${graph.nodes.find((n) => n.id === cur)?.name ?? ""}${linkFrom ? (linkValid?.has(cur) ? ", can wait for the link's start" : ", can't link here") : ""}` : ""}
      </p>
      <div
        className={cn("shed-graph relative w-full overflow-hidden rounded-md border border-border/60 outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60", !onToggleExpand ? "h-[calc(100%-3rem)] min-h-80" : expanded ? "h-[calc(100dvh-12rem)] min-h-96" : "h-[460px]")}
        ref={panel}
        role="application"
        aria-label="Graph of work"
        aria-roledescription="graph"
        tabIndex={0}
        onKeyDown={onGraphKey}
        onFocus={(e) => e.target === e.currentTarget && setKbFocus(true)}
        onBlur={() => setKbFocus(false)}
      >
        {find.bar && <div className="absolute inset-x-2 top-2 z-10">{find.bar}</div>}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          forceColorMode="dark"
          nodesDraggable={false}
          nodesConnectable={editable}
          elementsSelectable
          nodesFocusable={false}
          edgesFocusable={false}
          deleteKeyCode={null}
          minZoom={0.2}
          maxZoom={1.75}
          isValidConnection={(c) => !!connecting && (connecting.valid.has(c.target === connecting.from ? c.source : c.target))}
          onConnectStart={onConnectStart}
          onConnectEnd={() => setConnecting(null)}
          onConnect={onConnect}
          onNodeClick={(_, n) => {
            setSelectedEdge(null);
            onSelectWork(n.id);
          }}
          onEdgeClick={(_, e) => setSelectedEdge(e.data?.kind === "after" && editable ? e.id : null)}
          onPaneClick={() => setSelectedEdge(null)}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1} />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>
    </GraphCtx.Provider>
  );
}

const edgeColor = (e: GraphEdge) => (e.ignored ? "var(--color-destructive)" : e.critical ? "#fbbf24" : "var(--color-muted-foreground)");

const statusText = (n: GraphNode) => {
  switch (n.status) {
    case "unsolved":
      return "solving…";
    case "short":
      return `${fmtH(n.short)} short`;
    case "spare":
      return `spare time · gets ${fmtH(n.planned)}`;
    case "empty":
      return "no time";
    case "unscheduled":
      return "not scheduled";
    case "scheduled":
      return n.start ? `${formatShort(n.start)} → ${n.done ? formatShort(n.done) : "…"}` : "";
  }
};

function WorkNode({ data: n, selected, id }: NodeProps<WorkNodeT>) {
  const { connecting, toggle, editable } = useContext(GraphCtx);
  const dim = !!connecting && connecting.from !== id && !connecting.valid.has(id);
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col justify-center gap-0.5 rounded-md border bg-card px-2.5 text-xs shadow-sm transition-opacity",
        n.critical ? "border-amber-400/70" : "border-border",
        selected && "ring-2 ring-primary",
        dim && "opacity-25",
        n.finished && !dim && "opacity-55",
      )}
      title={n.finished ? `${n.name} (done)` : n.name}
    >
      <Handle type="target" position={Position.Left} isConnectable={editable} className="shed-handle" />
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="size-2 shrink-0 rounded-full" style={{ background: n.color }} />
        <span className={cn("truncate font-medium", n.finished && "line-through decoration-muted-foreground/60")}>{n.name || "(unnamed)"}</span>
        {n.finished && <Check className="size-3.5 shrink-0 text-emerald-400" aria-label="done" />}
        {n.collapsed && (
          <button
            type="button"
            className="nodrag ml-auto flex shrink-0 items-center rounded bg-muted px-1 text-[10px] text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              toggle(id);
            }}
            title="Show its parts"
          >
            <ChevronRight className="size-3" />
            {n.parts} parts
          </button>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 tabular-nums text-muted-foreground">
        <span>{n.needed > 0 ? `${fmtH(n.planned)} / ${fmtH(n.needed)}` : n.status === "spare" ? "" : fmtH(n.planned)}</span>
        <span className={cn("truncate", n.status === "short" && "font-medium text-destructive")}>{statusText(n)}</span>
      </div>
      <Handle type="source" position={Position.Right} isConnectable={editable} className="shed-handle" />
    </div>
  );
}

function BoxNode({ data: n, selected, id }: NodeProps<BoxNodeT>) {
  const { connecting, toggle, editable } = useContext(GraphCtx);
  const dim = !!connecting && connecting.from !== id && !connecting.valid.has(id);
  return (
    <div
      className={cn(
        "h-full w-full rounded-lg border border-dashed bg-muted/25 transition-opacity",
        n.critical ? "border-amber-400/60" : "border-muted-foreground/45",
        selected && "ring-2 ring-primary",
        dim && "opacity-40",
        n.finished && !dim && "opacity-55",
      )}
    >
      <Handle type="target" position={Position.Left} isConnectable={editable} className="shed-handle" />
      <div className="flex h-[34px] min-w-0 items-center gap-1.5 px-2 text-xs">
        <button
          type="button"
          className="nodrag flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          onClick={(e) => {
            e.stopPropagation();
            toggle(id);
          }}
          aria-label="Collapse"
          title="Collapse into one node"
        >
          <ChevronDown className="size-3.5" />
        </button>
        <span className="size-2 shrink-0 rounded-full" style={{ background: n.color }} />
        <span className={cn("truncate font-medium", n.finished && "line-through decoration-muted-foreground/60")}>{n.name || "(unnamed)"}</span>
        {n.finished && <Check className="size-3.5 shrink-0 text-emerald-400" aria-label="done" />}
        {n.inOrder && <ListOrdered className="size-3.5 shrink-0 text-muted-foreground" aria-label="parts in order" />}
        <span className={cn("ml-auto shrink-0 tabular-nums", n.status === "short" ? "font-medium text-destructive" : "text-muted-foreground")}>
          {n.needed > 0 ? `${fmtH(n.planned)} / ${fmtH(n.needed)}` : fmtH(n.planned)}
          {n.ownTime && " · own time"}
          {n.status === "short" && ` · ${fmtH(n.short)} short`}
        </span>
      </div>
      <Handle type="source" position={Position.Right} isConnectable={editable} className="shed-handle" />
    </div>
  );
}

function DepEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data, selected }: EdgeProps<DepEdgeT>) {
  const { removeLinks, editable } = useContext(GraphCtx);
  const [path, lx, ly] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const e = data!;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={16}
        style={{
          stroke: edgeColor(e),
          strokeWidth: selected ? 2.5 : e.critical ? 2 : 1.25,
          strokeDasharray: e.kind === "order" || e.ignored ? "5 4" : undefined,
          opacity: e.kind === "order" && !e.critical ? 0.7 : 1,
        }}
      />
      {(selected || e.ignored) && (
        <EdgeLabelRenderer>
          <div className="nodrag nopan pointer-events-auto absolute flex items-center gap-1" style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
            {e.ignored && <span className="rounded bg-card px-1 text-[10px] text-destructive">ignored: loop or own part</span>}
            {selected && editable && e.kind === "after" && (
              <button
                type="button"
                className="flex size-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground"
                onClick={() => removeLinks(e)}
                aria-label="Remove this link"
                title="Remove this link"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { work: WorkNode, box: BoxNode };
const edgeTypes = { dep: DepEdge };
