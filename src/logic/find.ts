import { fold } from "@/core/task-query";

/** Find in a view (components/planner/view-find.tsx): whether something with these texts is a match. The words can come in any order, in any of them. */
export function matchesFind(query: string, ...texts: (string | undefined)[]): boolean {
  const all = fold(texts.filter(Boolean).join(" "));
  return fold(query)
    .split(/\s+/)
    .every((w) => all.includes(w));
}
