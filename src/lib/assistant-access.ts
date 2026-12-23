import { ACCESS_FILE, accessText, parseAccess, type AssistantAccess } from "@/core/assistant-access";
import { inDesktopApp } from "./plan-store";

/**
 * What assistants may do (core/assistant-access.ts), from the desktop app: the file beside its plans, through the
 * shell's `store_*` commands. A browser has neither the file nor the MCP server.
 */
const CHANGED = "shed:assistants";
const shell = async () => (await import("@tauri-apps/api/core")).invoke;

export const loadAccess = async (): Promise<AssistantAccess> => parseAccess(await (await shell())<string | null>("store_read", { name: ACCESS_FILE }));

/** Changes it as the file has it now (an assistant may have been given a yes meanwhile), and returns it. */
export async function changeAccess(patch: Partial<AssistantAccess>): Promise<AssistantAccess> {
  const next = { ...(await loadAccess()), ...patch };
  await (await shell())("store_write", { name: ACCESS_FILE, text: accessText(next) });
  window.dispatchEvent(new Event(CHANGED));
  return next;
}

export const toggleAccess = async (k: keyof AssistantAccess) => changeAccess({ [k]: !(await loadAccess())[k] });

/** Calls back when it changed, here or by the MCP server; returns a stop function. */
export function watchAccess(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  let stop: (() => void) | null = null;
  let alive = true;
  if (inDesktopApp())
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen<string>("store-changed", (e) => e.payload === ACCESS_FILE && onChange()))
      .then((u) => (alive ? (stop = u) : u()))
      .catch(() => {});
  return () => {
    alive = false;
    window.removeEventListener(CHANGED, onChange);
    stop?.();
  };
}
