import { expect, test, type Page } from "@playwright/test";

// The status bar's free time, checked by the solver in its own worker. The example plans, on a fixed Wednesday
async function open(page: Page, example?: string) {
  await page.clock.setFixedTime(new Date("2026-12-09T10:05:00"));
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Layout" })).toBeVisible();
  if (example) await command(page, `Load example: ${example}`);
  await page.waitForTimeout(1000);
  await page.clock.setFixedTime(new Date("2026-12-16T10:05:00"));
  await page.reload();
}
async function command(page: Page, title: string) {
  await page.keyboard.press("Control+Shift+P");
  const box = page.getByRole("dialog", { name: /Tasks and commands/ });
  await box.getByLabel("Search tasks").fill(`>${title}`);
  await box.getByText(title).first().click();
  await expect(box).toHaveCount(0);
}

test("the status bar says what can be taken off, checked, and Review says the same", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, "App release");
  const free = page.getByTestId("free");
  await expect(free).toHaveAttribute("data-checked", "true", { timeout: 20_000 });
  await expect(free).toHaveText(/^(Today \S+ free of|All of today free|Nothing free today|No hours left today).* · \S+ free by .* \(critical\)$/);
  const room = (await free.textContent())!.match(/· (\S+) free by/)![1];
  await page.screenshot({ path: "test-results/free-bar.png" });
  await free.click();
  const row = page.getByRole("table", { name: "Room before deadlines" }).getByRole("row").filter({ hasText: "critical" });
  await expect(row.getByRole("cell").nth(1)).toHaveText(room);
  await command(page, "Review: what if I take it off?");
  const off = page.getByRole("table", { name: "What if I take it off?" });
  await expect(off).toBeInViewport();
  await expect(off.getByRole("button")).toHaveCount(3);
  await off.getByRole("button").first().click();
  await page.getByTestId("critical").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/free-review.png" });
  expect(errors).toEqual([]);
});

test("Review says what repeating events could give, and Configure changes it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, "This week");
  // the plan is in: Review doesn't grow above it any more
  await expect(page.getByTestId("free")).toHaveAttribute("data-checked", "true", { timeout: 20_000 });
  await command(page, "Review: if events gave way");
  const says = page.getByTestId("gives");
  await expect(says).toBeInViewport();
  await expect(says).toHaveText(/^Up to \S+ more by /);
  const before = await says.textContent();
  await page.screenshot({ path: "test-results/gives.png" });
  await command(page, "Events that can give time: configure");
  const rows = page.getByRole("list", { name: /What events can give/ }).getByRole("listitem");
  const first = await rows.first().getAttribute("aria-label");
  await expect(rows.first().getByRole("button", { name: "Never" })).toBeFocused();
  await command(page, "Events that can give time: this one can be shorter");
  await expect(rows.first()).toHaveAttribute("aria-label", first!);
  await expect(rows.first().getByLabel("At least this long")).toBeVisible();
  await expect(says).not.toHaveText(before!);
  await page.screenshot({ path: "test-results/gives-configure.png" });
  await page.keyboard.press("Control+z");
  await expect(says).toHaveText(before!);
  expect(errors).toEqual([]);
});
