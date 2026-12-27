/**
 * Wiedervorlage „Später wieder zeigen“ (docs/komponenten/wiedervorlage.md):
 * Setzen über „Mehr“ (Schnellwahl und freie Eingabe), Etikett, „Wieder da“
 * auf der Übersicht mit Später und Gesehen; am Handy ohne waagerechten
 * Überlauf, auch mit langem Titel.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, loginAsAdmin, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

async function newNote(page: Page, slug: string, title: string) {
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, "Inhalt");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText(title);
}

async function setFromMenu(page: Page, text: string) {
  await page.getByTestId("content-more").locator("summary").click();
  const form = page.getByTestId("resurface-form");
  await form.getByTestId("resurface-input").fill(text);
  await form.getByTestId("resurface-input").press("Enter");
}

test("Desktop: setzen, ändern, „Wieder da“ mit Später und Gesehen", async ({ page }) => {
  const title = `Kita-Anmeldung ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, `E2E Wiedervorlage ${uid()}`);
  const slug = slugOf(page.url());
  await newNote(page, slug, title);

  await setFromMenu(page, "ab Februar");
  await expect(page.getByTestId("resurface-label")).toContainText(/Wieder ab 1\.2\.\d{4}/);
  // Keine neue Version.
  await expect(page.getByTestId("note-meta")).toContainText("Version 1");

  // Das Menü ist zu, die Rückmeldung steht unten, der Fokus auf „Mehr“.
  await expect(page.getByTestId("content-more")).not.toHaveAttribute("open");
  await expect(page.getByTestId("toast")).toContainText(/Wieder ab 1\.2\.\d{4}/);
  await expect(page.getByTestId("content-more").locator("summary")).toBeFocused();

  // Über das Etikett auf heute ändern → „Wieder da“ (der erste Klick trifft gleich das Etikett).
  await page.getByTestId("resurface-label").click();
  const change = page.getByTestId("resurface-change-form");
  await change.getByTestId("resurface-input").fill("heute");
  await change.getByRole("button", { name: "Setzen" }).click();
  await expect(page.getByTestId("resurface-label")).toContainText("Wieder da seit");

  // Übersicht: Abschnitt mit dem Eintrag; Öffnen legt ihn nicht weg.
  await page.goto("/");
  const item = page.getByTestId("resurface-item").filter({ hasText: title });
  await expect(item).toContainText("seit heute");
  await item.getByTestId("resurface-title").click();
  await expect(page.getByTestId("note-title")).toContainText(title);
  await page.goto("/");
  await expect(item).toBeVisible();

  // Später → in 1 Woche: weg von der Übersicht.
  await item.getByTestId("resurface-later").locator("summary").click();
  await item.getByTestId("resurface-later-form").getByTestId("resurface-choice-1w").click();
  await expect(item).toHaveCount(0);

  // Wieder heute, dann Gesehen.
  await page.goto(`/projekte/${slug}/notizen`);
  await page.getByRole("link", { name: title }).click();
  await page.getByTestId("resurface-label").click();
  await page.getByTestId("resurface-change-form").getByTestId("resurface-input").fill("heute");
  await page.getByTestId("resurface-change-form").getByRole("button", { name: "Setzen" }).click();
  await expect(page.getByTestId("resurface-label")).toContainText("Wieder da seit");
  await page.goto("/");
  await item.getByRole("button", { name: "Gesehen" }).click();
  await expect(item).toHaveCount(0);

  // Unverständliches → Meldung, nichts gesetzt.
  await page.goto(`/projekte/${slug}/notizen`);
  await page.getByRole("link", { name: title }).click();
  await setFromMenu(page, "irgendwann");
  await expect(page.getByTestId("resurface-form").getByRole("alert")).toContainText("nicht verstanden");
  await expect(page.getByTestId("resurface-label")).toHaveCount(0);
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Schnellwahl ohne Tastatur, langer Titel ohne Überlauf in „Wieder da“", async ({ page }) => {
    const title = `Sehr-langer-Titel-ohne-Leerzeichen-für-die-Kita-Anmeldung-und-Unterlagen-${uid()}`;
    await loginAsAdmin(page);
    await createProject(page, `E2E Wiedervorlage mobil mit einem ziemlich langen Projektnamen ${uid()}`);
    const slug = slugOf(page.url());
    await newNote(page, slug, title);
    await page.getByTestId("content-more").locator("summary").tap();
    const form = page.getByTestId("resurface-form");
    await expect(form.getByTestId("resurface-input")).not.toBeFocused();
    await form.getByTestId("resurface-choice-1m").tap();
    await expect(page.getByTestId("resurface-label")).toContainText("Wieder ab");

    // Das Menü „Mehr“ ist zu und verdeckt das Etikett nicht.
    await expect(page.getByTestId("content-more")).not.toHaveAttribute("open");
    await page.getByTestId("resurface-label").tap();
    await page.getByTestId("resurface-change-form").getByTestId("resurface-input").fill("heute");
    await page.getByTestId("resurface-change-form").getByRole("button", { name: "Setzen" }).tap();
    await expect(page.getByTestId("resurface-label")).toContainText("Wieder da seit");

    await page.goto("/");
    await expect(page.getByTestId("resurface-item").filter({ hasText: title })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
