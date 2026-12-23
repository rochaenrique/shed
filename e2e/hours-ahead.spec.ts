import { expect, test, type Page } from "@playwright/test";

// Review says where the hours ahead go, and the palette where a new task landed. The example plans, on a fixed Wednesday
async function open(page: Page, example?: string) {
  await page.clock.setFixedTime(new Date("2026-12-09T10:05:00"));
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  if (example) await command(page, `Load example: ${example}`);
  await page.waitForTimeout(1000);
  // the examples start the Monday after: a Wednesday inside the plan
  await page.clock.setFixedTime(new Date("2026-12-16T10:05:00"));
  await page.reload();
  await settled(page);
}
async function settled(page: Page) {
  await page.waitForTimeout(700);
  await expect(page.locator("footer")).not.toContainText(/refining|solving|planning(?! from today)/i, { timeout: 15_000 });
}
async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await box.getByText(title).first().click();
  await expect(box).toHaveCount(0);
}
const minutes = (t: string | null) => [...(t ?? "").matchAll(/(\d+)(h|m|(?=$))/g)].reduce((s, [, n, u]) => s + Number(n) * (u === "h" ? 60 : 1), 0);

test("Review: the hours ahead, stage by stage, end in the free hours of the days", async ({ page }) => {
  await open(page, "Semester");
  await command(page, "Review: where the hours ahead go");
  const stages = page.getByRole("table", { name: "Hours ahead, stage by stage" });
  await expect(stages).toBeInViewport();
  const free = await stages.getByRole("row").last().getByRole("cell").first().textContent();
  const days = await page.getByRole("table", { name: "Hours ahead by day" }).getByRole("row").locator("td:nth-child(2)").allTextContents();
  // each number is shown rounded to the quarter hour
  expect(Math.abs(minutes(free) - days.reduce((s, d) => s + minutes(d), 0))).toBeLessThanOrEqual(10 * days.length);
  const classes = stages.getByRole("button", { name: "Repeating events" });
  await classes.click();
  await expect(classes).toHaveAttribute("aria-expanded", "true");
});
test("a task added from the palette says where it landed, and warns when it doesn't fit", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: /Tasks and commands/ });
  const box = palette.getByLabel("Search tasks");
  await box.fill("Zebra 1h due tomorrow");
  await page.keyboard.press("Enter");
  const said = palette.getByRole("status");
  await expect(said).toContainText(/Added “Zebra” · (today|Thu Dec 17) \d\d:\d\d–\d\d:\d\d/, { timeout: 15_000 });
  await box.fill("Giraffe 20h due tomorrow");
  await page.keyboard.press("Enter");
  await expect(said).toContainText(/Added “Giraffe” · .* of it doesn't fit before Thu Dec 17\./, { timeout: 15_000 });
  await said.getByRole("button", { name: "Undo" }).click();
  await expect(said).toHaveCount(0);
});
