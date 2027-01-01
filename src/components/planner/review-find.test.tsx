import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { projectExample } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { score } from "@/core/palette";
import { COMMANDS } from "@/logic/commands";
import { REVIEW_SECTIONS } from "@/logic/review-sections";
import { showEmptySections } from "@/logic/review-empty";
import { ReviewView } from "./review-view";
import { findInView } from "./view-find";

/** Finding in Review (user, 31 Dec 2026): sections as settings are found, and tasks inside them. */
const TODAY = "2026-12-09";
const plan: PlanInput = projectExample("2026-12-07");
plan.work.push(
  { id: "bank", name: "Call the bank", color: "#333", demand: { kind: "fixed", hours: 1 }, status: "inbox" },
  { id: "bike", name: "Sell the bike", color: "#333", demand: { kind: "fixed", hours: 1 }, status: "backlog" },
);
const leaf = plan.work.find((w) => w.demand.kind === "fixed" && !plan.work.some((x) => x.parent === w.id) && (w.status ?? "next") === "next")!;
const log: LogEntry[] = [{ id: "c1", at: 1, kind: "checkin", workId: leaf.id, date: "2026-12-08", hours: 1, block: "day" }];
let sched: Schedule;
beforeAll(async () => void (sched = await schedule(plan, createNodeSolver())), 60_000);

const draw = () => render(<ReviewView inputs={plan} sched={sched} log={log} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} onOpen={vi.fn()} range={{ from: "2026-12-07", to: "2026-12-13" }} onRange={vi.fn()} />);
const box = () => screen.getByLabelText<HTMLInputElement>("Find in this view");
const type = (text: string) => act(() => void (fireEvent.focus(box()), fireEvent.change(box(), { target: { value: text } })));
const parts = () => [...document.querySelectorAll<HTMLElement>("[data-review-section]")].filter((s) => s.childElementCount).map((s) => s.dataset.catchup!);
const at = () => document.querySelector<HTMLElement>("[data-find-current]");

beforeEach(() => {
  // (the sections with nothing to say are in review-empty.test.tsx)
  showEmptySections(true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe("Finding a section", () => {
  it("every section on screen is in the list, in its order and by its name, and has a command found by its words", () => {
    draw();
    const all: string[] = REVIEW_SECTIONS.map(([id]) => id);
    expect(parts()).toEqual(all.filter((id) => parts().includes(id)));
    expect(parts().length).toBeGreaterThan(20);
    for (const [id, name] of REVIEW_SECTIONS) {
      const s = document.querySelector<HTMLElement>(`[data-catchup="${id}"]`);
      if (s?.childElementCount) expect(within(s).getAllByRole("heading")[0].textContent).toMatch(new RegExp(`^${name.replace(/\?/, "\\?")}`));
      expect(COMMANDS.some((c) => c.id === `review-${id}`)).toBe(true);
    }
    expect(COMMANDS.filter((c) => score("heatmap", c.title, c.keywords) > 0).map((c) => c.id)).toContain("review-load");
  });

  it("the box is there from the start; a name or a word like it leaves the section, whole, its letters lit", async () => {
    draw();
    expect(box().placeholder).toBe("Find a section, a task or an event");
    type("going stale");
    expect(parts()).toEqual(["stale"]);
    expect(document.querySelector("h3 mark")?.textContent).toBe("Going");
    type("heatmap");
    expect(parts()).toEqual(["load"]);
    type("backlog");
    expect(parts()).toContain("backlog");
    expect(screen.getByText("Sell the bike")).toBeTruthy();
    expect(screen.queryByText("Accept the plan from today")).toBeNull();
    type("");
    expect(parts().length).toBeGreaterThan(20);
    expect(screen.getByText("Accept the plan from today")).toBeTruthy();
  });

  it("Enter goes to the only match; a name comes before a word; nonsense says so", async () => {
    draw();
    type("heatmap");
    await waitFor(() => expect(screen.getByTestId("find-count").textContent).toBe("1 of 1"));
    act(() => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(document.activeElement?.closest("[data-review-section]")?.getAttribute("data-catchup")).toBe("load");
    // "pace" is a word of others before it is this one's name
    type("pace");
    await waitFor(() => expect(at()?.dataset.catchup).toBe("pace"));
    type("qqqzzz");
    expect(parts()).toEqual([]);
    expect(screen.getByText("Nothing in Review matches “qqqzzz”.")).toBeTruthy();
    act(() => findInView("review", "clear"));
    expect(box().value).toBe("");
    expect(parts().length).toBeGreaterThan(20);
  });
});

describe("Finding what is in the sections", () => {
  it("a task is found in its list and behind the numbers, its rows open on it alone; a press closes one", () => {
    draw();
    type("bank");
    expect(parts()).toContain("inbox");
    type(leaf.name);
    expect(parts()).toContain("where");
    const where = document.querySelector<HTMLElement>('[data-catchup="where"]')!;
    expect(where.hasAttribute("data-only-found")).toBe(true);
    const rows = () => [...where.querySelectorAll<HTMLElement>("[data-insight]")];
    expect(rows().length).toBeGreaterThan(0);
    for (const r of rows()) expect(r.getAttribute("aria-expanded")).toBe("true");
    for (const t of where.querySelectorAll('[title="Open the task"]')) expect(t.textContent).toContain(leaf.name);
    fireEvent.click(rows()[0]);
    expect(rows()[0].getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(rows()[0]);
    expect(rows()[0].getAttribute("aria-expanded")).toBe("true");
  });

  it("every row with tasks behind it can be found by them", () => {
    draw();
    for (const r of document.querySelectorAll<HTMLElement>("[data-insight]")) fireEvent.click(r);
    // the tasks behind each row, as drawn
    const behind: [row: string, task: string][] = [];
    for (const r of document.querySelectorAll<HTMLElement>("[data-insight]")) {
      for (let tr = r.closest("tr")!.nextElementSibling; tr && !tr.querySelector("[data-insight]") && !tr.querySelector("th"); tr = tr.nextElementSibling) {
        const t = tr.querySelector('[title="Open the task"]')?.textContent;
        if (t) behind.push([r.dataset.insight!, t]);
      }
    }
    expect(behind.length).toBeGreaterThan(20);
    for (const task of new Set(behind.map(([, t]) => t))) {
      type(task);
      const drawn = new Set([...document.querySelectorAll<HTMLElement>('[data-insight][aria-expanded="true"]')].map((r) => r.dataset.insight));
      for (const [row, t] of behind) if (t === task && row !== "where:all") expect([row, task, drawn.has(row)]).toEqual([row, task, true]);
    }
  });
});
