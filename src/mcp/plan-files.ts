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

/** Writes a plan file in one step (a hidden temp file, then renamed over it). */
export function writePlan(p: string, file: PlanFile): void {
  const tmp = path.join(path.dirname(p), `.${path.basename(p)}.tmp`);
  try {
    writeFileSync(tmp, exportPlanJSON({ tree: file.tree, log: file.log }));
    const fd = openSync(tmp, "r+");
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, p);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
