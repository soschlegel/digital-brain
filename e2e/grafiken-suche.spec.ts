/**
 * Grafik wird über die Suche gefunden (#16): Mermaid-Grafik mit eindeutigem
 * Begriff anlegen, warten bis indexiert, Suche findet sie, der Treffer führt
 * zur Grafik.
 */
import { expect, test } from "@playwright/test";

import { createProject, loginAsAdmin, uid } from "./support/helpers";

test("Mermaid-Grafik ist über die Suche auffindbar und der Treffer führt zur Grafik", async ({ page }) => {
  test.setTimeout(180_000);
  const term = `Zitronenfalter${uid()}`;
  const title = `Schmetterlinge ${uid()}`;

  await loginAsAdmin(page);
  await createProject(page, `E2E Grafiksuche ${uid()}`);
  await page.getByRole("link", { name: "Grafiken", exact: true }).click();
  await page.locator("#new-diagram-title").fill(title);
  await page.locator("#new-diagram-kind").selectOption("MERMAID");
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText(title);
  const diagramUrl = new URL(page.url()).pathname;

  await page.getByTestId("mermaid-source").fill(`flowchart LR\n  Raupe --> Puppe --> ${term}`);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("save-status")).toHaveText(/Gespeichert \(Version 2\)/);

  // Warten, bis der Worker die Grafik indexiert hat (Suche über die API mit Sitzung).
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/api/search?q=${encodeURIComponent(term)}&type=DIAGRAM&limit=5`);
        const body = (await res.json()) as { hits: Array<{ title: string; href: string; sourceType: string }> };
        return body.hits.some((h) => h.sourceType === "DIAGRAM" && h.title.includes(title) && h.href === diagramUrl);
      },
      { timeout: 120_000, intervals: [1000, 2000, 3000] },
    )
    .toBe(true);

  // Suche in der Oberfläche: Treffer mit Art „Grafiken“, Link führt zur Grafik
  await page.goto(`/suche?q=${encodeURIComponent(term)}`);
  const hit = page.getByTestId("search-hit").filter({ hasText: "Grafiken" }).first();
  await expect(hit.getByRole("link")).toContainText(title);
  await expect(hit).toContainText(term);
  await hit.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${diagramUrl}$`));
  await expect(page.getByTestId("diagram-heading")).toHaveText(title);
});
