import { transformAsync } from "@babel/core";
import path from "node:path";
import { defineConfig, type Plugin } from "vitest/config";

/**
 * The React Compiler on the app's components, as `next build` runs it (next.config.ts: reactCompiler):
 * memoised rows (WorkRow) count on it to keep their handlers the same object across renders, so
 * component tests see what the app does. Only Babel's compiler plugin runs; esbuild still strips the types.
 */
function reactCompiler(): Plugin {
  return {
    name: "react-compiler",
    enforce: "pre",
    async transform(code, id) {
      if (!/[\\/]src[\\/]components[\\/].*\.tsx$/.test(id) || /\.test\.tsx$/.test(id)) return null;
      const out = await transformAsync(code, {
        filename: id,
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: ["typescript", "jsx"] },
        plugins: [["babel-plugin-react-compiler", {}]],
        sourceMaps: true,
      });
      return out?.code ? { code: out.code, map: out.map } : null;
    },
  };
}

// Two projects: the core (src/**/*.test.ts) on Node, fast; components and hooks
// (src/**/*.test.tsx) in jsdom with Testing Library. The engine is never started in
// component tests: they stub it.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    projects: [
      { extends: true, test: { name: "core", include: ["src/**/*.test.ts"], environment: "node" } },
      { extends: true, plugins: [reactCompiler()], test: { name: "ui", include: ["src/**/*.test.tsx"], environment: "jsdom", setupFiles: ["src/test/setup-dom.ts"] } },
    ],
  },
});
