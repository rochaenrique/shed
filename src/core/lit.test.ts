import { describe, expect, it } from "vitest";
import { type Lit, litName, litTerms, litWords } from "./lit";
import { score } from "./palette";
import { parseQuery } from "./task-query";

/** The text with what is lit in brackets. */
const show = (lit: Lit, text: string) => {
  let out = "";
  let i = 0;
  for (const [a, b] of lit(text)) {
    out += `${text.slice(i, a)}[${text.slice(a, b)}]`;
    i = b;
  }
  return out + text.slice(i);
};
const task = (q: string, text: string, mode?: "exact") => show(parseQuery(q, "2026-12-07", mode).lit, text);

describe("the letters a search matched", () => {
  it("words in any order, at the start of words before inside them", () => {
    expect(show(litWords("plan ess"), "Essay plan, planned")).toBe("[Ess]ay [plan], [plan]ned");
    expect(show(litWords("say"), "Essay")).toBe("Es[say]");
    expect(show(litWords("an"), "Plan any")).toBe("Plan [an]y");
    expect(show(litWords(""), "Essay")).toBe("Essay");
  });

  it("accents and capitals don't count, and the letters lit are the ones written", () => {
    expect(show(litWords("calculo"), "Cálculo II")).toBe("[Cálculo] II");
    // the accent as a character of its own, and a picture before the word
    expect(show(litWords("calculo"), "Ca\u0301lculo")).toBe("[Ca\u0301lculo]");
    expect(show(litWords("fin"), "👍 Final")).toBe("👍 [Fin]al");
  });

  it("one piece where two words meet", () => expect(show(litWords("ess essay"), "Essay")).toBe("[Essay]"));

  it("marks left out, and a close spelling lights the whole word", () => {
    expect(show(litWords("mar21"), "Do MAR2-1 now")).toBe("Do [MAR2-1] now");
    expect(show(litWords("calclus"), "Calculus notes")).toBe("[Calculus] notes");
  });

  it("the palette: as typed, else at the start of words; a hidden keyword lights nothing", () => {
    expect(show(litName("go to t"), "Go to Today")).toBe("[Go to T]oday");
    expect(show(litName("today go"), "Go to Today")).toBe("[Go] to [Today]");
    expect(show(litName("an ta"), "Plan the task")).toBe("Plan the [ta]sk");
    expect([score("undo", "Take it back", "undo") > 0, show(litName("undo"), "Take it back")]).toEqual([true, "Take it back"]);
  });

  it("a task search: its text and not its filters; the project it asks for lights up in the project", () => {
    expect(task("essay today -plan", "Essay plan today")).toBe("[Essay] plan today");
    expect(task('"say pl"', "Essay plan, say plenty")).toBe("Es[say pl]an, [say pl]enty");
    expect(task("say pl", "Essay plan", "exact")).toBe("Es[say pl]an");
    expect(task("pl say", "Essay plan", "exact")).toBe("Essay plan");
    const q = parseQuery("#phys essay", "2026-12-07");
    expect([show(q.lit, "Physics essay"), show(q.litProject, "Physics")]).toEqual(["Physics [essay]", "[Phys]ics"]);
    // not one left out
    expect(show(parseQuery("-#phys", "2026-12-07").litProject, "Physics")).toBe("Physics");
  });

  it("only exact terms, as written", () => expect(show(litTerms([{ text: "a b", exact: true }]), "ab a b")).toBe("ab [a b]"));
});
