import { describe, expect, it } from "vitest";
import { dayPlan } from "@/test/day-plan";
import { addCapture, applyDuring, capturePlaceText, completions, linkable, readDuring, readTaskLine, withClicked } from "./quick-capture";

const today = "2026-12-08";
const now = 9 * 60;
const read = (text: string) => readTaskLine(text, dayPlan(), today, now)!;

describe("Add a task", () => {
  it("a click wins over the line; what was pre-filled doesn't", () => {
    const line = read("Call the bank 30m");
    expect(withClicked(line, { hours: 2 }, {}, today).c?.hours).toBe(2);
    expect(withClicked(line, { hours: 2 }, { hours: 2 }, today)).toMatchObject({ clicked: {}, c: { hours: 0.5 } });
    expect(withClicked(read("Call the bank"), { hours: 2 }, { hours: 2 }, today).c?.hours).toBe(2);
    // a time it's due by, with no day, is today's
    expect(withClicked(line, { by: "18:00" }, {}, today).c?.date).toBe(today);
    expect(withClicked(null, { hours: 2 }, {}, today).c).toBeNull();
  });

  it("adds it at an exact place, in its parent's colour", () => {
    const d = dayPlan();
    const place = { parent: "admin", before: "letters" };
    expect(capturePlaceText(d.work, place)).toMatch(/, before Send the letters$/);
    addCapture(d, read("Buy stamps 15m"), today, now, place);
    const i = d.work.findIndex((w) => w.name === "Buy stamps");
    expect(d.work[i]).toMatchObject({ parent: "admin", color: d.work.find((w) => w.id === "admin")!.color });
    expect(i).toBeLessThan(d.work.findIndex((w) => w.id === "letters"));
  });

  it("completes a task after “before” and a project after #, until closed", () => {
    const inputs = dayPlan();
    const all = linkable(inputs, null, [], today, now);
    const at = (text: string, closed: string[] = []) => completions(text, read(text), all, closed, inputs, "words", today);
    const tasks = at("Buy stamps before lett");
    expect(tasks.list).toMatchObject([{ key: "letters", set: { before: { id: "letters" }, after: undefined }, text: "Buy stamps " }]);
    expect(at("Buy stamps before lett", tasks.keys).list).toEqual([]);
    // the whole name typed needs no list
    expect(at("Buy stamps before Send the letters").list).toEqual([]);
    const name = inputs.work.find((w) => w.id === "admin")!.name;
    expect(at(`Buy stamps #${name.slice(0, 2)}`).list).toContainEqual(expect.objectContaining({ label: `#${name}`, set: { parentRef: name, projects: undefined }, text: "Buy stamps " }));
  });

  it("“work during” is a change to today, not a task", () => {
    const d = dayPlan();
    d.events = [{ id: "talk", title: "Talk", category: "class", start: "10:00", end: "12:00", date: today }];
    const r = readDuring("work during Talk at 50%", d, today);
    if (!r?.ok) throw new Error("not read");
    expect(r.says).toMatch(/^Work during Talk on .*50% of it$/);
    applyDuring(d, r.edits, today);
    expect(d.eventChanges).toHaveLength(1);
    expect(d.replanFrom).toBe(today);
    expect(readDuring("Buy stamps", d, today)).toBeNull();
  });
});
