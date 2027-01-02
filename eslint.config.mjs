import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import shed from "./scripts/layers.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Turbopack leaves an imported call unrewritten in the update of a `for (let a, b; …)` loop: it passes tsc and
  // vitest, then throws "x is not defined" in the built app and takes the page down
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ForStatement[init.declarations.length>1] > .update CallExpression[callee.type='Identifier']",
          message: "Turbopack miscompiles this (imported calls stay unrewritten): move the update into the loop body, or use a while loop.",
        },
      ],
    },
  },
  // components → logic → core, one way (docs/app-layer-plan.md)
  { files: ["src/**/*.{ts,tsx,mts}"], plugins: { shed }, rules: { "shed/layers": "error" } },
  // the drawings are written tight, one picture to a line: an `&&` that draws is no mistake there
  { files: ["src/lib/drawings/scenes/*.js"], rules: { "@typescript-eslint/no-unused-expressions": "off" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // HiGHS WASM build, copied by scripts/copy-highs.mjs
    "public/highs/**",
    // the desktop shell's Rust build, and the desktop app's static export
    "src-tauri/target/**",
    ".next-desktop/**",
    // Playwright's output (npm run e2e)
    "test-results/**",
    "playwright-report/**",
    "src-tauri/gen/**",
  ]),
]);

export default eslintConfig;
