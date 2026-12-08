import { expect, test } from "@playwright/test";

import { createProject, loginAsAdmin, uid } from "./support/helpers";

// Viele Projekte: Der Inhalt der Schublade ist länger als der Bildschirm. Dann
// darf nur die Liste scrollen — scrollt der Dialog selbst mit, rutscht die
// Fläche nach oben aus dem Bild (so geschehen nach dem Einbau der Bereiche).
test("Handy-Schublade: lange Liste scrollt innen, die Fläche bleibt bildschirmhoch", async ({ page }) => {
  test.setTimeout(240_000);
  await loginAsAdmin(page);
  const tag = uid();
  for (let i = 0; i < 16; i++) await createProject(page, `Lang ${tag} ${String(i).padStart(2, "0")}`);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/");
  await page.getByTestId("drawer-open").click();
  const drawer = page.getByTestId("drawer");
  await expect(drawer).toBeVisible();
  const m = await drawer.evaluate((d: HTMLElement) => {
    const inner = d.firstElementChild as HTMLElement;
    inner.scrollTop = 99999;
    d.scrollTop = 99999;
    const r = inner.getBoundingClientRect();
    return { dialogScroll: d.scrollTop, innerScroll: inner.scrollTop, innerTop: r.top, innerBottom: r.bottom, vh: window.innerHeight };
  });
  expect(m.innerScroll).toBeGreaterThan(0); // die Liste ist wirklich länger als der Bildschirm
  expect(m.dialogScroll).toBe(0);
  expect(m.innerTop).toBe(0);
  expect(m.innerBottom).toBe(m.vh);
});

// Die Suche setzt den Fokus selbst ins Feld; unter Android bleibt er auch nach
// dem Schließen der Tastatur stehen. Die Leiste darf deshalb nicht am Fokus
// hängen, sondern nur an der wirklich offenen Tastatur.
test("Handy: untere Leiste bleibt auf der Suche sichtbar, auch mit Fokus im Suchfeld", async ({ page }) => {
  await loginAsAdmin(page);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/suche");
  const bar = page.getByTestId("bottom-nav");
  await expect(bar).toBeVisible();
  await page.locator('main input[name="q"]').first().focus();
  await expect(bar).toBeVisible();
  // Tastatur offen (Kennzeichen am <html>) → Leiste weg; ohne Kennzeichen wieder da.
  await page.evaluate(() => (document.documentElement.dataset.tastatur = "offen"));
  await expect(bar).toBeHidden();
  await page.evaluate(() => delete document.documentElement.dataset.tastatur);
  await expect(bar).toBeVisible();
});
