// Copies the HiGHS WASM build into public/ so the classic solver worker can load it.
//
// By default it's the npm package's. SHED_HIGHS_WASM=<folder with highs.js and highs.wasm>
// copies another build with the same API instead, such as the shed-solver fork's
// (shed-solver: tools/build-wasm.sh highs build/wasm-fork). Run it again without the variable
// to go back: `node scripts/copy-highs.mjs`.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const custom = process.env.SHED_HIGHS_WASM;
const dir = custom ? path.resolve(custom) : path.dirname(require.resolve("highs"));
for (const f of ["highs.js", "highs.wasm"]) {
  if (!existsSync(path.join(dir, f))) throw new Error(`no ${f} in ${dir}`);
}
const out = path.join(import.meta.dirname, "..", "public", "highs");
mkdirSync(out, { recursive: true });
for (const f of ["highs.js", "highs.wasm"]) copyFileSync(path.join(dir, f), path.join(out, f));
console.log(`copied HiGHS to public/highs (from ${custom ? dir : "the npm package"})`);
