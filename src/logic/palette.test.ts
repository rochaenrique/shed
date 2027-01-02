import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMMANDS, JUMP_SIDEBAR } from "./commands";
import { ranked, readDate, readPrefix, score } from "@/core/palette";

describe("command palette", () => {
  it("reads the prefixes", () => {
    expect(readPrefix(">undo")).toEqual({ scope: "commands", text: "undo" });
    expect(readPrefix("  > no class Dec 8")).toEqual({ scope: "commands", text: "no class Dec 8" });
    expect(readPrefix("/essay")).toEqual({ scope: "results", text: "essay" });
    expect(readPrefix(">$ priority 2")).toEqual({ scope: "task", text: "priority 2" });
    expect(readPrefix("$p2")).toEqual({ scope: "task", text: "p2" });
    expect(readPrefix("essay #RC")).toEqual({ scope: "all", text: "essay #RC" });
  });

  it("ranks the name's start first, then a word's start, then keywords and close spellings", () => {
    expect(score("und", "Undo")).toBeGreaterThan(score("und", "Fold or unfold the sidebar"));
    expect(score("changes", "Known changes")).toBeGreaterThan(0);
    expect(score("exceptions", "Known changes", "exceptions trip")).toBeGreaterThan(0);
    expect(score("sheduel", "Schedule")).toBeGreaterThan(0);
    expect(score("zzz", "Schedule")).toBe(0);
    expect(ranked(COMMANDS, "undo", (c) => [c.title, c.keywords])[0].id).toBe("undo-plan");
    expect(ranked(COMMANDS, "deshacer", (c) => [c.title, c.keywords])[0].id).toBe("undo-plan");
    // a file to open is no view to open
    expect(ranked(COMMANDS, "open events", (c) => [c.title, c.keywords]).map((c) => c.id)).not.toContain("ics-in");
    expect(ranked(COMMANDS, "calendar import", (c) => [c.title, c.keywords])[0].id).toBe("ics-in");
  });

  it("reads a day to open", () => {
    expect(readDate("Dec 12", "2026-12-09")).toBe("2026-12-12");
    expect(readDate("go to fri", "2026-12-09")).toBe("2026-12-11");
    expect(readDate("tomorrow", "2026-12-09")).toBe("2026-12-10");
    expect(readDate("essay plan draft", "2026-12-09")).toBeNull();
  });

  it("every command has its own id, and every jump has its section", () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const jumps = ids.filter((id) => id.startsWith("jump-")).map((id) => id.slice(5));
    expect(jumps.sort()).toEqual([...JUMP_SIDEBAR].sort());
    const dir = "src/components/planner";
    const src = readdirSync(dir)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => readFileSync(`${dir}/${f}`, "utf8"))
      .join("\n");
    for (const j of JUMP_SIDEBAR) expect(src).toContain(`data-jump="${j}"`);
  });
});

describe("palette rows", async () => {
  const { paletteRows, actionRows } = await import("./palette-rows");
  const { studentExample } = await import("@/core/examples");
  const inputs = studentExample("2026-12-07");
  inputs.events.push({ id: "ev-stats", title: "Statistics lecture", category: "class", start: "10:00", end: "12:00", weekdays: [1, 3] });
  const calls: string[] = [];
  const ctx = {
    inputs,
    log: [],
    today: "2026-12-09",
    update: () => void calls.push("update"),
    record: () => void calls.push("record"),
    close: () => void calls.push("close"),
    say: (t: string) => void calls.push(`say ${t}`),
    onFind: () => void calls.push("find"),
    onShowDay: () => void calls.push("day"),
    onOpenEvent: () => void calls.push("event"),
  };

  it("a schedule line only after >, applied by Enter", () => {
    const ev = inputs.events.find((e) => e.id === "ev-stats")!;
    const cmd = paletteRows("commands", "away Dec 24 - Dec 26", ctx);
    expect(cmd[0].key).toBe("sched-line");
    cmd[0].onPick();
    expect(calls).toContain("update");
    expect(paletteRows("all", "away Dec 24 - Dec 26", ctx).some((r) => r.key === "sched-line")).toBe(false);
    // events and projects come with the tasks, not with >
    expect(paletteRows("all", ev.title, ctx).some((r) => r.key === `e-${ev.id}`)).toBe(true);
    expect(paletteRows("commands", ev.title, ctx).some((r) => r.key.startsWith("e-"))).toBe(false);
    // commands found by name show mixed in; / leaves them out
    expect(paletteRows("all", "undo", ctx).some((r) => r.key === "c-undo-plan")).toBe(true);
    expect(paletteRows("results", "undo", ctx).some((r) => r.key.startsWith("c-"))).toBe(false);
  });

  it("actions for a task", () => {
    const w = inputs.work.find((x) => !inputs.work.some((y) => y.parent === x.id) && !x.repeat)!;
    const rows = actionRows(w, null, "", ctx, () => void calls.push("back"));
    expect(rows.map((r) => r.key)).toEqual(expect.arrayContaining(["a-find", "a-done", "a-week", "a-delete"]));
    rows.find((r) => r.key === "a-done")!.onPick();
    expect(calls).toContain("record");
    expect(calls).toContain("back");
    expect(actionRows(w, null, "backlog", ctx, () => {}).map((r) => r.key)).toEqual(["a-st-backlog"]);
  });
});
