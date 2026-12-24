import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backlogLooked, setBacklogLooked } from "@/logic/backlog-looked";
import { useBacklogLooked, useSwitch, useHiddenCategories, useKeymap, useReviewTogether, useSearchMode } from "./use-stores";
import { completedReminders, graphFollows, instantPlan, marksFollow } from "@/logic/switches";
import { noteRecent, recentCommands } from "@/logic/commands";
import { addTextMode, keysFor, resetKeys, setKeys, setTextPreset, textPreset, textSetup } from "@/logic/keymap";
import { toggleReviewTogether } from "@/logic/review-together";
import { hiddenCategories, hideCategory, showAllCategories } from "@/logic/routine-filter";
import { setSearchMode } from "@/logic/search-mode";
import { addLayout, chooseLayout, currentLayoutId, layoutList, removeLayout, renameLayout, resetLayoutsForTest } from "@/logic/layouts";
import { useLayouts } from "./use-layouts";
import { collapsedIds, reloadTreeState, saveCollapsed, setShowDone, showDoneIn } from "@/logic/tree";
import { useShowDone } from "./use-tree-state";

/**
 * What is kept on the device: the names and the values are the ones in use since each setting was made, so an update
 * never loses the user's keys, layouts and switches. Don't change an expected string here without a migration.
 */
const kept = () => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]));
/** Another tab (or window of the app) wrote it. */
const elsewhere = (key: string, value: string | null) =>
  act(() => {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
const forget = () => {
  resetKeys();
  resetLayoutsForTest();
  localStorage.clear();
  reloadTreeState();
};

beforeEach(forget);
afterEach(() => {
  vi.restoreAllMocks();
  forget();
});

describe("what is written on the device", () => {
  it("the switches: a value only when it isn't the usual one", () => {
    graphFollows.set(false);
    instantPlan.set(false);
    marksFollow.set(true);
    completedReminders.set(true);
    toggleReviewTogether();
    setSearchMode("exact");
    hideCategory("sport");
    hideCategory("meal");
    setBacklogLooked("plan-1", "2026-12-09");
    expect(kept()).toEqual({
      "shed-review-together": "1",
      "shed.backlogLooked": '{"plan-1":"2026-12-09"}',
      "shed.completedReminders": "on",
      "shed.graphFollows": "off",
      "shed.instantPlan": "off",
      "shed.marksFollow": "on",
      "shed.routineHidden": '["meal","sport"]',
      "shed.searchMode": "exact",
    });
    graphFollows.set(true);
    instantPlan.set(true);
    marksFollow.set(false);
    completedReminders.set(false);
    toggleReviewTogether();
    setSearchMode("words");
    showAllCategories();
    expect(kept()).toEqual({ "shed.backlogLooked": '{"plan-1":"2026-12-09"}', "shed.searchMode": "words" });
  });

  it("the keys, the text keys' preset and the modes", () => {
    setTextPreset("vim");
    setKeys("list-down", ["Down", "Ctrl+J"]);
    setKeys("text:char-back@normal", ["H"]);
    addTextMode("My mode");
    expect(Object.keys(kept())).toEqual(["shed.keys", "shed.textKeys", "shed.textModes"]);
    expect(localStorage.getItem("shed.textKeys")).toBe("vim");
    expect(JSON.parse(localStorage.getItem("shed.keys")!)["list-down"]).toEqual(["Down", "Ctrl+J"]);
    expect(JSON.parse(localStorage.getItem("shed.textModes")!)).toMatchObject({ modes: [{ id: "normal" }, { id: "insert" }, { id: "visual" }, { id: "my-mode", name: "My mode", types: false, selects: false, cursor: "block" }], start: "insert", mark: false });
    resetKeys();
    expect(kept()).toEqual({ "shed.keys": "{}" });
  });

  it("the layouts, with their version; the tree; the commands used last", () => {
    const id = addLayout({ name: "Mine" });
    const store = JSON.parse(localStorage.getItem("shed.layouts")!);
    expect(Object.keys(store)).toEqual(["v", "current", "layouts"]);
    expect(store).toMatchObject({ v: 3, current: id });
    expect(Object.keys(store.layouts[0])).toEqual(["id", "name", "layout", "saved"]);
    saveCollapsed("plan-1", ["b", "a"]);
    setShowDone("plan-1", true);
    expect(localStorage.getItem("shed.tree")).toMatchInlineSnapshot(`"{"plan-1":{"collapsed":["a","b"],"showDone":true}}"`);
    for (const c of ["a", "b", "c", "a", "d", "e", "f", "g"]) noteRecent(c);
    expect(localStorage.getItem("shed.palette.recent")).toBe('["g","f","e","d","a","c"]');
  });
});

describe("what is read back from the device", () => {
  it("the switches, and an unreadable value as the usual one", () => {
    expect([graphFollows.on(), instantPlan.on(), marksFollow.on(), completedReminders.on(), backlogLooked("p")]).toEqual([true, true, false, false, undefined]);
    for (const [k, v] of Object.entries({ "shed.graphFollows": "off", "shed.instantPlan": "off", "shed.marksFollow": "on", "shed.completedReminders": "on", "shed.backlogLooked": '{"p":"2026-12-01"}', "shed.routineHidden": '["meal"]', "shed.searchMode": "exact", "shed-review-together": "1" })) localStorage.setItem(k, v);
    expect([graphFollows.on(), instantPlan.on(), marksFollow.on(), completedReminders.on(), backlogLooked("p")]).toEqual([false, false, true, true, "2026-12-01"]);
    expect([...hiddenCategories()]).toEqual(["meal"]);
    expect(renderHook(() => useSearchMode()[0]).result.current).toBe("exact");
    expect(renderHook(() => useReviewTogether()).result.current).toBe(true);
    for (const k of Object.keys(kept())) localStorage.setItem(k, "{oops");
    expect([graphFollows.on(), instantPlan.on(), marksFollow.on(), completedReminders.on(), backlogLooked("p"), hiddenCategories().size, recentCommands()]).toEqual([true, true, false, false, undefined, 0, []]);
  });

  it("the keys, from before the modes too", () => {
    elsewhere("shed.textKeys", "emacs");
    elsewhere("shed.keys", '{"list-down":["ctrl+j"],"text:char-back":["Alt+H"],"no-such-action":["X"],"list-up":"broken"}');
    expect(textPreset()).toBe("emacs");
    expect(textSetup().mark).toBe(true);
    expect(keysFor("list-down")).toEqual(["Ctrl+J"]);
    expect(keysFor("text:char-back@edit")).toEqual(["Alt+H"]);
    expect(keysFor("list-up")).toContain("Up");
  });

  it("the tree, after a restart", () => {
    saveCollapsed("p", ["x"]);
    setShowDone("p", true);
    reloadTreeState();
    expect([collapsedIds("p"), showDoneIn("p"), showDoneIn("other")]).toEqual([["x"], true, false]);
  });

  it("the first layout: where the old modes left off, Today on a narrow screen, else Plan", () => {
    const first = (mode: string | null, width: number) => {
      localStorage.clear();
      if (mode) localStorage.setItem("shed.mode", mode);
      vi.stubGlobal("innerWidth", width);
      resetLayoutsForTest();
      const id = currentLayoutId();
      vi.unstubAllGlobals();
      return id;
    };
    expect([first(null, 1400), first(null, 767), first("schedule", 400), first("review", 1400), first("nonsense", 1400)]).toEqual(["plan", "today", "setup", "review", "plan"]);
  });
});

describe("a change shows at once", () => {
  it("in every hook, once each", () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return [useSwitch(graphFollows), useSwitch(instantPlan), useSwitch(marksFollow), useSwitch(completedReminders), useBacklogLooked("p"), useReviewTogether(), useSearchMode()[0], [...useHiddenCategories()].join(), useShowDone("p"), useLayouts().list.length, useKeymap().text("list-down")];
    });
    expect(result.current).toEqual([true, true, false, false, undefined, false, "words", "", false, 4, "Down"]);
    const steps = [() => graphFollows.set(false), () => instantPlan.set(false), () => marksFollow.set(true), () => completedReminders.set(true), () => setBacklogLooked("p", "2026-12-09"), toggleReviewTogether, () => setSearchMode("exact"), () => hideCategory("meal"), () => setShowDone("p", true), () => void addLayout(), () => setKeys("list-down", ["J"])];
    for (const s of steps) act(s);
    expect(result.current).toEqual([false, false, true, true, "2026-12-09", true, "exact", "meal", true, 5, "J"]);
    expect(renders).toBe(1 + steps.length);
  });

  it("from another tab: the switches and the keys; the layouts, the tree and the filters stay this tab's", () => {
    const { result } = renderHook(() => [useSwitch(graphFollows), useSwitch(instantPlan), useSwitch(marksFollow), useSwitch(completedReminders), useBacklogLooked("p"), useKeymap().text("list-down"), useLayouts().id]);
    elsewhere("shed.graphFollows", "off");
    elsewhere("shed.instantPlan", "off");
    elsewhere("shed.marksFollow", "on");
    elsewhere("shed.completedReminders", "on");
    elsewhere("shed.backlogLooked", '{"p":"2026-12-02"}');
    elsewhere("shed.keys", '{"list-down":["J"]}');
    elsewhere("shed.layouts", "null");
    expect(result.current).toEqual([false, false, true, true, "2026-12-02", "J", "plan"]);
  });
});

describe("storage that is full or blocked", () => {
  it("what is changed stays for this visit: keys, layouts and the tree", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    setKeys("list-down", ["J"]);
    setTextPreset("vim");
    const id = addLayout({ name: "Mine" });
    renameLayout(id, "Yours");
    setShowDone("p", true);
    expect([keysFor("list-down"), textPreset(), currentLayoutId(), layoutList().map((l) => l.name).join(), showDoneIn("p")]).toEqual([["J"], "vim", id, "Today,Plan,Yours,Setup,Review", true]);
    chooseLayout("today");
    removeLayout(id);
    expect(layoutList().map((l) => l.id)).toEqual(["today", "plan", "setup", "review"]);
  });

  it("a switch that can't be kept stays as it was", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    graphFollows.set(false);
    marksFollow.set(true);
    completedReminders.set(true);
    setBacklogLooked("p", "2026-12-09");
    expect([graphFollows.on(), marksFollow.on(), completedReminders.on(), backlogLooked("p")]).toEqual([true, false, false, undefined]);
  });
});
