/**
 * What `core` and `logic` may use beyond the JavaScript language: things every place they run in has or can easily be
 * given (a browser, Node, a worker, a small engine inside a native app). Their own type check (tsconfig.logic.json)
 * knows only these, so `window`, `document`, `localStorage`, `fetch` or a timer there is an error. The main type check
 * leaves this file out: it has the browser's and Node's own types.
 *
 * Need something that isn't here? Have it passed in, as storage, the engine, the clock and settings are.
 */
declare function structuredClone<T>(value: T): T;
declare function atob(text: string): string;
declare function btoa(text: string): string;

declare const performance: { now(): number };
declare const console: Record<"debug" | "log" | "warn" | "error", (...what: unknown[]) => void>;

declare class TextEncoder {
  encode(text: string): Uint8Array;
}
declare class TextDecoder {
  constructor(encoding?: string, options?: { fatal?: boolean });
  decode(bytes: Uint8Array): string;
}

/* eslint-disable no-var */
// not everywhere: code that uses these has to do without them (`var`, so `globalThis.crypto` is typed too)
declare var crypto: { randomUUID?(): string } | undefined;
declare var process: { env?: Record<string, string | undefined> } | undefined;
