"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";
import type { Lits } from "@/logic/lit";

const Search = createContext<Lits | null>(null);

/** What is searched around these names: they light up the letters that match (`by`: logic/lit.ts; null: nothing searched). */
export const LitSearch = ({ by, children }: { by: Lits | null; children: ReactNode }) => <Search value={by}>{children}</Search>;

/** Keeps what `make` gives while the search stays the same, so only a new search draws the names again. */
export const useLits = (make: () => Lits | null, search: readonly unknown[]) =>
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  useMemo(make, search);

/** A name in a list or a view, with the letters the search around it matched lit up. `project`: a project's or a group's. */
export function Lit({ text, project = false, by }: { text: string; project?: boolean; by?: Lits | null }) {
  const around = useContext(Search);
  const lits = by === undefined ? around : by;
  const spans = lits ? (project ? lits.project : lits.name)(text) : [];
  if (!spans.length) return text;
  const out: ReactNode[] = [];
  let i = 0;
  for (const [a, b] of spans) {
    if (a > i) out.push(text.slice(i, a));
    out.push(
      <mark key={a} className="lit">
        {text.slice(a, b)}
      </mark>,
    );
    i = b;
  }
  if (i < text.length) out.push(text.slice(i));
  return out;
}
