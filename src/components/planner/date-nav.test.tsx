import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { setDatesShape } from "@/logic/calendar-shape";
import { askDates, DateNav } from "./date-nav";
import { resetKeys } from "@/logic/keymap";
import { Heatmap } from "./results";
import { ScheduleView } from "./schedule-view";
import { Timeline } from "./timeline";

const TODAY = "2026-12-22";
const press = (el: Element, key: string, shiftKey = false) => act(() => void fireEvent.keyDown(el, { key, code: key, shiftKey }));
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
/** two years, as a rolling end gives */
const plan = (): PlanInput => ({ ...emptyPlan(TODAY), horizon: { start: TODAY, end: "2028-12-22" } });

/** jsdom lays nothing out: every box is 1000 × 600, and a scroller's content moves by its scroll. */
function boxes() {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    let left = 0;
    let top = 0;
    for (let e = this.parentElement; e; e = e.parentElement) {
      left -= e.scrollLeft;
      top -= e.scrollTop;
    }
    // a week's row: after the padding and the rows before it, 150 each
    if (this.dataset.row) return new DOMRect(left, top + 150 * [...document.querySelectorAll("[data-row]")].indexOf(this) + parseFloat(this.parentElement!.style.paddingTop), 1000, 150);
    return new DOMRect(left, top, 1000, 600);
  });
  const style = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
    const c = (el as HTMLElement).className ?? "";
    const s = style(el);
    return new Proxy(s, { get: (t, k) => (k === "overflowX" && /overflow-x-auto/.test(c)) || (k === "overflowY" && /overflow-y-auto/.test(c)) ? "auto" : typeof Reflect.get(t, k, t) === "function" ? Reflect.get(t, k, t).bind(t) : Reflect.get(t, k, t) });
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetKeys();
  setDatesShape("month");
  boxes();
});

describe("the date bar", () => {
  it("goes to a month, the next, the one before and today, kept within the plan", () => {
    const go = vi.fn();
    render(<DateNav view="week" at="2027-03-10" from="2027-02-15" to="2027-05-10" onGo={go} />);
    expect([...screen.getByLabelText<HTMLSelectElement>("Month").options].map((o) => o.text)).toEqual(["Feb 2027", "Mar 2027", "Apr 2027", "May 2027"]);
    fireEvent.click(screen.getByLabelText("Next month"));
    fireEvent.click(screen.getByLabelText("Previous month"));
    fireEvent.change(screen.getByLabelText("Month"), { target: { value: "2027-05-01" } });
    askDates("week", { date: "2030-01-01" });
    expect(go.mock.calls.flat()).toEqual(["2027-04-01", "2027-02-15", "2027-05-01", "2027-05-10"]);
  });

  it("an ask waits for its view to come up, and the last one wins", async () => {
    askDates("week", { date: "2027-03-01" });
    askDates("week", { date: "2027-04-01" });
    const go = vi.fn();
    render(<DateNav view="week" at="2027-03-10" from="2027-02-15" to="2027-05-10" onGo={go} />);
    await vi.waitFor(() => expect(go.mock.calls).toEqual([["2027-04-01"]]));
  });
});

describe("the Calendar's Days over two years", () => {
  const cell = (d: string) => document.querySelector<HTMLElement>(`[data-day-cell="${d}"]`);
  const view = (focus?: { date: string; n: number }) => <ScheduleView inputs={plan()} update={() => {}} focus={focus ?? null} />;

  it("draws the weeks near sight, not all of them", () => {
    render(view());
    const n = document.querySelectorAll("[data-day-cell]").length;
    expect(n).toBeGreaterThan(20);
    expect(n).toBeLessThan(120);
    expect(cell("2028-06-14")).toBeNull();
  });

  it("a day asked for from elsewhere is drawn, wherever it is", async () => {
    const { rerender } = render(view());
    rerender(view({ date: "2028-06-14", n: 1 }));
    fireEvent.scroll(screen.getByTestId("calendar-days"));
    await frame();
    expect(cell("2028-06-14")).not.toBeNull();
    expect(cell(TODAY)).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>("Month").value).toBe("2028-06-01");
    // and in One week too
    act(() => setDatesShape("week"));
    expect(screen.getByLabelText("Week at clock times").textContent).toContain("Jun 12 – Jun 18");
  });

  it("Page down goes a month on, and the keys go with it", async () => {
    render(view());
    const grid = screen.getByRole("grid", { name: "Days" });
    act(() => cell(TODAY)!.focus());
    for (const want of ["2027-01-22", "2027-02-22", "2027-03-22"]) {
      press(document.activeElement!, "PageDown");
      fireEvent.scroll(screen.getByTestId("calendar-days"));
      await frame();
      await frame();
      expect((document.activeElement as HTMLElement).dataset.dayCell).toBe(want);
    }
    // the cursor's day scrolled out of what's drawn: the keys stay on the grid and go on from it
    act(() => void (screen.getByTestId("calendar-days").scrollTop = 9000));
    fireEvent.scroll(screen.getByTestId("calendar-days"));
    expect(document.activeElement).toBe(grid);
    press(grid, "ArrowRight");
    fireEvent.scroll(screen.getByTestId("calendar-days"));
    await frame();
    await frame();
    expect((document.activeElement as HTMLElement).dataset.dayCell).toBe("2027-03-23");
  });
});

/** A schedule of `n` days with three tasks, an hour a day each. */
function sched(n: number): Schedule {
  const days = Array.from({ length: n }, (_, i) => ({ date: addDays(TODAY, i), weekday: (1 + i) % 7, capacity: 5, concrete: 5, expected: 5, allocated: 3, sessions: [], windows: [] }));
  const buckets = [0, 1, 2].map((k) => ({ id: `t${k}`, name: `T${k}`, label: `T${k}`, color: "#112233", from: TODAY, to: addDays(TODAY, n), deadline: addDays(TODAY, n) }));
  return { days, buckets, alloc: buckets.map(() => days.map(() => 1)), weeks: [], issues: [], stats: {} } as unknown as Schedule;
}

describe("the Timeline over two years", () => {
  const view = (selected: string | null) => <Timeline inputs={plan()} sched={sched(732)} update={() => {}} brush={{ on: false, value: 0 }} setBrush={() => {}} selected={selected} onSelect={() => {}} />;
  const day = (d: string) => document.querySelector<HTMLElement>(`[data-day-index][aria-label^="${d}"]`);

  it("draws the days near sight; a day picked elsewhere is gone to; End goes to the plan's end", async () => {
    const { rerender } = render(view(null));
    expect(document.querySelectorAll("[data-day-index]").length).toBeLessThan(120);
    expect(day("2028-03-01")).toBeNull();
    rerender(view("2028-03-01"));
    const strip = screen.getByRole("grid", { name: "Timeline days" });
    fireEvent.scroll(strip.parentElement!);
    expect(day("2028-03-01")).not.toBeNull();
    press(strip, "End");
    fireEvent.scroll(strip.parentElement!);
    await frame();
    expect((document.activeElement as HTMLElement).getAttribute("aria-label")).toMatch(/^2028-12-22/);
  });
});

it("the heat map draws the days in sight only, and goes with the Timeline's bar", () => {
  render(
    <>
      <DateNav view="timeline" at={TODAY} from={TODAY} to="2028-12-22" onGo={() => {}} />
      <Heatmap sched={sched(732)} selected={null} onSelect={() => {}} />
    </>,
  );
  expect(document.querySelectorAll("[data-heat]").length).toBeLessThan(3 * 100);
  act(() => askDates("timeline", { date: "2028-05-01" }));
  fireEvent.scroll(screen.getByTestId("heatmap"));
  expect(document.querySelector('[data-heat="2028-05-01"]')).not.toBeNull();
});
