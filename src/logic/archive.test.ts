import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { archiveAfter, archiveFinished, archiveList, deleteArchived, livePlan, readArchiveDays, restoreArchived } from "./archive";

const TODAY = "2027-01-20";
const task = (id: string, name: string, more: Partial<Work> = {}): Work => ({ id, name, color: "#888888", demand: { kind: "fixed", hours: 0 }, ...more });
const plan = (): PlanInput => ({ ...emptyPlan("2026-12-07"), work: [task("p", "Thesis"), task("ch", "Chapter one", { parent: "p" }), task("q", "Taxes"), task("r", "Still open")], locks: [{ workId: "ch@2026-12-08", date: "2026-12-08", hours: 1 }] as PlanInput["locks"] });
const log: LogEntry[] = [
  { id: "1", at: 1, kind: "done", workId: "q", date: "2026-12-01" },
  { id: "2", at: 2, kind: "done", workId: "p", date: "2026-12-10" },
  { id: "3", at: 3, kind: "checkin", workId: "ch@2026-12-08", date: "2026-12-08", hours: 2, block: "day" },
];

it("the last finished first, found by what was in it, with the hours of its parts", () => {
  const list = archiveList(plan(), log, TODAY);
  expect(list.rows("").map((x) => [x.name, x.meta])).toEqual([["Thesis", "1 part · 2h spent · finished Dec 10 2026"], ["Taxes", "finished Dec 1 2026"]]);
  const [found] = list.rows("CHAPTER");
  expect(found.id).toBe("p");
  expect(found.inside()).toEqual([{ id: "ch", name: "Chapter one", hours: 2 }]);
  expect(livePlan(plan(), log, TODAY).work.map((w) => w.id)).toEqual(["r"]);
});

it("brought back, its days count from today; deleted, its parts and what was fixed go too", () => {
  const d = plan();
  restoreArchived("p", TODAY)(d);
  expect(d.work[0].restored).toBe(TODAY);
  deleteArchived("p")(d);
  expect(d.work.map((w) => w.id)).toEqual(["q", "r"]);
  expect(d.locks).toEqual([]);
});

it("the setting: the usual days aren't written down", () => {
  const d = plan();
  archiveFinished(d, false);
  expect(archiveAfter(d)).toBe("never");
  archiveFinished(d, true);
  expect(d).not.toHaveProperty("archiveAfter");
  expect(archiveAfter(d)).toBe(30);
  expect([readArchiveDays("45 days"), readArchiveDays("0"), readArchiveDays("never")]).toEqual([45, null, null]);
});
