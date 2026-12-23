/**
 * Mehrere Einträge auf einmal verschieben (docs/komponenten/projekte-
 * topics.md, „Mehrere auf einmal“; Oberfläche: oberflaeche.md,
 * „Auswahlmodus“): Am Handy im Topic „Braindump“ zwei Notizen auswählen
 * (Zeile antippen), „Verschieben …“ → Ortswahl ohne Tastatur → Vorschau mit
 * Projektwechsel und mitgenommenem Anhang → verschieben → Rückmeldung mit
 * „Öffnen“; das eingebettete Bild lädt am Ziel. Am Desktop Links mit
 * „Alle“; ohne Auswahlmodus öffnet ein Tipp wie gewohnt.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, createTopic, expand, loginAsAdmin, uid } from "./support/helpers";

const pixel = devices["Pixel 7"];
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function newNote(page: Page, base: string, title: string, content: string) {
  await page.goto(`${base}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
}

/** Ort in der schon offenen Ortswahl des Dialogs wählen (Suche, dann Treffer). */
async function pickInDialog(page: Page, project: string, topic: string) {
  const panel = page.getByTestId("move-many-target-panel");
  await expect(panel).toBeVisible();
  await panel.getByRole("combobox").fill(topic);
  await page.locator(`[data-testid="picker-place"][data-label=${JSON.stringify(`${project} › ${topic}`)}]`).first().click();
}

test.describe("Mehrere verschieben am Handy", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("zwei Notizen samt eingebettetem Bild in ein anderes Projekt", async ({ page }) => {
    test.setTimeout(180_000);
    await loginAsAdmin(page);
    const id = uid();
    const nameA = `E2E Sammel A ${id}`;
    const nameB = `E2E Sammel B ${id}`;
    await createProject(page, nameB);
    await createTopic(page, "Ziel");
    const urlB = page.url();
    await createProject(page, nameA);
    await createTopic(page, "Braindump");
    const dump = `${page.url()}/topics/braindump`;

    // Bild im Anhang-Ordner, eingebettet in eine Notiz (wie aus dem Editor).
    await page.goto(`${dump}/dateien?ordner=${encodeURIComponent("Notizen-Anhänge")}`);
    await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "bild.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId("file-row-bild.png")).toBeVisible();
    const imgId = (await page.getByTestId("file-row-bild.png").getByRole("link").first().getAttribute("href"))!.split("/").pop()!;
    await newNote(page, dump, `Whiteboard ${id}`, `Foto:\n\n![Whiteboard](/api/files/${imgId}/content)`);
    await newNote(page, dump, `Einkauf ${id}`, "Milch, Brot");
    await newNote(page, dump, `Bleibt ${id}`, "hier");

    await page.goto(`${dump}/notizen`);
    await page.getByTestId("select-mode").tap();
    await expect(page.getByTestId("bulk-bar")).toBeVisible();
    // Zeile antippen wählt aus (öffnet nicht).
    await page.getByTestId("note-row").filter({ hasText: `Whiteboard ${id}` }).getByRole("link").tap();
    await page.getByTestId("note-row").filter({ hasText: `Einkauf ${id}` }).tap();
    await expect(page).toHaveURL(/\/notizen$/);
    await expect(page.getByTestId("bulk-count")).toHaveText("2 ausgewählt");
    // Leiste über der unteren Navigation, kein waagerechter Überlauf.
    const bar = await page.getByTestId("bulk-bar").boundingBox();
    const nav = await page.getByTestId("bottom-nav").boundingBox();
    expect(bar!.y + bar!.height).toBeLessThanOrEqual(nav!.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    await page.getByTestId("bulk-move").tap();
    // Ortswahl öffnet sich, ohne dass die Tastatur aufspringt (Fokus nicht im Suchfeld).
    await expect(page.getByTestId("move-many-target-panel")).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("tree");
    await pickInDialog(page, nameB, "Ziel");
    await expect(page.getByTestId("move-many-summary")).toHaveText("2 lassen sich verschieben");
    await expect(page.getByTestId("move-many-common")).toContainText(`nicht mehr die von „${nameA}“`);
    await expect(page.getByTestId("move-many-preview")).toContainText("Nimmt den eingebetteten Anhang „bild.png“ mit");
    await expect(page.getByTestId("move-many-attachments")).toBeChecked();
    await page.getByTestId("move-many-run").tap();

    await expect(page.getByTestId("toast")).toContainText(`2 verschoben nach „${nameB} › Ziel“`);
    await expect(page.getByTestId("note-row")).toHaveCount(1);
    await page.getByTestId("toast-link").tap();
    await expect(page).toHaveURL(new RegExp(`${urlB.replace(/^https?:\/\/[^/]+/, "")}/topics/ziel/notizen$`));
    await page.getByTestId("note-list").getByRole("link", { name: `Whiteboard ${id}` }).tap();
    const img = page.getByTestId("markdown").locator("img").first();
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    // Der Anhang liegt jetzt am Ziel.
    await page.goto(`${urlB}/topics/ziel/dateien?ordner=${encodeURIComponent("Notizen-Anhänge")}`);
    await expect(page.getByTestId("file-row-bild.png")).toBeVisible();
  });
});

test("Desktop: Links mit „Alle“ verschieben; ohne Auswahlmodus öffnet die Zeile", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  const id = uid();
  const nameA = `E2E Sammel Links ${id}`;
  await createProject(page, nameA);
  await createTopic(page, "Braindump");
  await createTopic(page, "Lesen");
  const base = page.url();
  for (const n of [1, 2]) {
    await page.goto(`${base}/topics/braindump/links`);
    await expand(page, "new-bookmark");
    await page.locator("#bookmark-url").fill(`https://example.org/${id}/${n}`);
    await page.getByRole("button", { name: "Link speichern" }).click();
    await expect(page.getByTestId("bookmark-item")).toHaveCount(n);
  }
  await page.goto(`${base}/topics/braindump/links`);
  await page.getByTestId("select-mode").click();
  await page.getByTestId("select-all").click();
  await expect(page.getByTestId("bulk-count")).toHaveText("2 ausgewählt");
  await page.getByTestId("bulk-move").click();
  await pickInDialog(page, nameA, "Lesen");
  await expect(page.getByTestId("move-many-run")).toHaveText("2 Einträge verschieben");
  await page.getByTestId("move-many-run").click();
  await expect(page.getByTestId("toast")).toContainText("2 verschoben");
  await expect(page.getByTestId("bookmarks-empty")).toBeVisible();
  await page.goto(`${base}/topics/lesen/links`);
  await expect(page.getByTestId("bookmark-item")).toHaveCount(2);
  // Ohne Auswahlmodus führt „Details“ wie gewohnt zur Detailseite.
  await page.getByTestId("bookmark-item").first().getByRole("link", { name: /Details/ }).click();
  await expect(page).toHaveURL(/\/links\/[a-z0-9]+$/);
});
