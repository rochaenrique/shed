import { entry, removeEntries, viewLog, type LogEntry } from "../core/log";

/** Entries of the log for what is ticked, the same from every view: hand them to the session's `record`. */

/** Finish a task on that day, or reopen it when it's done. */
export const toggleDone = (log: LogEntry[], workId: string, date: string): LogEntry[] =>
  viewLog(log).done.has(workId) ? removeEntries(log, (e) => e.kind === "done" && e.workId === workId) : [entry({ kind: "done", workId, date })];
