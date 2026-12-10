import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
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
