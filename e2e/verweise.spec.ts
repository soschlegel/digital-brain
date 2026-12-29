/**
 * Verweise aus Notizen (docs/komponenten/verweise.md): Datei, Link und
 * Grafik über den Dialog „Verweis einfügen“ in eine Notiz einfügen, Verweis
 * in der gelesenen Notiz führt zum Ziel, „Verwendet in“ am Ziel, verschwindet
 * nach dem Entfernen; zweiter Nutzer ohne Leserecht an der Notiz sieht den
 * Rückverweis nicht; „Verweis kopieren“ kopiert den Verweis; mobil bedienbar.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { makePdf } from "../tests/support/fixtures";

import { fillNote, noteSource, noteText } from "./support/editor";
import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, uid, expand, openMoreMenu, pickPlace } from "./support/helpers";

async function insertReference(page: Page, query: string, type: "NOTE" | "FILE" | "BOOKMARK" | "DIAGRAM") {
  await page.getByRole("button", { name: "Verweis einfügen" }).click();
  const picker = page.getByTestId("reference-picker");
  await picker.getByLabel("Notiz, Datei, Link oder Grafik suchen").fill(query);
  const hit = picker.locator(`[data-testid=reference-hit][data-type=${type}]`).filter({ hasText: query }).first();
  await hit.click();
  await expect(picker).toHaveCount(0);
  // Cursor ans Ende, Leerzeile für den nächsten Verweis.
  await (await noteSource(page)).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\n\n");
}

test("Datei, Link und Grafik verlinken; „Verwendet in“ am Ziel; Rechte des zweiten Nutzers", async ({ page, browser }) => {
  test.setTimeout(180_000);
  acceptDialogs(page);
  const tag = uid();
  const email = `verweis-${tag}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, `E2E Verweise ${tag}`);
  const projectUrl = page.url();
  await createTopic(page, "Offen");
  await createTopic(page, "Geheim");
  const offen = `${projectUrl}/topics/offen`;
  const geheim = `${projectUrl}/topics/geheim`;

  // Zweiter Nutzer: nur Leserecht am Topic „Offen“.
  await page.goto(`${offen}/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();

  // Ziele im Topic „Offen“: Datei, Link, Grafik.
  await page.goto(`${offen}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: `plan-${tag}.pdf`, mimeType: "application/pdf", buffer: makePdf([["Plan"]]) });
  await page.getByTestId(`file-row-plan-${tag}.pdf`).getByRole("link").click();
  await expect(page).toHaveURL(/\/dateien\/[^/?]+$/);
  const fileUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("used-in-empty")).toBeVisible();

  await page.goto(`${offen}/links`);
  await expand(page, "new-bookmark");
  await page.locator("#bookmark-url").fill(`https://example.org/${tag}`);
  await page.getByText("Titel und Beschreibung").click();
  await page.locator("#bookmark-title").fill(`Quelle ${tag}`);
  await page.getByRole("button", { name: "Link speichern" }).click();
  await page.getByTestId("bookmark-item").filter({ hasText: `Quelle ${tag}` }).getByRole("link", { name: "Details" }).click();
  await expect(page.getByTestId("bookmark-title")).toHaveText(`Quelle ${tag}`);
  const linkUrl = new URL(page.url()).pathname;

  await page.goto(`${offen}/grafiken`);
  await expand(page, "new-diagram");
  await page.locator("#new-diagram-title").fill(`Ablauf ${tag}`);
  await page.locator("#new-diagram-kind").selectOption("MERMAID");
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText(`Ablauf ${tag}`);
  const diagramUrl = new URL(page.url()).pathname.replace(/\?.*$/, "");

  // Notiz im Topic „Geheim“ (für den zweiten Nutzer unsichtbar) mit drei Verweisen.
  await page.goto(`${geheim}/notizen/neu`);
  await page.getByLabel("Titel").fill(`Geheime Notiz ${tag}`);
  await fillNote(page, "Bezüge:\n\n");
  await insertReference(page, `plan-${tag}`, "FILE");
  await insertReference(page, `Quelle ${tag}`, "BOOKMARK");
  await insertReference(page, `Ablauf ${tag}`, "DIAGRAM");
  const text = await noteText(page);
  expect(text).toMatch(new RegExp(`\\[plan-${tag}\\.pdf\\]\\(/verweis/datei/[^)]+\\)`));
  expect(text).toMatch(new RegExp(`\\[Quelle ${tag}\\]\\(/verweis/link/[^)]+\\)`));
  expect(text).toMatch(new RegExp(`\\[Ablauf ${tag}\\]\\(/verweis/grafik/[^)]+\\)`));
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(`Geheime Notiz ${tag}`);
  const noteUrl = new URL(page.url()).pathname;

  // Gelesene Notiz: Verweise erkennbar (Art), führen zum Ziel.
  const md = page.getByTestId("markdown");
  await expect(md.locator("a[data-ref-type=FILE]")).toHaveCount(1);
  await expect(md.locator("a[data-ref-type=BOOKMARK]")).toHaveCount(1);
  await expect(md.locator("a[data-ref-type=DIAGRAM]")).toHaveCount(1);
  await md.getByRole("link", { name: `plan-${tag}.pdf` }).click();
  await expect(page).toHaveURL(new RegExp(`${fileUrl}$`));
  // „Verwendet in“ an der Datei, am Link, an der Grafik.
  await expect(page.getByTestId("used-in-note")).toHaveText(`Geheime Notiz ${tag}`);
  await page.goto(linkUrl);
  await expect(page.getByTestId("used-in-note")).toHaveText(`Geheime Notiz ${tag}`);
  await page.goto(diagramUrl);
  await expect(page.getByTestId("used-in-note")).toHaveText(`Geheime Notiz ${tag}`);
  await page.getByTestId("used-in-note").click();
  await expect(page).toHaveURL(new RegExp(`${noteUrl}$`));

  // Zweiter Nutzer: sieht Datei, Link und Grafik, aber keinen Rückverweis; der Verweis auf die Notiz ist 404.
  const user = await loggedInPage(browser, email);
  for (const url of [fileUrl, linkUrl, diagramUrl]) {
    await user.goto(url);
    await expect(user.getByTestId("used-in")).toBeVisible();
    await expect(user.getByTestId("used-in-empty")).toBeVisible();
    await expect(user.getByText(`Geheime Notiz ${tag}`)).toHaveCount(0);
  }
  const noteId = noteUrl.split("/").pop()!;
  const res = await user.goto(`/verweis/notiz/${noteId}`);
  expect(res?.status()).toBe(404);
  await expect(user.getByText(`Geheime Notiz ${tag}`)).toHaveCount(0);
  await user.context().close();

  // Verweis auf die Datei entfernen → „Verwendet in“ verschwindet dort.
  await page.goto(`${noteUrl}/bearbeiten`);
  const withoutFile = (await noteText(page)).replace(/\[plan-[^\]]+\]\(\/verweis\/datei\/[^)]+\)/, "");
  await fillNote(page, withoutFile);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("note-save-status")).toHaveText(/Version [2-9]/);
  await page.goto(fileUrl);
  await expect(page.getByTestId("used-in-empty")).toBeVisible();
  await page.goto(linkUrl);
  await expect(page.getByTestId("used-in-note")).toHaveText(`Geheime Notiz ${tag}`);
});

test("„Verweis kopieren“ kopiert den Verweis; der stabile Verweis überlebt das Verschieben", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const tag = uid();
  await loginAsAdmin(page);
  const copyProject = `E2E Verweis kopieren ${tag}`;
  await createProject(page, copyProject);
  const projectUrl = page.url();
  await createTopic(page, "Ziel");
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill(`Quelle ${tag}`);
  await fillNote(page, "Inhalt");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(`Quelle ${tag}`);
  const noteId = page.url().split("/").pop()!;

  await page.getByTestId("copy-reference").click();
  await expect(page.getByText("Kopiert. Füg den Verweis")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`[Quelle ${tag}](/verweis/notiz/${noteId})`);

  // Verschieben ins Topic: /verweis/notiz/<id> führt an den neuen Ort.
  await openMoreMenu(page);
  await pickPlace(page, "Ziel", copyProject, "Ziel");
  await page.getByRole("button", { name: "Verschieben" }).click();
  // Erst die Weiterleitung des Servers, dann der Verweis: Ein sofortiges goto bräche das Verschieben ab.
  const moved = new RegExp(`/topics/ziel/notizen/${noteId}$`);
  await expect(page).toHaveURL(moved);
  await page.goto(`/verweis/notiz/${noteId}`);
  await expect(page).toHaveURL(moved);
  await expect(page.getByTestId("note-title")).toHaveText(`Quelle ${tag}`);
});

test.describe("im Mobilprofil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Dialog „Verweis einfügen“ am Handy, ohne Überlauf", async ({ page }) => {
    const tag = uid();
    await loginAsAdmin(page);
    await createProject(page, `E2E Verweis mobil ${tag}`);
    const projectUrl = page.url();
    await page.goto(`${projectUrl}/dateien`);
    await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: `bild-${tag}.png`, mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
    await expect(page.getByTestId(`file-row-bild-${tag}.png`)).toBeVisible();
    await page.goto(`${projectUrl}/notizen/neu`);
    await page.getByLabel("Titel").fill(`Mobil ${tag}`);
    await fillNote(page, "");
    await page.getByRole("button", { name: "Verweis einfügen" }).click();
    const picker = page.getByTestId("reference-picker");
    await picker.getByRole("button", { name: "Dateien", exact: true }).click();
    await picker.getByLabel("Notiz, Datei, Link oder Grafik suchen").fill(`bild-${tag}`);
    await expect(picker.getByTestId("reference-hit")).toHaveCount(1);
    const box = (await picker.getByTestId("reference-hit").boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "test-results/verweis-mobil.png" });
    await picker.getByTestId("reference-hit").click();
    // Bilder werden eingebettet (Inhaltsroute), nicht verlinkt.
    await expect.poll(() => noteText(page)).toMatch(new RegExp(`^!\\[bild-${tag}\\.png\\]\\(/api/files/[^)]+/content\\)$`));
  });
});
