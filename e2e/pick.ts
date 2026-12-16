import type { Locator, Page } from "@playwright/test";

/** Opens the app's time or date field (pickers.tsx, never the browser's), types `text` and presses Enter, as a person would. */
export async function pick(page: Page, field: Locator, text: string) {
  await field.click();
  const box = page.getByLabel("Type a time").or(page.getByLabel("Type a day"));
  await box.fill(text);
  await box.press("Enter");
}
