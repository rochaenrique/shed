// Component tests (vitest's "ui" project, jsdom): unmount between tests, and the few
// browser APIs jsdom doesn't have.
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "@/lib/device";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

if (!window.matchMedia)
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
if (!globalThis.ResizeObserver)
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
if (!globalThis.CSS?.escape) (globalThis as { CSS: { escape: (s: string) => string } }).CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
