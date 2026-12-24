/**
 * Which part of the app may import which: the lint rule `shed/layers` (docs/app-layer-plan.md, "Where it ends up").
 * Imports go one way, components → logic → core, so everything shed knows and does runs without React or a page.
 * That `core` and `logic` don't use the page itself is checked by their own type check (tsconfig.logic.json).
 */
import path from "node:path";
import { RUNS_CORE } from "./runs-core.mjs";

/** The parts of src/ each part may import, itself aside. A single file is allowed by its path. A part that isn't here (app, test) may import any. */
const MAY = {
  core: ["sync/ids"],
  logic: ["core"],
  lib: ["core", "logic", "sync"],
  sync: ["core", "lib"],
  server: ["core", "sync", "lib"],
  mcp: ["core", "logic"],
  components: ["core", "logic", "lib", "sync"],
};

/** The packages core and logic may use: those that run in any JavaScript engine. A file's own are under its path. */
const PACKAGES = { core: ["zod"], logic: ["zod"], "core/solver-node": ["highs"] };

/** What a component may run of core: texts for dates, lengths and times of day, and measuring. All of a file, or those names. The rest goes through logic. */
const TEXTS = { prof: true, dates: true, duration: true, "time-math": true, "due-time": ["withTime"], schedule: ["fmtH", "fmtMin"], events: ["toClock", "toMinutes"], "time-range": true };

/** Tests that look at a part above their own. */
const TEST_LOOKS_UP = { "core/palette.test": ["components", "logic"] };

const TEST = /\.test$/;
const bare = (p) => p.replace(/\.[cm]?[jt]sx?$/, "");
const partOf = (p) => p.split("/")[0];
const within = (list, p) => list.includes(partOf(p)) || list.includes(p);

/** Where an import goes, as a path under src/ without its ending; `null` for a package, "../…" for a file outside src/. */
function target(file, source) {
  if (source.startsWith("@/")) return bare(path.posix.normalize(source.slice(2)));
  if (source.startsWith(".")) return bare(path.posix.join(path.posix.dirname(file), source));
  return null;
}

/** The names an import or a re-export takes for running, not only as types. */
function namesRun(node) {
  if (node.type === "ImportExpression" || node.type === "ExportAllDeclaration") return node.exportKind === "type" ? [] : ["*"];
  if (node.type === "TSImportType" || node.importKind === "type" || node.exportKind === "type") return [];
  if (node.type === "ImportDeclaration" && !node.specifiers.length) return ["*"];
  return node.specifiers
    .filter((s) => s.importKind !== "type" && s.exportKind !== "type")
    .map((s) => (s.type === "ImportSpecifier" ? s.imported.name : s.type === "ExportSpecifier" ? s.local.name : "*"));
}

const rule = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      part: "src/{{from}} can't import {{to}}: imports go components → logic → core (scripts/layers.mjs).",
      pack: "src/{{from}} can't use the package {{to}}: it has to run in any JavaScript engine (scripts/layers.mjs).",
      unknown: "src/{{from}} can only import a path written out, so it can be checked.",
      runs: "A component can't run core's {{names}}: put it in src/logic. If it is only a type, import it as `type` (scripts/layers.mjs).",
      stale: "This component no longer runs core code: take it off the list in scripts/runs-core.mjs.",
    },
  },
  create(context) {
    const rel = path.relative(context.cwd, context.filename).replaceAll("\\", "/");
    if (!rel.startsWith("src/")) return {};
    const file = bare(rel.slice(4));
    const from = partOf(file);
    const test = TEST.test(file);
    const strict = from === "core" || from === "logic";
    const listed = RUNS_CORE.includes(rel);
    let runs = false;

    function check(node, source) {
      if (!source) return;
      if (typeof source.value !== "string") {
        if (strict && !test) context.report({ node: source, messageId: "unknown", data: { from } });
        return;
      }
      const to = target(file, source.value);
      if (to === null) {
        const allowed = [...(PACKAGES[from] ?? []), ...(PACKAGES[file] ?? [])];
        if (strict && !test && !allowed.includes(source.value)) context.report({ node: source, messageId: "pack", data: { from, to: source.value } });
        return;
      }
      if (to.startsWith("../")) {
        if (strict && !test) context.report({ node: source, messageId: "part", data: { from, to: source.value } });
        return;
      }
      const allowed = [from, ...(MAY[from] ?? []), ...(test ? ["test", ...(TEST_LOOKS_UP[file] ?? [])] : [])];
      if (MAY[from] && !within(allowed, to)) {
        context.report({ node: source, messageId: "part", data: { from, to: `src/${partOf(to)}` } });
        return;
      }
      if (from !== "components" || test || partOf(to) !== "core") return;
      const texts = TEXTS[to.slice(5)] ?? [];
      const names = texts === true ? [] : namesRun(node).filter((n) => !texts.includes(n));
      if (!names.length) return;
      runs = true;
      if (!listed) context.report({ node: source, messageId: "runs", data: { names: names.join(", ") === "*" ? to.slice(5) : names.join(", ") } });
    }

    const from_ = (node) => check(node, node.source);
    return {
      ImportDeclaration: from_,
      ExportNamedDeclaration: from_,
      ExportAllDeclaration: from_,
      ImportExpression: from_,
      TSImportType: (node) => check(node, node.source ?? node.argument?.literal),
      "Program:exit"(node) {
        if (listed && !runs) context.report({ node, messageId: "stale" });
      },
    };
  },
};

const plugin = { rules: { layers: rule } };
export default plugin;
