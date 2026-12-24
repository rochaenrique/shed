import { describe, expect, it } from "vitest";
import { COMMANDS } from "./commands";
import { MODE_ACTIONS } from "@/core/text-modes";
import { KEY_ACTIONS } from "./keymap";

describe("commands for what buttons do", () => {
  it("has Show done on and off, and the task's details (the sliders button's old job), each as a palette command", () => {
    const by = (id: string) => COMMANDS.find((c) => c.id === id);
    expect(by("show-done-on")?.title).toBe("Show done: on");
    expect(by("show-done-off")?.title).toBe("Show done: off");
    expect(by("task-details")?.title).toMatch(/More settings unfolded/);
    expect(by("task-details")?.arg).toBe("details");
  });

  it("the task's details have a key, next to Open's", () => {
    expect(KEY_ACTIONS.find((a) => a.id === "cmd:task-details")?.defaults).toEqual(["Shift+O"]);
    expect(KEY_ACTIONS.find((a) => a.id === "cmd:task-open")?.defaults).toEqual(["O"]);
  });
});

it("every text action has a label in the keymap", () => {
  expect(MODE_ACTIONS.filter((a) => !KEY_ACTIONS.some((t) => t.id === `text:${a}`))).toEqual([]);
});
