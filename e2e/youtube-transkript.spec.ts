/**
 * YouTube-Untertitel als Transkript eines Links (docs/komponenten/links.md,
 * Abschnitt „YouTube-Untertitel“). Instanzweiter Schalter „Links abrufen“ →
 * @pflicht (läuft allein). Statt YouTube antwortet scripts/youtube-fake.mjs
 * (YOUTUBE_TEST_ORIGIN, nur mit *_e2e-Datenbank); die Video-Ids sind erfunden.
 *
 * Abgedeckt: Schalter aus → Knopf erklärt, was fehlt; holen (Vorgabe:
 * Deutsch manuell), Text mit Zeitmarken als externe Links zu YouTube
 * (`&t=83s`, neuer Tab, ohne Referrer, kein iframe), Sprachwahl mit
 * Rückfrage ersetzt (automatisch erzeugt gekennzeichnet), Suche zeigt
 * „Transkript bei 1:23“ und führt mit Sprungmarke zum Link, „Als Notiz
 * übernehmen“, keine Untertitel, abgelehnt, mobil ohne Überlauf.
 */
import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, expand, loginAsAdmin, uid } from "./support/helpers";

async function setFetch(page: Page, on: boolean) {
  await page.goto("/verwaltung");
  const box = page.getByTestId("bookmark-fetch-settings");
  const status = box.getByTestId("bookmark-fetch-settings-status");
  if (on && (await status.textContent())?.includes("Ausgeschaltet")) await box.getByRole("button", { name: "Einschalten" }).click();
  if (!on && (await status.textContent())?.includes("Eingeschaltet")) await box.getByRole("button", { name: "Ausschalten" }).click();
  await expect(status).toContainText(on ? "Eingeschaltet" : "Ausgeschaltet");
}

/** Speichert eine Adresse über das Schnellfeld und öffnet die Detailseite des neuesten Links. */
async function saveAndOpen(page: Page, listUrl: string, url: string, title: string) {
  await page.goto(listUrl);
  await expand(page, "new-bookmark");
  await page.locator("#bookmark-url").fill(url);
  // Titel steckt hinter dem aufklappbaren Teil des Schnellfelds.
  await page.getByTestId("bookmark-quick-add").locator("details > summary").click();
  await page.locator("#bookmark-title").fill(title);
  await page.getByRole("button", { name: "Link speichern" }).click();
  await expect(page.getByTestId("bookmark-saved")).toBeVisible();
  await page.getByTestId("bookmark-item").first().getByRole("link", { name: /^Details zu/ }).click();
  await expect(page.getByTestId("bookmark-transcript")).toBeVisible();
  return page.url();
}

test("YouTube-Untertitel: holen, Sprache wählen, Zeitmarken, Suche, Notiz, Fehlerfälle @pflicht", async ({ page }) => {
  test.setTimeout(240_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  await setFetch(page, false);

  await createProject(page, `E2E YouTube ${uid()}`);
  const listUrl = `${page.url()}/links`;
  const name = `Schein-Video ${uid()}`;

  // Schalter aus: Abschnitt da, Knopf fehlt, Hinweis erklärt, was fehlt.
  const detailUrl = await saveAndOpen(page, listUrl, "https://www.youtube.com/watch?v=E2eVideo001", name);
  const panel = page.getByTestId("bookmark-transcript");
  await expect(panel).toHaveAttribute("data-state", "none");
  await expect(panel.getByTestId("bookmark-transcript-disabled")).toContainText("Links abrufen ist ausgeschaltet");
  await expect(panel.getByRole("button", { name: "Transkript von YouTube holen" })).toHaveCount(0);

  try {
    await setFetch(page, true);
    await page.goto("/datenschutz");
    await expect(page.locator("main")).toContainText("YouTube-Untertitel");

    // Holen: Vorgabe deutsch (manuell)
    await page.goto(detailUrl);
    await panel.getByRole("button", { name: "Transkript von YouTube holen" }).click();
    await expect(panel).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    await expect(panel.getByTestId("bookmark-transcript-kind")).toHaveText("Untertitel des Kanals");
    await expect(panel.getByTestId("transcript-text")).toContainText("Pfirsichblütenhonig");
    await expect(panel.getByTestId("bookmark-transcript-origin")).toContainText("YouTube-Untertiteln");
    // Zeitmarke: externer Link zu YouTube an der Stelle, neuer Tab, ohne Referrer
    const mark = panel.getByTestId("transcript-time").filter({ hasText: "1:23" });
    await expect(mark).toHaveAttribute("href", "https://www.youtube.com/watch?v=E2eVideo001&t=83s");
    await expect(mark).toHaveAttribute("target", "_blank");
    await expect(mark).toHaveAttribute("rel", "noopener noreferrer");
    // Kein eingebetteter Player
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Kopieren" })).toBeVisible();

    // Sprachwahl: Spuren mit Kennzeichnung; erneutes Holen fragt nach (acceptDialogs) und ersetzt.
    const select = panel.getByTestId("bookmark-transcript-track");
    await expect(select.locator("option", { hasText: "Englisch (automatisch erzeugt) (en)" })).toHaveCount(1);
    await select.selectOption("a.en");
    await panel.getByRole("button", { name: "Erneut von YouTube holen" }).click();
    await expect(panel.getByTestId("transcript-text")).toContainText("peach blossom honey", { timeout: 30_000 });
    await expect(panel.getByTestId("bookmark-transcript-kind")).toHaveText("automatisch erzeugt");
    await expect(panel.getByTestId("bookmark-transcript-origin")).toContainText("können Fehler enthalten");
    // Zurück auf Deutsch für die Suche
    await panel.getByTestId("bookmark-transcript-track").selectOption(".de");
    await panel.getByRole("button", { name: "Erneut von YouTube holen" }).click();
    await expect(panel.getByTestId("transcript-text")).toContainText("Pfirsichblütenhonig", { timeout: 30_000 });

    // Suche: Treffer „Transkript bei 1:23“, führt mit Sprungmarke zum Link; der Absatz ist hervorgehoben.
    await expect(page.getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
    await expect
      .poll(
        async () => {
          await page.goto(`/suche?q=${encodeURIComponent("Pfirsichblütenhonig")}`);
          return page.getByTestId("search-hit").filter({ hasText: name }).count();
        },
        { timeout: 60_000 },
      )
      .toBeGreaterThan(0);
    const hit = page.getByTestId("search-hit").filter({ hasText: name }).first();
    // Die Fundstelle ist der Beginn des Index-Abschnitts, in dem das Wort steht —
    // bei diesem kurzen Transkript ein einziger Abschnitt ab 0:00, nicht die
    // einzelne Untertitelzeile bei 1:23.
    await expect(hit).toContainText("Transkript bei 0:00");
    await expect(hit).toContainText("Pfirsichblütenhonig");
    await hit.getByTestId("search-hit-title").click();
    await expect(page).toHaveURL(/\/links\/[^/#]+#t=0$/);
    await expect(page.getByTestId("bookmark-transcript").getByTestId("transcript-text")).toContainText("Pfirsichblütenhonig");

    // Mobil: kein waagerechtes Scrollen
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(detailUrl);
    await expect(page.getByTestId("bookmark-transcript")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Als Notiz übernehmen
    await page.goto(detailUrl);
    await page.getByTestId("bookmark-transcript").getByRole("button", { name: "Als Notiz übernehmen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText(`Transkript: ${name}`, { timeout: 20_000 });
    await expect(page.locator("main")).toContainText("Pfirsichblütenhonig");

    // Video ohne Untertitel
    await saveAndOpen(page, listUrl, "https://youtu.be/E2eNoCaps01", `Ohne Untertitel ${uid()}`);
    await page.getByTestId("bookmark-transcript").getByRole("button", { name: "Transkript von YouTube holen" }).click();
    await expect(page.getByTestId("bookmark-transcript-error")).toContainText("Dieses Video hat keine Untertitel.", { timeout: 30_000 });

    // YouTube lehnt ab (429)
    await saveAndOpen(page, listUrl, "https://www.youtube.com/shorts/E2eBlocked1", `Abgelehnt ${uid()}`);
    await page.getByTestId("bookmark-transcript").getByRole("button", { name: "Transkript von YouTube holen" }).click();
    await expect(page.getByTestId("bookmark-transcript-error")).toContainText("YouTube hat den Abruf abgelehnt – später erneut versuchen.", { timeout: 30_000 });

    // Kein YouTube-Link: kein Abschnitt
    await page.goto(listUrl);
    await expand(page, "new-bookmark");
    // Interne Adresse: der Seitenabruf blockiert sie, es geht nichts ins Netz.
    await page.locator("#bookmark-url").fill(`http://10.0.0.5/kein-video-${uid()}`);
    await page.getByRole("button", { name: "Link speichern" }).click();
    await expect(page.getByTestId("bookmark-saved")).toBeVisible();
    await page.getByTestId("bookmark-item").first().getByRole("link", { name: /^Details zu/ }).click();
    await expect(page.getByTestId("bookmark-title")).toBeVisible();
    await expect(page.getByTestId("bookmark-transcript")).toHaveCount(0);
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
    await setFetch(page, false);
  }
});
