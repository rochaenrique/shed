import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { COMMANDS } from "@/logic/commands";
import { showEmptySections } from "@/logic/review-empty";
import { foldPart } from "@/logic/review-parts";
import { REVIEW_PARTS, REVIEW_SECTIONS } from "@/logic/review-sections";
import { ReviewView } from "./review-view";
import { useKeylists } from "./roving";

/** Review in four parts, the layout "Bar" (user, 2 Jan 2027). */
const w = (id: string, name: string, more: Partial<PlanInput["work"][number]> = {}) => ({ id, name, color: "#4488cc", demand: { kind: "fixed", hours: 1 }, priority: 1, ...more }) as PlanInput["work"][number];
const plan: PlanInput = {
  ...emptyPlan("2026-11-02"),
  horizon: { start: "2026-11-02", end: "2026-12-27" },
  work: [w("essay", "Essay", { demand: { kind: "fixed", hours: 40 } }), w("bank", "Call the bank", { status: "inbox" }), w("bike", "Sell the bike", { status: "backlog" }), w("lab", "Lab report", { deadline: "2026-12-07" })],
};
const log: LogEntry[] = [
  { id: "c0", at: 1, kind: "checkin", workId: "essay", date: "2026-11-20", hours: 3, block: "09:00" },
  { id: "c1", at: 2, kind: "checkin", workId: "essay", date: "2026-12-08", hours: 1, block: "14:00" },
];
const rendered = vi.fn();
function View() {
  useKeylists();
  return (
    <div data-area="review">
      <Profiler id="review" onRender={rendered}>
        <ReviewView inputs={plan} sched={null} log={log} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={{ from: "2026-12-07", to: "2026-12-13" }} onRange={vi.fn()} />
      </Profiler>
    </div>
  );
}
const part = (name: string) => screen.getByRole("article", { name });
const inPart = (name: string) => [...part(name).querySelectorAll<HTMLElement>("[data-review-section]")].map((s) => s.dataset.catchup);
const piece = (name: string) => within(screen.getByRole("toolbar", { name: "Parts of Review" })).getByRole("button", { name });
const key = (k: string) => act(() => void fireEvent.keyDown(document.activeElement!, { key: k }));

beforeEach(() => {
  localStorage.clear();
  showEmptySections(false);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  Element.prototype.scrollIntoView = vi.fn();
  rendered.mockClear();
});
afterEach(() => {
  for (const p of REVIEW_PARTS) foldPart(p.id, false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Review's four parts", () => {
  it("hold every section once, in order, each under its part", () => {
    expect(REVIEW_PARTS.flatMap((p) => [...p.sections])).toEqual(REVIEW_SECTIONS.map(([id]) => id));
    showEmptySections(true);
    render(<View />);
    for (const p of REVIEW_PARTS) {
      const there = inPart(p.name);
      expect(there.length).toBeGreaterThan(3);
      expect(there).toEqual(p.sections.filter((s) => there.includes(s)));
    }
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["To decide", "Ahead", "How it went", "Habits"]);
  });

  it("begin with what they come to", () => {
    render(<View />);
    expect(screen.getByTestId("part-line-decide").textContent).toMatch(/^1 overdue, 1 in the inbox/);
    expect(screen.getByTestId("part-line-went").textContent).toBe("1h done of 0m planned, most of it on Essay.");
    expect(within(part("How it went")).getByRole("group", { name: "Dates to review" })).toBeTruthy();
    expect(within(part("To decide")).getByTestId("backlog-line")).toBeTruthy();
  });

  it("fold, and stay folded; the dates stay in sight, and a search looks in them all the same", () => {
    const first = render(<View />);
    fireEvent.click(screen.getByRole("button", { name: "How it went", expanded: true }));
    expect(inPart("How it went")).toEqual([]);
    expect(within(part("How it went")).getByRole("group", { name: "Dates to review" })).toBeTruthy();
    first.unmount();
    render(<View />);
    expect(inPart("How it went")).toEqual([]);
    expect(inPart("To decide")).toContain("inbox");
    const box = screen.getByLabelText("Find in this view");
    act(() => void (fireEvent.focus(box), fireEvent.change(box, { target: { value: "where my time" } })));
    expect(inPart("How it went")).toEqual(["where"]);
    act(() => void fireEvent.change(box, { target: { value: "" } }));
    expect(inPart("How it went")).toEqual([]);
  });

  it("Habits say the last 8 weeks over the dates picked", () => {
    render(<View />);
    const load = within(part("Habits")).getByRole("heading", { name: "When the work happens" }).closest("section")!;
    expect(within(load).getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Last 8 weeks", "Week of Dec 7 – Dec 13"]);
    expect(within(load).getByRole("table", { name: "What the days look like, last 8 weeks" }).textContent).toContain("With work2");
    expect(within(load).getByRole("table", { name: "What the days look like" }).textContent).toContain("With work1");
  });

  it("each has a command to go to it and one to fold it", () => {
    for (const p of REVIEW_PARTS) for (const c of ["part", "fold"]) expect(COMMANDS.some((x) => x.id === `review-${c}-${p.id}`), `${c} ${p.id}`).toBe(true);
  });
});

describe("The bar", () => {
  it("fills as the page scrolls and says where you are, rendering nothing", () => {
    // four parts of 1000 px, 2000 px down, in a panel of 500
    let down = 2000;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const i = REVIEW_PARTS.findIndex((p) => p.id === (this as HTMLElement).dataset?.part);
      return { top: i < 0 ? 0 : i * 1000 - down, height: i < 0 ? 20 : 1000, left: 0, right: 0, width: 0, bottom: 0 } as DOMRect;
    });
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(500);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(4000);
    vi.spyOn(document.documentElement, "scrollTop", "get").mockImplementation(() => down);
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => (f(), 0));
    render(<View />);
    const before = rendered.mock.calls.length;
    const fills = () => REVIEW_PARTS.map((p) => Number(piece(p.name).style.getPropertyValue("--fill")));
    fireEvent.scroll(document);
    expect(fills()).toEqual([1, 1, expect.closeTo(0.286, 2), 0]);
    expect(piece("How it went").getAttribute("aria-current")).toBe("true");
    down = 3500;
    fireEvent.scroll(document);
    expect(fills()).toEqual([1, 1, 1, 1]);
    expect(piece("Habits").getAttribute("aria-current")).toBe("true");
    expect(piece("How it went").hasAttribute("aria-current")).toBe(false);
    expect(rendered.mock.calls.length).toBe(before);
    vi.unstubAllGlobals();
  });

  it("a press goes to a part; on the one you are in it opens its sections, which the moving keys go through", () => {
    render(<View />);
    fireEvent.click(piece("Ahead"));
    expect(document.activeElement).toBe(within(part("Ahead")).getByRole("button", { name: "Ahead" }));
    act(() => piece("To decide").focus());
    piece("To decide").setAttribute("aria-current", "true");
    fireEvent.click(piece("To decide"));
    const list = screen.getByRole("list", { name: "Sections of To decide" });
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["Behind and overdue", "Inbox", "Backlog", "What holds work up"]);
    key("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Behind and overdue");
    key("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Inbox");
    key("Escape");
    expect(screen.queryByRole("list", { name: "Sections of To decide" })).toBeNull();
    expect(document.activeElement).toBe(piece("To decide"));
    key("ArrowRight");
    expect(document.activeElement).toBe(piece("Ahead"));
  });
});

describe("The moving keys in Review", () => {
  it("go through all four parts, down and back up, and never skip one", () => {
    render(<View />);
    act(() => within(part("To decide")).getByRole("button", { name: "To decide" }).focus());
    const seen = new Set<string>();
    const at = () => document.activeElement!.closest<HTMLElement>("[data-part]")!.dataset.part!;
    for (let i = 0; i < 150; i++) {
      seen.add(at());
      if (document.activeElement!.closest("[data-review-section]")) seen.add(document.activeElement!.closest<HTMLElement>("[data-review-section]")!.dataset.catchup!);
      key("ArrowDown");
    }
    expect([...seen]).toEqual(expect.arrayContaining(["decide", "ahead", "went", "habits", "inbox", "backlog", "where", "load"]));
    // and back, out of the first part to the bar or the search over it
    const back: string[] = [];
    for (let i = 0; i < 150 && document.activeElement!.closest("[data-part]"); i++) {
      if (back.at(-1) !== at()) back.push(at());
      key("ArrowUp");
    }
    expect(back).toEqual(["habits", "went", "ahead", "decide"]);
  });
});
