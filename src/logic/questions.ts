import { createListeners } from "./device";

/**
 * The app's own questions and notes: one at a time, shown by whatever UI there is (confirm.tsx, in the middle of the
 * window), answered with `answerQuestion`. `confirmIt` resolves true for OK, false for Cancel or Esc; `tellIt` shows a
 * note with OK.
 */
export interface Question {
  title: string;
  message?: string;
  ok?: string;
  cancel?: string | null;
  danger?: boolean;
  /** several ways to go on, one under the other, each saying what it does (chooseIt) */
  choices?: Choice[];
  resolve: (ok: boolean, choice?: string) => void;
}
export interface Choice {
  key: string;
  label: string;
  hint?: string;
}

let open: Question | null = null;
const { subscribe, changed } = createListeners();
export const onQuestion = subscribe;
export const openQuestion = () => open;
const set = (q: Question | null) => {
  open = q;
  changed();
};
export function answerQuestion(ok: boolean, choice?: string) {
  const q = open;
  if (!q) return;
  set(null);
  q.resolve(ok, choice);
}

export function confirmIt(o: Omit<Question, "resolve">): Promise<boolean> {
  return new Promise((resolve) => {
    // a question still open is answered "no" by the new one
    open?.resolve(false);
    set({ ...o, resolve });
  });
}

/** A question with more than one way to go on: the key of the one picked (the first has the focus), null for Cancel or Esc. */
export function chooseIt(o: { title: string; message?: string; choices: Choice[] }): Promise<string | null> {
  return new Promise((resolve) => {
    open?.resolve(false);
    set({ ...o, resolve: (ok, choice) => resolve(ok ? (choice ?? null) : null) });
  });
}

/** Deleting a task (or several): the same question everywhere. */
export const confirmDelete = (what: string, inside: boolean, n = 1) =>
  confirmIt({
    title: n > 1 ? `Delete these ${n} tasks?` : `Delete “${what}”?`,
    message: `${inside ? (n > 1 ? "Everything inside them goes too. " : "Everything inside it goes too. ") : ""}Undo brings ${n > 1 ? "them" : "it"} back.`,
    ok: "Delete",
    danger: true,
  });

export const tellIt = (title: string, message?: string) => confirmIt({ title, message, ok: "OK", cancel: null }).then(() => undefined);

// ---- values asked for

export interface AskField {
  label: string;
  /** for "range": "HH:MM-HH:MM" */
  value: string;
  type?: "text" | "time" | "date" | "number" | "range";
  placeholder?: string;
}
/** One or a few values asked for at once (ask.tsx). */
export interface Asked {
  title: string;
  hint?: string;
  fields: AskField[];
  ok?: string;
  /** a message for values that can't be used; null when they're fine */
  check?: (values: string[]) => string | null;
}
/** Resolves with the values, or null when cancelled. */
export type AskFor = (o: Asked) => Promise<string[] | null>;
