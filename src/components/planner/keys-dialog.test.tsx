import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { resetKeys, setTextPreset } from "@/logic/keymap";
import { listenForKeys } from "@/logic/keys-view";
import { KeysView } from "./keys-dialog";

const ran: string[] = [];
const hear = (e: KeyboardEvent) => void ran.push(e.key);
beforeEach(() => window.addEventListener("keydown", hear));
afterEach(() => {
  cleanup();
  window.removeEventListener("keydown", hear);
  listenForKeys(false);
  setTextPreset("default");
  resetKeys();
  ran.length = 0;
});
const listen = () => fireEvent.click(screen.getByText("Press keys"));
const box = () => screen.getByLabelText(/^Press the keys to find|^Keys pressed/);
const press = (key: string, more: object = {}) => fireEvent.keyDown(box(), { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...more });
const listed = () => [...document.querySelectorAll("[data-keylist] .text-sm")].map((x) => x.textContent);

it("pressing keys lists what they do and runs nothing; Esc stops and leaves it, × brings the search back", () => {
  render(<KeysView />);
  const all = listed().length;
  listen();
  expect(document.activeElement).toBe(box());
  press("k", { ctrlKey: true });
  expect(ran).toEqual([]);
  expect(listed().length).toBeLessThan(all);
  expect(listed()).toContain("Open tasks and commands");
  press("Escape");
  expect(screen.getByLabelText(/^Keys pressed: Ctrl\+K/)).toBeTruthy();
  // it doesn't listen any more: the keys are the app's again
  press("j");
  expect(ran).toEqual(["j"]);
  fireEvent.click(screen.getByLabelText("Clear the keys pressed"));
  expect(listed()).toHaveLength(all);
  screen.getByLabelText("Find a shortcut");
  // (every action there is, drawn a few times)
}, 20_000);

it("each key narrows it, a whole match first; keys nothing uses say so", () => {
  setTextPreset("vim");
  render(<KeysView />);
  listen();
  press("g");
  const one = listed();
  press("g");
  const two = listed();
  expect(two.length).toBeLessThan(one.length);
  expect(two.some((x) => /start of the text.* in Normal$/i.test(x!))).toBe(true);
  expect(two.every((x) => one.includes(x))).toBe(true);
  press("F9", { ctrlKey: true, altKey: true });
  screen.getByText(/^Nothing uses G G Ctrl\+Alt\+F9\.$/);
}, 20_000);
