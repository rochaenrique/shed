// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cycleArea, focusTopBar } from "./areas";

// jsdom lays nothing out: every element counts as shown
beforeEach(() => {
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  document.body.innerHTML = `
    <header data-area="Top bar" data-area-special><button id="file">File</button></header>
    <div data-area="Today"><button id="a">a</button></div>
    <div data-area="Selection"><button id="b">b</button></div>
    <footer id="status"><button id="s">status</button></footer>`;
});
afterEach(() => vi.restoreAllMocks());

const at = () => document.activeElement?.id;

describe("panels: F6 cycles the dock's panels, F10 the top bar", () => {
  it("next panel never reaches the top bar or the status bar", () => {
    document.getElementById("a")!.focus();
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      cycleArea(1);
      seen.push(at());
    }
    expect(seen).toEqual(["b", "a", "b", "a"]);
  });

  it("go to the top bar, then back to the panel it came from; the cycle from the top bar goes to the first panel", () => {
    document.getElementById("b")!.focus();
    focusTopBar();
    expect(at()).toBe("file");
    focusTopBar();
    expect(at()).toBe("b");
    focusTopBar();
    cycleArea(1);
    expect(at()).toBe("a");
  });
});
