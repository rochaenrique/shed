import { expect, test } from "@playwright/test";

const NOW = new Date("2027-01-13T10:00:00");

/** The stored plan (IndexedDB "shed", the app's own copy), changed in place: `fn` gets the file's JSON. */
async function editStored(page: import("@playwright/test").Page, fn: string) {
  await page.evaluate(async (body) => {
    const change = new Function("f", body) as (f: Record<string, unknown>) => void;
    const db = await new Promise<IDBDatabase>((ok, fail) => {
      const r = indexedDB.open("shed");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const store = db.transaction("trees", "readwrite").objectStore("trees");
    const recs = await new Promise<{ file: string }[]>((ok) => {
      const r = store.getAll();
      r.onsuccess = () => ok(r.result);
    });
    for (const rec of recs) {
      const f = JSON.parse(rec.file);
      change(f);
      rec.file = JSON.stringify(f);
      await new Promise((ok) => (store.put(rec).onsuccess = ok));
    }
    db.close();
  }, fn);
}

test("a damaged older version: the plan still opens, says so, and keeps working", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await page.goto("/");
  const name = page.getByLabel("Plan name");
  await expect(name).toBeVisible();
  // two lines of versions: "Draft B", then undo and "Draft C" (B is left on its own line)
  await name.fill("Draft B");
  await name.blur();
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+z");
  await name.fill("Draft C");
  await name.blur();
  await page.waitForTimeout(1500); // saved

  // B damaged in the stored copy, as if an older build had written it
  await editStored(
    page,
    `const nodes = f.tree.nodes, up = new Set();
     for (let at = f.tree.head; at; at = nodes[at].parentId) up.add(at);
     const off = Object.keys(nodes).find((id) => !up.has(id));
     const { d, ...meta } = nodes[off];
     nodes[off] = { ...meta, inputs: { horizon: "not a horizon" } };
     f.schema = "an older build";`,
  );
  await page.reload();
  await expect(page.getByLabel("Plan name")).toHaveValue("Draft C");
  await expect(page.getByRole("status").filter({ hasText: "An older version of this plan can't be read" })).toBeVisible();
  // still editable and saved
  await page.getByLabel("Plan name").fill("Draft D");
  await page.getByLabel("Plan name").blur();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByLabel("Plan name")).toHaveValue("Draft D");
  await expect(page.getByRole("status").filter({ hasText: "can't be read" })).toBeVisible(); // kept as it was, not fixed silently
});
