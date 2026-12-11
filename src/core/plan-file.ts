import { applyDelta, diff, type Delta } from "./delta";
import { span } from "./prof";
import type { VersionNode, VersionTree } from "./history";
import { actualsToLog, LogSchema, mergeLogs, type LogEntry } from "./log";
import { PlanInputSchema, SCHEMA_VERSION, type PlanInput } from "./schema";
import { hashText } from "./replan";
import { z } from "zod";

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

/**
 * Export file, format version 3: the tree plus the log, each version stored as what changed
 * from its parent (delta.ts), with a full copy every SNAPSHOT_EVERY versions down a line and
 * wherever the change is most of the plan. 608 versions: 31 MB as v2, 1.4 MB as v3.
 * Version 2 (every version in full) and 1 (tree only) files still import.
 */
export function exportPlanJSON(file: PlanFile, now = Date.now()): string {
  const { nodes, ...rest } = file.tree;
  const parts = Object.keys(nodes).map((id) => `${JSON.stringify(id)}:${encodeNode(nodes, id)}`);
  // the nodes' JSON is cached per version, so a save encodes only the new ones
  // the stamp says every version was checked by this schema (a trusted load checks only the
  // current one): not while some are unchecked or damaged (lazy loads, see `lazyNodes`)
  const schema = Object.values(nodes).every(checked) ? schemaStamp() : "unchecked";
  const head = JSON.stringify({ format: "shed-tree", version: 3, schema, exportedAt: now, log: file.log, tree: { ...rest, nodes: NODES } });
  return head.split(JSON.stringify(NODES)).join(`{${parts.join(",")}}`);
}

/**
 * Encodes versions ahead of the next save while `more()` says there is time (idle callbacks
 * after a load), oldest first so each one's parent is ready. True once all are encoded.
 */
export function warmExport(tree: VersionTree, more: () => boolean): boolean {
  const ids = Object.keys(tree.nodes).filter((id) => !encoded.has(tree.nodes[id]));
  ids.sort((a, b) => tree.nodes[a].createdAt - tree.nodes[b].createdAt);
  for (const id of ids) {
    if (!more()) return false;
    encodeNode(tree.nodes, id);
  }
  return true;
}

const NODES = "\u0000nodes\u0000";
/** a full copy at least this often down a line of versions (a damaged delta loses at most this many) */
const SNAPSHOT_EVERY = 64;
type Encoded = { parent: unknown; depth: number; json: string };
const encoded = new WeakMap<VersionNode, Encoded>();

/** A version's JSON in a v3 file: `inputs` in full, or `d`, the delta from its parent's. */
function encodeNode(nodes: VersionTree["nodes"], id: string): string {
  // the uncached line above it first, top down (iterative: lines can be long)
  const line: VersionNode[] = [];
  for (let n: VersionNode | undefined = nodes[id]; n; n = n.parentId ? nodes[n.parentId] : undefined) {
    const e = encoded.get(n);
    const parent = n.parentId ? nodes[n.parentId] : undefined;
    if (e && e.parent === (parent ? written(parent) : null)) break;
    line.push(n);
  }
  for (let i = line.length - 1; i >= 0; i--) {
    const n = line[i];
    const parent = n.parentId ? nodes[n.parentId] : undefined;
    const up = parent ? encoded.get(parent) : undefined;
    const depth = parent && up ? up.depth + 1 : 0;
    const meta = metaOf(n);
    const inputs = written(n);
    const full = JSON.stringify(inputs);
    let json = `${JSON.stringify(meta).slice(0, -1)}${Object.keys(meta).length ? "," : ""}"inputs":${full}}`;
    let whole = true;
    if (parent && depth % SNAPSHOT_EVERY !== 0) {
      const d = JSON.stringify(diff(written(parent), inputs) ?? null);
      if (d.length < full.length / 2) {
        json = `${JSON.stringify(meta).slice(0, -1)}${Object.keys(meta).length ? "," : ""}"d":${d}}`;
        whole = false;
      }
    }
    // depth: versions since the last full copy down this line
    encoded.set(n, { parent: parent ? written(parent) : null, depth: whole ? 0 : depth, json });
  }
  return encoded.get(nodes[id])!.json;
}

/**
 * Versions read from a file but not used yet (`importPlanJSON` with `lazy`). Their `inputs` is
 * a getter: the first read rebuilds it from the file (the delta on the parent's file form) and,
 * unless the file is trusted, checks it with the plan schema; then it's a plain property.
 * Opening the January draft (952 versions): 313 ms with every version checked, ~2 ms lazily.
 */
type Status = "trusted" | "unchecked" | "ok" | "invalid";
interface Lazy {
  /** the node as in the file: `inputs` in full, or `d` from its parent's */
  raw: Record<string, unknown>;
  parent: VersionNode | null;
  status: Status;
  /** `inputs` as the file has it (before the schema check) */
  fileInputs?: unknown;
  error?: string;
}
const lazy = new WeakMap<VersionNode, Lazy>();
const isUsed = (n: VersionNode) => Object.getOwnPropertyDescriptor(n, "inputs")?.get === undefined;

/** A version's inputs as its file has them; a version made here has only its own. */
function fileInputs(n: VersionNode): unknown {
  const z = lazy.get(n);
  if (!z) return n.inputs;
  if (z.fileInputs === undefined) {
    // up to one already rebuilt (or stored in full), then back down
    const line: Lazy[] = [];
    for (let at: Lazy | undefined = z; at && at.fileInputs === undefined; at = at.parent ? lazy.get(at.parent) : undefined) {
      line.push(at);
      if ("inputs" in at.raw) break;
    }
    for (let i = line.length - 1; i >= 0; i--) {
      const l = line[i];
      if ("inputs" in l.raw) l.fileInputs = l.raw.inputs;
      else if (!l.parent) throw new Error("it has no parent to read it from");
      else l.fileInputs = applyDelta(fileInputs(l.parent), (l.raw.d ?? undefined) as Delta | undefined);
    }
  }
  return z.fileInputs;
}

/** What a save writes for a version: its file form until it's used, then its checked inputs. */
function written(n: VersionNode): unknown {
  return lazy.has(n) && !isUsed(n) ? fileInputs(n) : n.inputs;
}

/** A version's fields apart from `inputs`, without reading it. */
function metaOf(n: VersionNode): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(n)) if (k !== "inputs") out[k] = (n as unknown as Record<string, unknown>)[k];
  return out;
}

/** Checked by this schema, or trusted: what lets a save stamp the file. */
function checked(n: VersionNode): boolean {
  const z = lazy.get(n);
  return !z || z.status === "ok" || z.status === "trusted";
}

function readVersion(n: VersionNode, z: Lazy): PlanInput {
  let value: PlanInput;
  try {
    const raw = fileInputs(n);
    if (z.status === "trusted") value = raw as PlanInput;
    else {
      const r = PlanInputSchema.safeParse(raw);
      if (!r.success) throw new Error(`${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}`);
      value = r.data;
      z.status = "ok";
      n.schemaVersion = SCHEMA_VERSION; // migrated by the schema
    }
  } catch (e) {
    z.status = "invalid";
    z.error = (e as Error).message;
    throw new Error(`Invalid plan file: version ${n.id}: ${z.error}.`);
  }
  Object.defineProperty(n, "inputs", { value, writable: true, enumerable: true, configurable: true });
  return value;
}

/** The file's versions, each read and checked when first used (see `Lazy`). */
function lazyNodes(raw: Record<string, unknown>, trusted: boolean): Record<string, VersionNode> {
  const nodes: Record<string, VersionNode> = {};
  for (const [id, r] of Object.entries(raw)) {
    const rn = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const n = {} as VersionNode;
    for (const [k, v] of Object.entries(rn)) if (k !== "inputs" && k !== "d") (n as unknown as Record<string, unknown>)[k] = v;
    const z: Lazy = { raw: rn, parent: null, status: trusted ? "trusted" : "unchecked" };
    lazy.set(n, z);
    Object.defineProperty(n, "inputs", { get: () => readVersion(n, z), enumerable: true, configurable: true });
    nodes[id] = n;
  }
  for (const n of Object.values(nodes)) lazy.get(n)!.parent = typeof n.parentId === "string" ? (nodes[n.parentId] ?? null) : null;
  return nodes;
}

/**
 * Reads and checks the versions a lazy load left unread, while `more()` says there is time
 * (idle callbacks after a load). `done` once none is left; `damaged`: the ones that failed,
 * kept in the file as they were (and the file not stamped as checked) until fixed.
 */
export function checkVersions(tree: VersionTree, more: () => boolean): { done: boolean; damaged: { id: string; error: string }[] } {
  const damaged: { id: string; error: string }[] = [];
  let done = true;
  let did = 0;
  for (const n of Object.values(tree.nodes)) {
    const z = lazy.get(n);
    if (!z || isUsed(n) || z.status === "trusted") continue;
    if (z.status === "invalid") {
      damaged.push({ id: n.id, error: z.error ?? "" });
      continue;
    }
    // at least one per call, so a step always gets somewhere (an idle callback can start out of time)
    if (did > 0 && !more()) {
      done = false;
      break;
    }
    did++;
    try {
      void n.inputs;
    } catch {
      damaged.push({ id: n.id, error: z.error ?? "" });
    }
  }
  return { done, damaged };
}

/** A v3 tree's versions, each with its inputs again (shared with its parent's where unchanged). */
function decodeNodes(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, Record<string, unknown>> = {};
  const node = (id: string) => raw[id] as Record<string, unknown> | undefined;
  for (const id of Object.keys(raw)) {
    if (out[id]) continue;
    // up to a version already decoded (or one stored in full), then back down
    const line: string[] = [];
    for (let at: string | null = id; at !== null && !out[at]; ) {
      const n = node(at);
      if (!n) throw new Error(`Invalid plan file: version ${at} is missing.`);
      line.push(at);
      if ("inputs" in n || line.length > Object.keys(raw).length) break;
      at = typeof n.parentId === "string" ? n.parentId : null;
    }
    for (let i = line.length - 1; i >= 0; i--) {
      const n = node(line[i])!;
      if ("inputs" in n) {
        out[line[i]] = n;
        continue;
      }
      const parent = typeof n.parentId === "string" ? out[n.parentId] : undefined;
      if (!parent) throw new Error(`Invalid plan file: version ${line[i]} has no parent to read it from.`);
      const { d, ...meta } = n;
      try {
        out[line[i]] = { ...meta, inputs: applyDelta(parent.inputs, (d ?? undefined) as Delta | undefined) };
      } catch (e) {
        throw new Error(`Invalid plan file: version ${line[i]}: ${(e as Error).message}.`);
      }
    }
  }
  return out;
}

/**
 * Which plan schema wrote a file: its version and a hash of its shape. A file the app keeps
 * for itself (IndexedDB) with the stamp of this build had every version parsed by this same
 * schema, so a load checks only the current one with it (`trusted`); all versions are
 * still checked for structure. 608 versions: 435 → ~10 ms in the app (replan-perf.md §9).
 */
export function schemaStamp(): string {
  return (stamp ??= `${SCHEMA_VERSION}:${hashText(JSON.stringify(z.toJSONSchema(PlanInputSchema, { unrepresentable: "any", io: "input" })))}`);
}
let stamp: string | undefined;

/** `trusted`: the app's own copy (never a file from outside: those are always checked in full). */
export function importPlanJSON(text: string, { trusted = false, lazy: lazyLoad = false } = {}): PlanFile {
  let parsed: { format?: unknown; tree?: unknown; log?: unknown; exportedAt?: unknown };
  try {
    parsed = span("load.JSON.parse", () => JSON.parse(text));
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (parsed?.format !== "shed-tree" || !parsed.tree) throw new Error("This file is not a shed plan export.");
  const known = trusted && (parsed as { schema?: unknown }).schema === schemaStamp();
  // file format 3 only: older ones keep the full check (and their schema-v2 migration)
  if ((lazyLoad || known) && (parsed as { version?: unknown }).version === 3) {
    // only the current version is read and checked now; the rest when used (`lazyNodes`)
    const t = parsed.tree as { nodes?: unknown };
    if (!t.nodes || typeof t.nodes !== "object") throw new Error("Invalid plan file: no versions.");
    parsed.tree = { ...t, nodes: span("load.decode", () => lazyNodes(t.nodes as Record<string, unknown>, known)) };
    const file = span("load.validate", () => validatePlan(parsed.tree, parsed.log, true));
    return typeof parsed.exportedAt === "number" ? { ...file, exportedAt: parsed.exportedAt } : file;
  }
  if ((parsed as { version?: unknown }).version === 3) {
    const t = parsed.tree as { nodes?: unknown };
    if (!t.nodes || typeof t.nodes !== "object") throw new Error("Invalid plan file: no versions.");
    parsed.tree = { ...t, nodes: span("load.decode", () => decodeNodes(t.nodes as Record<string, unknown>)) };
  }
  const file = span("load.validate", () => validatePlan(parsed.tree, parsed.log, known));
  return typeof parsed.exportedAt === "number" ? { ...file, exportedAt: parsed.exportedAt } : file;
}

/**
 * Tree + log from outside the app. Trees saved before schema v3 kept logged
 * hours inside each version; the current version's become log entries.
 */
export function validatePlan(rawTree: unknown, rawLog?: unknown, headOnly = false): PlanFile {
  const t = rawTree as VersionTree;
  const head = t && typeof t === "object" && t.nodes ? (t.nodes[t.head]?.inputs as unknown as { schemaVersion?: number; actuals?: unknown }) : undefined;
  const legacy = head && (head.schemaVersion ?? 0) < 3 && Array.isArray(head.actuals) ? actualsToLog(head.actuals as never) : [];
  let log: LogEntry[] = [];
  if (rawLog !== undefined) {
    const r = LogSchema.safeParse(rawLog);
    if (!r.success) throw new Error(`Invalid plan file: log ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}.`);
    log = r.data;
  }
  return { tree: validateTree(rawTree, headOnly), log: mergeLogs(legacy, log) };
}

/**
 * Structural + schema check of a version tree from outside the app (import,
 * storage). Every node's inputs are parsed with the plan schema, which also
 * fills defaults for fields added since the tree was written. `headOnly`: only the current
 * version is parsed (the others were written by this schema: see schemaStamp).
 */
export function validateTree(raw: unknown, headOnly = false): VersionTree {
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
    if (headOnly && id !== t.head) {
      nodes[id] = n;
      continue;
    }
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
