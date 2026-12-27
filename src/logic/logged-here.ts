import type { LogEntry } from "@/core/log";

/**
 * Which log entries were made here, by somebody pressing something: not what came from another device, an assistant or
 * a file, nor what Undo and Redo put back. The progress animation plays for these alone, each once (progress-play.ts):
 * an entry that is taken is forgotten, so a plan opened again doesn't log it again.
 */
const KEPT = 400;
let ids: string[] = [];
export const noteLogged = (entries: LogEntry[]) => void (ids = [...ids, ...entries.map((e) => e.id)].slice(-KEPT));
/** Those of them that were made here. */
export function takeLogged(entries: LogEntry[]): LogEntry[] {
  const mine = entries.filter((e) => ids.includes(e.id));
  if (mine.length) ids = ids.filter((id) => !mine.some((e) => e.id === id));
  return mine;
}
