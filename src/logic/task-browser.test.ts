import { describe, expect, it } from "vitest";
import { dayPlan } from "@/test/day-plan";
import { browserRows, browserTarget, prefillFrom, readBox, restoreRemoved, shownRows } from "./task-browser";

const today = "2026-12-08";

describe("the task browser", () => {
  const inputs = dayPlan();
  const rows = browserRows(inputs, null, [], today, 9 * 60);
  const show = (over: Partial<Parameters<typeof shownRows>[1]>) => shownRows(rows, { project: "", text: "", mode: "words", show: "open", today, inputs, ...over }).map((r) => r.w.id);

  it("shows by state, project and search", () => {
    expect(show({})).toContain("letters");
    expect(show({ text: "letters" })).toEqual(["letters"]);
    expect(show({ text: "letters", project: "nowhere" })).toEqual([]);
    expect(show({ text: "letters", show: "done" })).toEqual([]);
    // add mode doesn't search by what is typed
    expect(show({ text: null })).toEqual(show({}));
  });

  it("a prefix is not read while adding a task", () => {
    expect(readBox(">undo", false)).toEqual({ scope: "commands", text: "undo" });
    expect(readBox(">undo ", true)).toEqual({ scope: "all", text: ">undo" });
  });

  it("finds what Tab was pressed on", () => {
    expect(browserTarget(null, inputs, rows).any).toBe(false);
    expect(browserTarget("letters", inputs, rows).work?.name).toBe("Send the letters");
    // one a repeat makes is only in the rows
    const made = rows.find((r) => r.w.id.startsWith("plants@"))!.w;
    expect(browserTarget(made.id, inputs, rows).work).toBe(made);
    const e = inputs.events[0];
    expect(browserTarget(`ev:${e.id}@2026-12-09`, inputs, rows)).toMatchObject({ event: { id: e.id }, eventDay: "2026-12-09", work: undefined, any: true });
    const m = inputs.markers[0];
    expect(browserTarget(`mk:${m.id}`, inputs, rows)).toMatchObject({ item: { id: m.id }, itemTitle: m.title });
  });

  it("pre-fills a new task from one like it", () => {
    const { like, prefill } = prefillFrom(inputs, "letters again", "");
    expect(like?.id).toBe("letters");
    expect(prefill.hours).toBe(1);
    expect(prefillFrom(inputs, "", "")).toEqual({ like: null, prefill: {} });
  });

  it("makes removed tasks again", () => {
    const d = { ...dayPlan(), dismissed: ["a", "b"] };
    restoreRemoved(d, ["a"]);
    expect(d.dismissed).toEqual(["b"]);
    restoreRemoved(d, ["b"]);
    expect("dismissed" in d).toBe(false);
  });
});
