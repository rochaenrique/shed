import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { Work } from "@/core/schema";
import { removeTasks } from "./task-edits";

const task = (id: string, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...more });

it("a task deleted takes what was fixed in it, in its parts and in each time a repeat comes round", () => {
  const d = emptyPlan("2026-12-07");
  d.work = [task("notes", { repeat: { every: 7 } }), task("so", { demand: { kind: "fixed", hours: 0 } }), task("lab", { parent: "so" }), task("other")];
  d.locks = ["notes", "notes@2026-12-07", "notes@2026-12-14", "lab", "other", "other@2026-12-07"].map((workId) => ({ workId, date: "2026-12-14", start: "09:00", hours: 1 }));
  removeTasks(d, ["notes", "so"]);
  expect([d.work.map((w) => w.id), d.locks.map((l) => l.workId)]).toEqual([["other"], ["other", "other@2026-12-07"]]);
});
