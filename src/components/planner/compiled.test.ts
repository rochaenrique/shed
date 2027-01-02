import { readFileSync } from "node:fs";
import { transformSync } from "@babel/core";
import { expect, it } from "vitest";

// The React Compiler skips a component it can't handle and says nothing: the app still works, but every change
// renders everything in it. It happened to the planner (a `?.` inside a `try`), and going down Tasks became slow.
it.each(["planner", "work-panel", "schedule-view", "week-view", "review-view", "review-insights", "review-parts", "review-more", "selected-frame", "task-editor", "task-fields", "event-panel", "timeline-view", "results", "slot-bar", "task-browser", "task-list", "task-name", "week-pattern", "work-tree"])("%s.tsx: the React Compiler compiles all of it", (name) => {
  const file = `src/components/planner/${name}.tsx`;
  const skipped: string[] = [];
  const logEvent = (_: unknown, e: { kind: string; fnLoc?: { start: { line: number } } | null; detail?: { reason?: string } }) => {
    if (e.kind !== "CompileSuccess") skipped.push(`line ${e.fnLoc?.start.line}: ${e.detail?.reason ?? e.kind}`);
  };
  transformSync(readFileSync(file, "utf8"), {
    filename: file,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["typescript", "jsx"] },
    plugins: [["babel-plugin-react-compiler", { panicThreshold: "none", logger: { logEvent } }]],
  });
  expect(skipped).toEqual([]);
}, 30_000);
