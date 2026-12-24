import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { useKeylists } from "./roving";
import { resetKeys, setKeys } from "@/logic/keymap";

function Panel() {
  useKeylists();
  return (
    <section data-area="Today">
      <button type="button">Previous day</button>
      <ol data-keylist>
        <li>
          <button type="button">Earlier</button>
        </li>
        <li data-keylist-start>
          <button type="button">Now</button>
        </li>
        <li>
          <button type="button">Later</button>
        </li>
      </ol>
      <button type="button">Below</button>
    </section>
  );
}

describe("the list keys enter a panel's list from outside it", () => {
  // jsdom lays nothing out: every element counts as shown
  beforeAll(() => {
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    HTMLElement.prototype.scrollIntoView = () => {};
  });

  it("down from above lands on the start row, then moves through the rows", () => {
    render(<Panel />);
    screen.getByText("Previous day").focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByText("Now"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByText("Later"));
  });

  it("up from below lands on the last row; down from below does nothing", () => {
    render(<Panel />);
    screen.getByText("Below").focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByText("Below"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByText("Later"));
  });

  it("the panel itself focused (F6 with nothing to focus): down enters", () => {
    render(<Panel />);
    const area = document.querySelector<HTMLElement>("[data-area]")!;
    area.tabIndex = -1;
    area.focus();
    fireEvent.keyDown(area, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByText("Now"));
  });
});

describe("the moving keys work everywhere, not only in lists", () => {
  beforeAll(() => {
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    HTMLElement.prototype.scrollIntoView = () => {};
  });

  function Page() {
    useKeylists();
    return (
      <section data-area="Focus" data-panel="p1" data-focused>
        <div>
          <button type="button">Done</button>
          <button type="button">Skip</button>
        </div>
        <div role="toolbar">
          <button type="button">One</button>
          <button type="button">Two</button>
        </div>
        <ol data-keylist>
          <li>
            <span data-keylist-aside>
              <button type="button">select a</button>
            </span>
            <button type="button">Row a</button>
            <button type="button">Open a</button>
          </li>
          <li data-keylist-start>
            <span data-keylist-aside>
              <button type="button">select b</button>
            </span>
            <button type="button">Row b</button>
            <button type="button">Open b</button>
          </li>
        </ol>
        <button type="button">Settings</button>
      </section>
    );
  }
  const key = (k: string, extra: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(document.activeElement!, { key: k, ...extra });
  const at = () => document.activeElement?.textContent;

  it("nothing focused: next row starts in the focused panel (its list, as from the panel itself)", () => {
    render(<Page />);
    (document.activeElement as HTMLElement | null)?.blur();
    key("ArrowDown");
    expect(at()).toBe("Row b");
  });

  it("buttons: right goes to the next one; down to the next thing below, then into the list at its start, past the margin", () => {
    render(<Page />);
    screen.getByText("Done").focus();
    key("ArrowRight");
    expect(at()).toBe("Skip");
    key("ArrowDown");
    expect(at()).toBe("One");
    key("ArrowRight");
    expect(at()).toBe("Two");
    key("ArrowDown");
    expect(at()).toBe("Row b");
  });

  it("in a row: left and right between its buttons (the margin's too); off the last row, down goes on", () => {
    render(<Page />);
    screen.getByText("Row b").focus();
    key("ArrowRight");
    expect(at()).toBe("Open b");
    key("ArrowUp");
    expect(at()).toBe("Open a");
    key("ArrowLeft");
    key("ArrowLeft");
    expect(at()).toBe("select a");
    key("ArrowDown");
    expect(at()).toBe("select b");
    key("ArrowRight");
    key("ArrowRight");
    expect(at()).toBe("Open b");
    // jsdom lays nothing out: below is the page's order
    key("ArrowDown");
    expect(at()).toBe("Settings");
  });

  it("a key given to Next row works here too", () => {
    setKeys("list-down", ["Down", "J"]);
    try {
      render(<Page />);
      screen.getByText("Skip").focus();
      key("j");
      expect(at()).toBe("One");
    } finally {
      resetKeys();
    }
  });
});
