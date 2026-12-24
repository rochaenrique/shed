import { existsSync } from "node:fs";
import path from "node:path";
import { Linter } from "eslint";
import ts from "typescript";
import { parser } from "typescript-eslint";
import { describe, expect, it } from "vitest";
import shed from "../../scripts/layers.mjs";
import { RUNS_CORE } from "../../scripts/runs-core.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const linter = new Linter({ cwd: root });

/** What the lint says of a file with this code in this place: the ids of its messages. */
const lint = (file: string, code: string) =>
  linter
    .verify(code, [{ files: ["**/*.{ts,tsx}"], languageOptions: { parser }, plugins: { shed }, rules: { "shed/layers": "error" } }] as Linter.Config[], path.join(root, file))
    .map((m) => m.messageId ?? m.message);

describe("imports go components → logic → core", () => {
  it.each([
    ["src/core/a.ts", `import { x } from "@/logic/x";`],
    ["src/core/a.ts", `import type { X } from "../components/planner/x";`],
    ["src/core/a.ts", `type X = import("@/lib/x").X;`],
    ["src/core/a.test.ts", `import { x } from "@/logic/x";`],
    ["src/logic/a.ts", `import { x } from "@/lib/x";`],
    ["src/logic/a.ts", `import { x } from "@/components/planner/x";`],
    ["src/logic/deep/a.ts", `export * from "../../lib/x";`],
    ["src/logic/a.ts", `const x = import("../lib/x");`],
    ["src/logic/a.ts", `import x from "../../scripts/x.mjs";`],
    ["src/lib/a.ts", `import { x } from "@/components/planner/x";`],
    ["src/mcp/a.ts", `import { x } from "../lib/x";`],
    ["src/components/planner/a.tsx", `import { x } from "@/mcp/x";`],
  ])("%s: %s is an error", (file, code) => expect(lint(file, code)).toEqual(["part"]));

  it.each([
    ["src/logic/a.ts", `import { useState } from "react";`],
    ["src/logic/a.ts", `import type { ReactNode } from "react";`],
    ["src/logic/a.ts", `import { readFileSync } from "node:fs";`],
    ["src/core/a.ts", `import { invoke } from "@tauri-apps/api/core";`],
    ["src/core/a.ts", `import highs from "highs";`],
  ])("%s: %s is an error: not for every engine", (file, code) => expect(lint(file, code)).toEqual(["pack"]));

  it("a path that isn't written out can't be checked, so it is an error", () => {
    expect(lint("src/logic/a.ts", "const x = (p: string) => import(p);")).toEqual(["unknown"]);
  });

  it.each([
    ["src/logic/a.ts", `import { x } from "@/core/x"; import { y } from "./y"; import { z } from "zod";`],
    ["src/logic/a.test.ts", `import { it } from "vitest"; import { x } from "@/test/x";`],
    ["src/core/solver-node.ts", `const h = import("highs");`],
    ["src/lib/a.ts", `import { x } from "@/logic/x"; import { useState } from "react";`],
    ["src/mcp/a.ts", `import { x } from "../logic/x";`],
    ["src/components/planner/a.tsx", `import { x } from "@/logic/x"; import { y } from "@/lib/y"; import { z } from "../ui/z";`],
  ])("%s: %s is fine", (file, code) => expect(lint(file, code)).toEqual([]));
});

describe("components don't run core code", () => {
  const file = "src/components/planner/new-view.tsx";

  it("a component that isn't on the list can't", () => {
    expect(lint(file, `import { removeWork } from "@/core/work";`)).toEqual(["runs"]);
    expect(lint(file, `import { type WorkNode, removeWork } from "../../core/work";`)).toEqual(["runs"]);
    expect(lint(file, `export { removeWork } from "@/core/work";`)).toEqual(["runs"]);
    expect(lint(file, `import * as work from "@/core/work";`)).toEqual(["runs"]);
    expect(lint(file, `const work = import("@/core/work");`)).toEqual(["runs"]);
    expect(lint(file, `import { fmtH, startPlan } from "@/core/schedule";`)).toEqual(["runs"]);
  });

  it("types, and texts for dates and lengths, are fine", () => {
    expect(lint(file, `import type { PlanInput } from "@/core/schema"; import { type Schedule } from "@/core/schedule"; export type { Work } from "@/core/work";`)).toEqual([]);
    expect(lint(file, `import { formatShort } from "@/core/dates"; import { fmtH, type Schedule } from "@/core/schedule"; import { toClock } from "@/core/events";`)).toEqual([]);
  });

  it("tests may", () => expect(lint("src/components/planner/new-view.test.tsx", `import { removeWork } from "@/core/work";`)).toEqual([]));

  it("one on the list that no longer does has to come off it", () => {
    if (!RUNS_CORE.length) return;
    expect(lint(RUNS_CORE[0], `import { removeWork } from "@/core/work";`)).toEqual([]);
    expect(lint(RUNS_CORE[0], `import { formatShort } from "@/core/dates";`)).toEqual(["stale"]);
  });

  it("the list names files that exist, once each", () => {
    expect(RUNS_CORE.filter((f) => !existsSync(path.join(root, f)))).toEqual([]);
    expect(new Set(RUNS_CORE).size).toBe(RUNS_CORE.length);
    // 83 on the day it was made (23 Dec 2026). Lower this as files come off; never raise it
    expect(RUNS_CORE.length).toBeLessThanOrEqual(77);
  });
});

describe("core and logic don't use the page", () => {
  /** The words the type check of core and logic (tsconfig.logic.json) doesn't know, in this code. */
  function unknownWords(code: string): string[] {
    const { config } = ts.readConfigFile(path.join(root, "tsconfig.logic.json"), ts.sys.readFile);
    const { options } = ts.parseJsonConfigFileContent({ ...config, include: [], files: ["src/logic/any-engine.d.ts"] }, ts.sys, root);
    const file = path.join(root, "src/logic/made-up.ts").replaceAll("\\", "/");
    const host = ts.createCompilerHost(options);
    const read = host.getSourceFile;
    host.getSourceFile = (name, v, ...rest) => (name === file ? ts.createSourceFile(name, code, v) : read(name, v, ...rest));
    const program = ts.createProgram([path.join(root, "src/logic/any-engine.d.ts"), file], options, host);
    return program.getSemanticDiagnostics(program.getSourceFile(file)).map((d) => /name(?:space)? '(\w+)'/.exec(ts.flattenDiagnosticMessageText(d.messageText, " "))?.[1] ?? String(d.messageText));
  }

  it("the browser, timers and React's types are errors there; what every engine has isn't", { timeout: 30_000 }, () => {
    const page = ["window", "document", "localStorage", "indexedDB", "fetch", "setTimeout", "navigator", "requestAnimationFrame", "Buffer"];
    expect(unknownWords(`export const x = [${page.join(", ")}]; export type E = KeyboardEvent; export type R = React.ReactNode;`)).toEqual([...page, "KeyboardEvent", "React"]);
    expect(unknownWords(`export const x = structuredClone({ at: performance.now(), id: globalThis.crypto?.randomUUID?.() }); console.warn(x.at);`)).toEqual([]);
  });
});
