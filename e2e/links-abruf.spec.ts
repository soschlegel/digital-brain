/**
 * Zielseiten gespeicherter Links abrufen (docs/komponenten/links.md):
 * Schalter in der Administration (instanzweit → @pflicht, läuft allein),
 * Datenschutzerklärung folgt dem Schalter, Link auf eine lokale Testseite
 * (scripts/link-target-fake.mjs) wird abgerufen, Titel aus der Seite,
 * Seitentext nur als Text, Suche findet ein Wort, das nur auf der Seite
 * steht; interne Ziele (direkt und per Weiterleitung) werden blockiert und
 * so angezeigt; „Neu abrufen“; Mobilprofil ohne Überlauf; ausschalten.
 */
import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, loginAsAdmin, uid, expand } from "./support/helpers";

const TARGET = process.env.LINK_TARGET_URL ?? "";

async function setFetch(page: Page, on: boolean) {
  await page.goto("/verwaltung");
  const box = page.getByTestId("bookmark-fetch-settings");
  const status = box.getByTestId("bookmark-fetch-settings-status");
  if (on && (await status.textContent())?.includes("Ausgeschaltet")) await box.getByRole("button", { name: "Einschalten" }).click();
  if (!on && (await status.textContent())?.includes("Eingeschaltet")) await box.getByRole("button", { name: "Ausschalten" }).click();
  await expect(status).toContainText(on ? "Eingeschaltet" : "Ausgeschaltet");
}

/** Speichert eine Adresse über das Schnellfeld und öffnet die Detailseite des neuesten Links. */
async function saveAndOpen(page: Page, listUrl: string, url: string) {
  await page.goto(listUrl);
  await expand(page, "new-bookmark");
  await page.locator("#bookmark-url").fill(url);
  await page.getByRole("button", { name: "Link speichern" }).click();
  await expect(page.getByTestId("bookmark-saved")).toBeVisible();
  await page.getByTestId("bookmark-item").first().getByRole("link", { name: /^Details zu/ }).click();
  await expect(page.getByTestId("bookmark-fetch")).toBeVisible();
}

test("Links abrufen: einschalten, Testseite abrufen und finden, interne Ziele blockiert, ausschalten @pflicht", async ({ page }) => {
  test.setTimeout(240_000);
  expect(TARGET).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  acceptDialogs(page);
  await loginAsAdmin(page);

  // Standard: aus — die Datenschutzerklärung sagt, dass keine Links abgerufen werden.
  await page.goto("/verwaltung");
  await expect(page.getByTestId("bookmark-fetch-settings-status")).toContainText("Ausgeschaltet");
  await page.goto("/datenschutz");
  await expect(page.locator("main")).toContainText("ruft keine gespeicherten Links ab");

  try {
    await setFetch(page, true);
    expect((await page.getByTestId("bookmark-fetch-settings").textContent()) ?? "").toContain("IP-Adresse dieses Servers");
    await page.goto("/datenschutz");
    await expect(page.locator("main")).toContainText("Zielseiten gespeicherter Links");
    await expect(page.locator("main")).not.toContainText("ruft keine gespeicherten Links ab");

    await createProject(page, `E2E Linkabruf ${uid()}`);
    const listUrl = `${page.url()}/links`;

    // Testseite: wird abgerufen, Titel kommt aus der Seite (automatischer Titel wird ersetzt).
    await saveAndOpen(page, listUrl, `${TARGET}/artikel.html`);
    const panel = page.getByTestId("bookmark-fetch");
    await expect(panel).toHaveAttribute("data-state", "FETCHED", { timeout: 60_000 });
    await expect(page.getByTestId("bookmark-title")).toHaveText("Pflegeanleitung für Zimmerfarne");
    await expect(page.getByTestId("bookmark-description")).toHaveText("Wie Zimmerfarne gesund bleiben.");
    await expect(panel.getByTestId("bookmark-fetch-status")).toContainText("Abgerufen am");
    await expect(panel.getByTestId("bookmark-fetch-title")).toHaveText("Pflegeanleitung für Zimmerfarne");
    // Seitentext eingeklappt, nur als Text; ohne Skript, Navigation und Fußzeile.
    const text = panel.getByTestId("bookmark-fetch-text");
    await expect(text).toBeHidden();
    await panel.getByTestId("bookmark-fetch-details").locator("summary").click();
    await expect(text).toContainText("Schachtelhalmwedel");
    await expect(text).not.toContainText("nicht ausführen");
    await expect(text).not.toContainText("Impressum");
    await expect(text.locator("*")).toHaveCount(0);
    const detailUrl = page.url();

    // Mobil: kein waagerechtes Scrollen auf der Detailseite
    await page.setViewportSize({ width: 375, height: 800 });
    await page.reload();
    await expect(page.getByTestId("bookmark-fetch")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Liste: dezenter Hinweis
    await page.goto(listUrl);
    await expect(page.getByTestId("bookmark-item").first().getByTestId("bookmark-fetch-badge")).toHaveText("Seite abgerufen");

    // Suche findet ein Wort, das nur auf der Seite steht — gekennzeichnet als Seitentext.
    await page.goto(detailUrl);
    await expect(page.getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
    await page.goto(`/suche?q=${encodeURIComponent("Schachtelhalmwedel")}`);
    const hit = page.getByTestId("search-hit").filter({ hasText: "Pflegeanleitung für Zimmerfarne" }).first();
    await expect(hit).toBeVisible();
    await expect(hit.getByTestId("search-hit-from-page")).toHaveText("Aus dem Text der abgerufenen Zielseite");
    await hit.getByRole("link", { name: "Pflegeanleitung für Zimmerfarne" }).click();
    await expect(page).toHaveURL(detailUrl);

    // Neu abrufen
    await page.getByTestId("bookmark-fetch").getByRole("button", { name: "Neu abrufen" }).click();
    await expect(page.getByTestId("bookmark-fetch")).toHaveAttribute("data-state", "FETCHED", { timeout: 60_000 });

    // Interne Adresse: blockiert, mit Grund
    await saveAndOpen(page, listUrl, "http://192.168.0.1/intern");
    await expect(page.getByTestId("bookmark-fetch")).toHaveAttribute("data-state", "BLOCKED", { timeout: 60_000 });
    await expect(page.getByTestId("bookmark-fetch-status")).toContainText("Adresse nicht erlaubt");
    await expect(page.getByTestId("bookmark-fetch-reason")).toHaveText("Interne Adressen werden nicht abgerufen.");

    // Weiterleitung von der Testseite ins interne Netz: ebenfalls blockiert
    await saveAndOpen(page, listUrl, `${TARGET}/umleitung`);
    await expect(page.getByTestId("bookmark-fetch")).toHaveAttribute("data-state", "BLOCKED", { timeout: 60_000 });

    // Nicht auswertbarer Inhaltstyp
    await saveAndOpen(page, listUrl, `${TARGET}/bild.png`);
    await expect(page.getByTestId("bookmark-fetch")).toHaveAttribute("data-state", "UNSUPPORTED", { timeout: 60_000 });
    await expect(page.getByTestId("bookmark-fetch-reason")).toContainText("image/png");
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
    await setFetch(page, false);
  }

  // Aus: kein Knopf mehr, gespeicherter Stand bleibt; Datenschutz wieder wie vorher.
  await page.goto("/datenschutz");
  await expect(page.locator("main")).toContainText("ruft keine gespeicherten Links ab");
});
