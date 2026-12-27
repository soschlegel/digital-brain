/**
 * Wiedervorlage „Später wieder zeigen“ (docs/komponenten/wiedervorlage.md):
 * Setzen über „Mehr“ (Schnellwahl und freie Eingabe), Etikett, „Wieder da“
 * auf der Übersicht mit Später und Gesehen; Dateien ebenso, Etikett in den
 * Listen; am Handy ohne waagerechten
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

  // Etikett auch in der Liste und in der Notizen-Ansicht.
  const noteUrl = page.url();
  await page.goto(`/projekte/${slug}/notizen`);
  await expect(page.getByTestId("note-row").filter({ hasText: title }).getByTestId("resurface-list-badge")).toContainText(/ab 1\.2\./);
  await page.goto(`/notizen?ort=${slug}`);
  await expect(page.getByTestId("note-browser-item").filter({ hasText: title }).getByTestId("resurface-list-badge")).toContainText(/ab 1\.2\./);
  await page.goto(noteUrl);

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
  // Der Fokus fällt nicht auf die Seite zurück, sondern auf die nächste Zeile bzw. Überschrift.
  await expect(page.locator("main :focus")).toHaveCount(1);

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
  await expect(page.locator("main :focus")).toHaveCount(1);

  // Unverständliches → Meldung, nichts gesetzt.
  await page.goto(`/projekte/${slug}/notizen`);
  await page.getByRole("link", { name: title }).click();
  await setFromMenu(page, "irgendwann");
  await expect(page.getByTestId("resurface-form").getByRole("alert")).toContainText("nicht verstanden");
  await expect(page.getByTestId("resurface-label")).toHaveCount(0);
});

test("Datei: setzen über „Mehr“, Etikett in der Liste, „Wieder da“ und Gesehen", async ({ page }) => {
  const name = `garantie-${uid()}.txt`;
  await loginAsAdmin(page);
  await createProject(page, `E2E Wiedervorlage Datei ${uid()}`);
  const slug = slugOf(page.url());
  await page.goto(`/projekte/${slug}/dateien`);
  await page.locator("#dateien-hochladen").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("Garantie bis 2030") });
  const row = page.getByTestId(`file-row-${name}`);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("resurface-list-badge")).toHaveCount(0);

  await row.getByRole("link", { name }).click();
  await expect(page.getByTestId("file-title")).toContainText(name);
  await setFromMenu(page, "ab Februar");
  await expect(page.getByTestId("content-more")).not.toHaveAttribute("open");
  await expect(page.getByTestId("toast")).toContainText(/Wieder ab 1\.2\.\d{4}/);
  await expect(page.getByTestId("resurface-label")).toContainText(/Wieder ab 1\.2\.\d{4}/);
  await expect(page.getByTestId("file-meta")).toContainText("Version 1");
  await page.goto(`/projekte/${slug}/dateien`);
  await expect(row.getByTestId("resurface-list-badge")).toContainText(/ab 1\.2\./);

  await row.getByRole("link", { name }).click();
  await setFromMenu(page, "heute");
  await expect(page.getByTestId("resurface-label")).toContainText("Wieder da seit");
  await page.goto("/");
  const item = page.getByTestId("resurface-item").filter({ hasText: name });
  await expect(item.getByRole("img", { name: "Datei" })).toBeVisible();
  await item.getByTestId("resurface-title").click();
  await expect(page.getByTestId("file-title")).toContainText(name);
  await page.goto("/");
  await item.getByRole("button", { name: "Gesehen" }).click();
  await expect(item).toHaveCount(0);
  await page.goto(`/projekte/${slug}/dateien`);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("resurface-list-badge")).toHaveCount(0);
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
