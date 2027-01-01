import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// What the app calls each kind of free time (DESIGN §8.7; user, 31 Dec 2026): "work time" are the hours shed may plan in,
// "nothing planned" those of them no task has, and "free" only what can be taken off with every deadline still met.
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [join(dir, f.name)] : []));
/** Texts only: no comments, no imports, no keywords to search by (the old words still find things), nothing for the console. */
const texts = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*(\/\/|import )|console\.|the free time check crashed/.test(l)).map((l) => l.replace(/\s\/\/ .*$/, "").replace(/keywords: "[^"]*"/g, ""));

it("“free time” is only ever the time you can take off", () => {
  const found = files("src").flatMap((f) => {
    // the words to find commands and settings by, and what the check of the free time is called
    if (/logic.(settings|commands)\.ts$/.test(f)) return texts(readFileSync(f, "utf8")).filter((l) => /(title|name): "[^"]*(free time|free hours|work window)/i.test(l));
    if (/logic.review-sections\.ts$/.test(f)) return texts(readFileSync(f, "utf8")).filter((l) => /^\s*\["[^"]*", "[^"]*(free time|free hours|work window)/i.test(l));
    return texts(readFileSync(f, "utf8")).filter((l) => /\bfree (time|hours)\b|\bwork window\b/i.test(l)).map((l) => `${f}: ${l.trim()}`);
  });
  expect(found).toEqual([]);
});
