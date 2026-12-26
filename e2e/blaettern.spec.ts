/**
 * Listen blättern (docs/komponenten/oberflaeche.md, „Listen blättern“):
 * Seite in der Adresse neben dem Filter, zu hohe Seite → letzte,
 * Filterwechsel → Seite 1, Auswahl nur auf der gezeigten Seite, Trefflächen
 * am Handy. Die vielen Einträge kommen direkt in die Datenbank — über die
 * Oberfläche dauerte das Minuten.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { createProject, loginAsAdmin, uid } from "./support/helpers";

const LINKS = 230;

/** Projekt mit 230 Links „Link 001“ (älteste Änderung) bis „Link 230“; jeder zehnte heißt „Rezept …“. */
async function projectWithLinks(page: Page): Promise<string> {
  await createProject(page, `E2E Blättern ${uid()}`);
  const base = new URL(page.url()).pathname;
  await withDb((c) =>
    c.query(
      `INSERT INTO "Bookmark" ("id", "projectId", "url", "title", "createdAt", "updatedAt")
       SELECT 'e2e' || substr(md5(p."id" || g), 1, 22), p."id", 'https://example.org/' || g,
              CASE WHEN g % 10 = 0 THEN 'Rezept ' ELSE 'Link ' END || lpad(g::text, 3, '0'),
              now() - interval '1 day' + g * interval '1 second', now() - interval '1 day' + g * interval '1 second'
       FROM "Project" p, generate_series(1, $2::int) g WHERE p."slug" = $1`,
      [base.split("/").pop(), LINKS],
    ),
  );
  return base;
}

test("Links: blättern, zu hohe Seite, Filter, Auswahl je Seite", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  const base = await projectWithLinks(page);
  const items = page.getByTestId("bookmark-item");

  await page.goto(`${base}/links`);
  await expect(items).toHaveCount(100);
  await expect(page.getByTestId("pager-current")).toHaveText("Seite 1 von 3");
  await expect(page.getByTestId("pager-range")).toHaveText("1–100 von 230");
  await expect(page.getByTestId("pager-prev")).toHaveCount(0);
  await expect(items.first()).toContainText("Rezept 230");

  await page.getByTestId("pager-next").click();
  await expect(page).toHaveURL(/[?&]seite=2$/);
  await expect(items.first()).toContainText("Rezept 130");

  // Auswahl gilt je Seite: „Alle auf dieser Seite“, und Blättern leert sie.
  await page.getByTestId("select-mode").click();
  await expect(page.getByTestId("select-all")).toHaveText("Alle auf dieser Seite");
  await page.getByTestId("select-all").click();
  await expect(page.getByTestId("bulk-count")).toContainText("100 ausgewählt");
  await page.getByTestId("pager-next").click();
  await expect(items).toHaveCount(30);
  await expect(page.getByTestId("bulk-count")).toHaveText("Nichts ausgewählt");
  await expect(page.getByTestId("pager-next")).toHaveCount(0);

  // Alte Adresse hinter dem Ende: letzte Seite.
  await page.goto(`${base}/links?seite=99`);
  await expect(page.getByTestId("pager-current")).toHaveText("Seite 3 von 3");

  // Filter über alle Seiten, wieder ab Seite 1.
  await page.getByLabel("Links filtern").fill("Rezept");
  await page.getByRole("button", { name: "Filtern" }).click();
  await expect(page).not.toHaveURL(/seite=/);
  await expect(items).toHaveCount(23);
  await expect(page.getByTestId("pager")).toHaveCount(0);
});

test.describe("Mobil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Seitenleiste: Trefflächen ≥ 44 px, kein waagerechtes Scrollen", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);
    const base = await projectWithLinks(page);
    await page.goto(`${base}/links?seite=2`);
    for (const id of ["pager-prev", "pager-next"]) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByTestId("pager-prev").tap();
    await expect(page.getByTestId("pager-current")).toHaveText("Seite 1 von 3");
  });
});
