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
import { ChevronDown, ChevronRight, ListOrdered, Maximize2, Minimize2, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { formatShort } from "@/core/dates";
import { buildGraph, type GraphEdge, type GraphNode } from "@/core/graph";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { badDependency, hasChildren } from "@/core/work";
import { layoutGraph, NODE_H, NODE_W, type Box } from "@/lib/graph-layout";
import { cn } from "@/lib/utils";
import type { Mutator } from "./use-planner";

/**
 * Graph view of work (DESIGN §3.7): groups as boxes, links as arrows, laid out
 * by ELK from scratch every time (no stored positions). Drag from a node's
 * right handle to another node to make it wait; select an arrow and press
 * Delete (or click its ×) to remove a link. Clicking a node reveals it in the
 * outline. Below the desktop breakpoint the graph is view-only.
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
  expanded: boolean;
  onToggleExpand: () => void;
}

function Graph({ inputs, sched, update, selectedWork, onSelectWork, expanded, onToggleExpand }: GraphViewProps) {
  const work = inputs.work;
  const editable = useDesktop();
  const { fitView } = useReactFlow();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<{ key: string; boxes: Map<string, Box> } | null>(null);
  const [connecting, setConnecting] = useState<Ctx["connecting"]>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);

  const graph = useMemo(
    () => buildGraph(work, sched?.buckets, sched?.days.map((d) => d.date) ?? [], collapsed),
    [work, sched, collapsed],
  );
  // only the structure decides the layout; hours and statuses don't move anything
  const layoutKey = JSON.stringify([graph.nodes.map((n) => [n.id, n.kind, n.parent]), graph.edges.map((e) => [e.source, e.target])]);

  useEffect(() => {
    let alive = true;
    layoutGraph(graph.nodes, graph.edges).then((boxes) => {
      if (!alive) return;
      setLayout({ key: layoutKey, boxes });
      requestAnimationFrame(() => void fitView({ padding: 0.12, duration: 250 }));
    });
    return () => {
      alive = false;
    };
    // graph is derived from the same inputs as layoutKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, fitView]);

  // re-fit when the canvas changes size (expand / shrink)
  useEffect(() => {
    const t = setTimeout(() => void fitView({ padding: 0.12, duration: 250 }), 60);
    return () => clearTimeout(t);
  }, [expanded, fitView]);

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
        ...(n.parent && boxes.has(n.parent) ? { parentId: n.parent, extent: "parent" as const } : {}),
      };
      return n.kind === "group"
        ? [{ ...base, type: "box" as const, width: b.width, height: b.height, style: { width: b.width, height: b.height }, zIndex: -1 }]
        : [{ ...base, type: "work" as const, width: NODE_W, height: NODE_H }];
    });
  }, [graph.nodes, boxes, editable, selectedWork]);

  const edges: DepEdgeT[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    type: "dep",
    data: e as EdgeData,
    selected: e.id === selectedEdge,
    selectable: e.kind === "after",
    deletable: false,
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
          onClick={onToggleExpand}
          className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          aria-label={expanded ? "Shrink graph" : "Expand graph"}
        >
          {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          {expanded ? "Shrink" : "Expand"}
        </button>
      </div>
      <div className={cn("shed-graph relative w-full overflow-hidden rounded-md border border-border/60", expanded ? "h-[calc(100dvh-12rem)] min-h-96" : "h-[460px]")}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          forceColorMode="dark"
          nodesDraggable={false}
          nodesConnectable={editable}
          elementsSelectable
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
      )}
      title={n.name}
    >
      <Handle type="target" position={Position.Left} isConnectable={editable} className="shed-handle" />
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="size-2 shrink-0 rounded-full" style={{ background: n.color }} />
        <span className="truncate font-medium">{n.name || "(unnamed)"}</span>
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
      )}
    >
      <Handle type="target" position={Position.Left} isConnectable={editable} className="shed-handle" style={{ top: 17 }} />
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
        <span className="truncate font-medium">{n.name || "(unnamed)"}</span>
        {n.inOrder && <ListOrdered className="size-3.5 shrink-0 text-muted-foreground" aria-label="parts in order" />}
        <span className={cn("ml-auto shrink-0 tabular-nums", n.status === "short" ? "font-medium text-destructive" : "text-muted-foreground")}>
          {n.needed > 0 ? `${fmtH(n.planned)} / ${fmtH(n.needed)}` : fmtH(n.planned)}
          {n.ownTime && " · own time"}
          {n.status === "short" && ` · ${fmtH(n.short)} short`}
        </span>
      </div>
      <Handle type="source" position={Position.Right} isConnectable={editable} className="shed-handle" style={{ top: 17 }} />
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
