import type { VersionTree } from "./history";
import { actualsToLog, LogSchema, mergeLogs, type LogEntry } from "./log";
import { PlanInputSchema, SCHEMA_VERSION } from "./schema";

/**
 * A plan on disk (TODO R4.4): the versioned setup and the append-only log.
 * The schedule is derived and never stored.
 */
export interface PlanFile {
  tree: VersionTree;
  log: LogEntry[];
  /** when this copy was exported (files only): what "since the last handoff" means */
  exportedAt?: number;
}

/** Export file, format version 2: the tree plus the log. Version 1 files (tree only) still import. */
export function exportPlanJSON(file: PlanFile, now = Date.now()): string {
  return JSON.stringify({ format: "shed-tree", version: 2, exportedAt: now, tree: file.tree, log: file.log }, null, 2);
}

export function importPlanJSON(text: string): PlanFile {
  let parsed: { format?: unknown; tree?: unknown; log?: unknown; exportedAt?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (parsed?.format !== "shed-tree" || !parsed.tree) throw new Error("This file is not a shed plan export.");
  const file = validatePlan(parsed.tree, parsed.log);
  return typeof parsed.exportedAt === "number" ? { ...file, exportedAt: parsed.exportedAt } : file;
}

/**
 * Tree + log from outside the app. Trees saved before schema v3 kept logged
 * hours inside each version; the current version's become log entries.
 */
export function validatePlan(rawTree: unknown, rawLog?: unknown): PlanFile {
  const t = rawTree as VersionTree;
  const head = t && typeof t === "object" && t.nodes ? (t.nodes[t.head]?.inputs as unknown as { schemaVersion?: number; actuals?: unknown }) : undefined;
  const legacy = head && (head.schemaVersion ?? 0) < 3 && Array.isArray(head.actuals) ? actualsToLog(head.actuals as never) : [];
  let log: LogEntry[] = [];
  if (rawLog !== undefined) {
    const r = LogSchema.safeParse(rawLog);
    if (!r.success) throw new Error(`Invalid plan file: log ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}.`);
    log = r.data;
  }
  return { tree: validateTree(rawTree), log: mergeLogs(legacy, log) };
}

/**
 * Structural + schema check of a version tree from outside the app (import,
 * storage). Every node's inputs are parsed with the plan schema, which also
 * fills defaults for fields added since the tree was written.
 */
export function validateTree(raw: unknown): VersionTree {
  const t = raw as VersionTree;
  const fail = (why: string): never => {
    throw new Error(`Invalid plan file: ${why}.`);
  };
  if (!t || typeof t !== "object" || typeof t.planId !== "string") fail("missing plan id");
  if (!t.nodes || typeof t.nodes !== "object" || Object.keys(t.nodes).length === 0) fail("no versions");
  if (!t.nodes[t.head]) fail("current version not found");
  const nodes: VersionTree["nodes"] = {};
  for (const [id, n] of Object.entries(t.nodes)) {
    if (!n || n.id !== id) fail(`version ${id} is malformed`);
    if (n.parentId !== null && !t.nodes[n.parentId]) fail(`version ${id} has a missing parent`);
    const res = PlanInputSchema.safeParse(n.inputs);
    if (!res.success) fail(`version ${id}: ${res.error.issues[0]?.path.join(".")} ${res.error.issues[0]?.message}`);
    nodes[id] = { ...n, inputs: res.data!, schemaVersion: SCHEMA_VERSION }; // older plans were migrated by the schema
  }
  const branches: Record<string, string> = {};
  for (const [name, id] of Object.entries(t.branches ?? {})) if (nodes[id]) branches[name] = id;
  const branchInfo: NonNullable<VersionTree["branchInfo"]> = {};
  for (const [name, i] of Object.entries(t.branchInfo ?? {})) if (branches[name] && i && typeof i.id === "string" && typeof i.createdAt === "number") branchInfo[name] = { id: i.id, createdAt: i.createdAt, ...(typeof i.from === "string" && { from: i.from }) };
  return {
    planId: t.planId,
    nodes,
    head: t.head,
    branches,
    ...(Object.keys(branchInfo).length > 0 && { branchInfo }),
    currentBranch: t.currentBranch && branches[t.currentBranch] ? t.currentBranch : null,
    lastChild: Object.fromEntries(Object.entries(t.lastChild ?? {}).filter(([a, b]) => nodes[a] && nodes[b])),
  };
}
