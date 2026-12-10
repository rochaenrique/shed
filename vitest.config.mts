import { defineConfig } from "vitest/config";
import path from "node:path";

// Two projects: the core (src/**/*.test.ts) on Node, fast; components and hooks
// (src/**/*.test.tsx) in jsdom with Testing Library. The engine is never started in
// component tests: they stub it.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    projects: [
      { extends: true, test: { name: "core", include: ["src/**/*.test.ts"], environment: "node" } },
      { extends: true, test: { name: "ui", include: ["src/**/*.test.tsx"], environment: "jsdom", setupFiles: ["src/test/setup-dom.ts"] } },
    ],
  },
});
