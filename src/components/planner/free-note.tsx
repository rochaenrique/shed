import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { FreeAnswer } from "@/logic/free-check";
import { freeNote } from "@/logic/free-note";

/** The status bar's free time (logic/free-note.ts); a click opens Review, with every deadline. */
export function FreeNote({ inputs, sched, log, today, minute, answer, onClick }: { inputs: PlanInput; sched: Schedule; log: LogEntry[]; today: string; minute: number; answer?: FreeAnswer; onClick: () => void }) {
  const note = freeNote(inputs, sched, log, today, minute, answer);
  if (!note) return null;
  return (
    <button type="button" data-testid="free" data-checked={note.checked || undefined} onClick={onClick} title={note.title} className={`${note.tight ? "text-amber-200/90 hover:text-amber-100" : "text-emerald-300/90 hover:text-emerald-200"} text-left tabular-nums`}>
      {note.text}
    </button>
  );
}
