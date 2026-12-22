/**
 * Stichworte (docs/komponenten/stichworte.md): „#wort“ beim Speichern,
 * „+ Stichwort“ mit Vorschlag, Entfernen, Stichwort-Seite über Orte hinweg,
 * Suche mit Filter, Übersicht; am Handy öffnet die Auswahl ohne Tastatur.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, loginAsAdmin, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

async function newNote(page: Page, slug: string, title: string, content: string) {
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText(title);
}

test("Desktop: #wort, + Stichwort mit Vorschlag, Stichwort-Seite über Projekte, Suche mit Filter", async ({ page }) => {
  const tag = `Beikost${uid().slice(0, 6)}`;
  await loginAsAdmin(page);
  await createProject(page, `E2E Stichworte A ${uid()}`);
  const a = slugOf(page.url());
  await newNote(page, a, "Brei", `Heute Karotte #${tag}.`);
  // Aus dem Text erkannt, Etikett unter dem Titel.
  await expect(page.getByTestId("note-tags").getByTestId("tag-chip")).toHaveText([tag]);

  await createProject(page, `E2E Stichworte B ${uid()}`);
  const b = slugOf(page.url());
  await newNote(page, b, "Gläschen", "Ohne Stichwort im Text");
  const editor = page.getByTestId("note-tags");
  await editor.getByTestId("tag-add-open").click();
  // Vorschlag aus dem anderen Projekt antippen.
  await editor.getByTestId("tag-suggestion").filter({ hasText: tag }).click();
  await expect(editor.getByTestId("tag-chip")).toHaveText([tag]);
  // Neues Stichwort tippen, dann wieder entfernen.
  await editor.getByTestId("tag-add-input").fill("Glas");
  await editor.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(editor.getByTestId("tag-chip")).toHaveText([tag, "Glas"]);
  await editor.getByRole("button", { name: "Stichwort „Glas“ entfernen" }).click();
  await expect(editor.getByTestId("tag-chip")).toHaveText([tag]);
  // Keine neue Version.
  await expect(page.getByTestId("note-meta")).toContainText("Version 1");

  // Klick aufs Etikett: beide Notizen, aus beiden Projekten.
  await editor.getByTestId("tag-chip").click();
  await expect(page.getByTestId("tag-title")).toHaveText(tag);
  await expect(page.getByTestId("tag-item")).toHaveCount(2);
  await expect(page.getByTestId("tag-item-title")).toContainText(["Gläschen", "Brei"]);

  // Darin suchen: nur die Notiz mit Stichwort und „Karotte“.
  await page.getByTestId("tag-search-link").click();
  await expect(page.getByTestId("search-tag-filter")).toContainText(tag);
  await page.getByLabel("Suchanfrage").fill("Karotte");
  await page.getByRole("button", { name: "Suchen" }).click();
  await expect(page).toHaveURL(/stichwort=/);
  await expect(page.getByTestId("search-hit-title").first()).toHaveText("Brei");

  // Übersicht aller Stichworte.
  await page.goto("/stichworte");
  await expect(page.getByTestId("tags-list-item").filter({ hasText: tag })).toContainText("2");
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("+ Stichwort öffnet ohne Fokus im Feld; Vorschlag antippen", async ({ page }) => {
    const tag = `Mobil${uid().slice(0, 6)}`;
    await loginAsAdmin(page);
    await createProject(page, `E2E Stichworte mobil ${uid()}`);
    const slug = slugOf(page.url());
    await newNote(page, slug, "Erste", `#${tag}`);
    await newNote(page, slug, "Zweite", "Text");
    const editor = page.getByTestId("note-tags");
    await editor.getByTestId("tag-add-open").tap();
    await expect(editor.getByTestId("tag-add-panel")).toBeVisible();
    // Kein Fokus im Eingabefeld (sonst spränge die Tastatur auf).
    await expect(editor.getByTestId("tag-add-input")).not.toBeFocused();
    await editor.getByTestId("tag-suggestion").filter({ hasText: tag }).tap();
    await expect(editor.getByTestId("tag-chip")).toHaveText([tag]);
    expect((await editor.getByTestId("tag-remove").boundingBox())!.height).toBeGreaterThanOrEqual(32);
  });
});
