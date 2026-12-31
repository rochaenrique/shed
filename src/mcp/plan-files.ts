/**
 * The desktop app's plan files, from Node (the MCP server). The same folder
 * and format as the app's shell (`src-tauri/src/store.rs`): `meta.json` names
 * the last plan, each plan is `<planId>.shed.json` in the export format.
 * Writes replace the file in one step, so the app (which watches the folder)
 * never reads half a plan.
 */
import { closeSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { ACCESS_FILE, accessText, parseAccess, type AssistantAccess } from "../core/assistant-access";
import { parseTimerFile, TIMER_FILE, type TimerKept } from "../logic/timer-file";
import { exportPlanJSON, importPlanJSON, type PlanFile } from "../core/plan-file";

/** `SHED_PLANS_DIR`, else where the desktop app (identifier com.erb.shed) keeps them on this system. */
export function plansDir(): string {
  if (process.env.SHED_PLANS_DIR) return process.env.SHED_PLANS_DIR;
  const id = "com.erb.shed";
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"), id, "plans");
  if (process.platform === "darwin") return path.join(homedir(), "Library", "Application Support", id, "plans");
  return path.join(process.env.XDG_DATA_HOME ?? path.join(homedir(), ".local", "share"), id, "plans");
}

export interface OpenPlan {
  file: PlanFile;
  path: string;
}

/** The plan the app last had open (else the newest plan file). */
export function readCurrentPlan(dir = plansDir()): OpenPlan {
  let name: string | undefined;
  try {
    const meta = JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf8")) as { lastPlanId?: string };
    if (meta.lastPlanId) name = `${meta.lastPlanId}.shed.json`;
  } catch {
    // no pointer: the newest file
  }
  if (!name) {
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith(".shed.json") && !f.startsWith("."));
    } catch {
      // no folder yet
    }
    name = files.sort((a, b) => statSync(path.join(dir, b)).mtimeMs - statSync(path.join(dir, a)).mtimeMs)[0];
  }
  if (!name) throw new Error(`No plan in ${dir}. Open the shed desktop app once (it saves its plan there), or set SHED_PLANS_DIR.`);
  const p = path.join(dir, name);
  // only the current version checked now: a tool reads and edits that one; the others are written back as read
  const { tree, log } = importPlanJSON(readFileSync(p, "utf8"), { lazy: true });
  return { file: { tree, log }, path: p };
}

export const writePlan = (p: string, file: PlanFile): void => writeWhole(p, exportPlanJSON({ tree: file.tree, log: file.log }));

/** What assistants may do (core/assistant-access.ts), as the file says now. */
export function readAccess(dir = plansDir()): AssistantAccess {
  try {
    return parseAccess(readFileSync(path.join(dir, ACCESS_FILE), "utf8"));
  } catch {
    return parseAccess(null);
  }
}

export const writeAccess = (a: AssistantAccess, dir = plansDir()): void => writeWhole(path.join(dir, ACCESS_FILE), accessText(a));

/** The timer as the app or an earlier call left it (logic/timer-file.ts); empty: never on. */
export function readTimer(dir = plansDir()): TimerKept {
  try {
    return parseTimerFile(readFileSync(path.join(dir, TIMER_FILE), "utf8")) ?? {};
  } catch {
    return {};
  }
}

export const writeTimer = (text: string, dir = plansDir()): void => writeWhole(path.join(dir, TIMER_FILE), text);

/** Writes a file in one step (a hidden temp file, then renamed over it). */
function writeWhole(p: string, text: string): void {
  const tmp = path.join(path.dirname(p), `.${path.basename(p)}.tmp`);
  try {
    writeFileSync(tmp, text);
    const fd = openSync(tmp, "r+");
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, p);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
