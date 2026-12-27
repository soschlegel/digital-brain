/**
 * Eingang durchsehen (docs/komponenten/schnelleingang.md, „Eingang
 * durchsehen“): Im Eingang gesicherte Einträge tragen „neu“, „Neu (n) |
 * Alle“ filtert, einzeln unter „Mehr“ und mehrere im Auswahlmodus „Als
 * gesichtet markieren“, Verschieben heraus = einsortiert, Einstellungen
 * „Alles bisherige als gesichtet markieren“. Handy-Profil (390 px,
 * Touch) ohne waagerechten Überlauf; dazu ein kurzer Durchgang am Desktop.
 *
 * Eigene Nutzer — ein Eingang des Admins würde andere Specs verändern.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, devLogin, expectMoreMenuDone, HOME_URL, inviteUser, loginAsAdmin, openMoreMenu, pickPlace, uid } from "./support/helpers";

async function newUser(page: Page, prefix: string): Promise<string> {
  const email = `${prefix}-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await page.context().clearCookies();
  await devLogin(page, email);
  await expect(page).toHaveURL(HOME_URL);
  return email;
}

/** Projekt mit „Braindump“ (Eingang) und „Ablage“; liefert die Adresse des Eingang-Topics. */
async function setupInbox(page: Page, project: string): Promise<string> {
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, "Ablage");
  await createTopic(page, "Braindump");
  await page.goto("/einstellungen/eingang");
  await pickPlace(page, "Ort", project, "Braindump");
  await page.getByRole("button", { name: "Als Eingang speichern" }).click();
  await expect(page.getByTestId("capture-current")).toContainText(`${project} › Braindump`);
  return `${projectUrl}/topics/braindump`;
}

async function capture(page: Page, text: string) {
  await page.goto("/?schnellnotiz=1");
  const form = page.getByTestId("quick-note");
  await form.locator("#quick-note-content").fill(text);
  await form.getByRole("button", { name: "Sichern" }).click();
  await expect(page.getByTestId("toast")).toContainText("Gesichert in");
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("neu, Neu | Alle, einzeln und per Auswahl gesichtet, verschoben = einsortiert, alles bisherige", async ({ page }) => {
    acceptDialogs(page);
    await newUser(page, "durchsehen");
    const project = `Durchsehen ${uid()}`;
    const topicUrl = await setupInbox(page, project);
    // Ein sehr langer Titel darf am Handy nichts sprengen.
    await capture(page, "Einkaufsliste für das Wochenende mit sehr langem Titel, der umbrechen muss, ohne die Zeile zu sprengen");
    await capture(page, "Idee Gartenhaus");
    await capture(page, "Geschenk für Oma");

    await page.goto(`${topicUrl}/notizen`);
    await expect(page.getByTestId("inbox-filter-new")).toHaveText("Neu (3)");
    await expect(page.getByTestId("note-row").getByTestId("inbox-new-badge")).toHaveCount(3);
    await noHorizontalOverflow(page);
    const box = await page.getByTestId("inbox-filter-new").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Einzeln unter „Mehr“
    await page.getByRole("link", { name: "Idee Gartenhaus" }).tap();
    await page.getByTestId("content-more").locator("summary").tap();
    await expect(page.getByTestId("inbox-state")).toContainText("neu im Eingang");
    await page.getByRole("button", { name: "Als gesichtet markieren" }).tap();
    await expectMoreMenuDone(page, "Als gesichtet markiert.");
    await expect(page.getByTestId("inbox-state")).toContainText("schon gesichtet");

    // Filter „Neu“ zeigt nur Ungesichtetes
    await page.goto(`${topicUrl}/notizen?eingang=neu`);
    await expect(page.getByTestId("inbox-filter-new")).toHaveText("Neu (2)");
    await expect(page.getByTestId("inbox-filter-new")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("note-row")).toHaveCount(2);
    await expect(page.getByTestId("note-row").filter({ hasText: "Idee Gartenhaus" })).toHaveCount(0);

    // Per Auswahl: Leiste mit zwei Aktionen, ohne Überlauf
    await page.getByTestId("select-mode").tap();
    await page.getByTestId("note-row").filter({ hasText: "Geschenk für Oma" }).tap();
    const bar = page.getByTestId("bulk-bar");
    // Beide Beschriftungen stehen im DOM, je Breite ist eine sichtbar.
    await expect(bar.getByTestId("bulk-reviewed").getByText("Gesichtet", { exact: true })).toBeVisible();
    await expect(bar.getByTestId("bulk-reviewed").getByText("Als gesichtet markieren")).toBeHidden();
    await noHorizontalOverflow(page);
    await bar.getByTestId("bulk-reviewed").tap();
    await expect(page.getByTestId("toast")).toContainText("1 Eintrag als gesichtet markiert");
    await expect(page.getByTestId("note-row")).toHaveCount(1);

    // Verschieben heraus = einsortiert; „Alle“ zeigt den Rest ohne „neu“
    await page.getByTestId("select-mode").tap();
    await page.getByTestId("note-row").first().tap();
    await page.getByTestId("bulk-move").tap();
    const panel = page.getByTestId("move-many-target-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("combobox").fill("Ablage");
    await page.locator(`[data-testid="picker-place"][data-label=${JSON.stringify(`${project} › Ablage`)}]`).first().click();
    await page.getByTestId("move-many-run").tap();
    await expect(page.getByTestId("toast")).toContainText("verschoben nach");
    await expect(page.getByTestId("notes-empty")).toContainText("Nichts Neues im Eingang");
    await page.getByTestId("inbox-filter-all").tap();
    await expect(page.getByTestId("note-row")).toHaveCount(2);
    await expect(page.getByTestId("inbox-new-badge")).toHaveCount(0);

    // Einstellungen: Zahl und „Alles bisherige“
    await capture(page, "Noch ein Gedanke");
    await page.goto("/einstellungen/eingang");
    await expect(page.getByTestId("inbox-review-count")).toContainText("1 neuer Eintrag");
    await page.getByRole("button", { name: "Alles bisherige als gesichtet markieren" }).tap();
    await expect(page.getByTestId("inbox-review-count")).toContainText("Nichts Neues");
    await noHorizontalOverflow(page);

    // Andere Orte bleiben unverändert: kein Umschalter
    await page.goto(topicUrl.replace(/braindump$/, "ablage") + "/notizen");
    await expect(page.getByTestId("inbox-filter")).toHaveCount(0);
  });
});

test("Desktop: Umschalter und Sammelaktion mit voller Beschriftung", async ({ page }) => {
  acceptDialogs(page);
  await newUser(page, "durchsehen-d");
  const project = `Durchsehen D ${uid()}`;
  const topicUrl = await setupInbox(page, project);
  await capture(page, "Desktop-Gedanke");
  await page.goto(`${topicUrl}/notizen`);
  await expect(page.getByTestId("inbox-filter-new")).toHaveText("Neu (1)");
  await page.getByTestId("select-mode").click();
  await page.getByTestId("note-row").first().click();
  await expect(page.getByTestId("bulk-reviewed").getByText("Als gesichtet markieren")).toBeVisible();
  await expect(page.getByTestId("bulk-reviewed").getByText("Gesichtet", { exact: true })).toBeHidden();
  await page.getByTestId("bulk-reviewed").click();
  await expect(page.getByTestId("inbox-filter-new")).toHaveText("Neu (0)");
});

test("Notizen-Ansicht (drei Spalten): „neu“, Neu | Alle; an anderen Orten kein Umschalter", async ({ page }) => {
  acceptDialogs(page);
  await newUser(page, "durchsehen-s");
  const project = `Durchsehen S ${uid()}`;
  const topicUrl = await setupInbox(page, project);
  const ort = topicUrl.split("/projekte/")[1].replace("/topics/", "/");
  await capture(page, "Spalten eins");
  await capture(page, "Spalten zwei");

  await page.goto(`/notizen?ort=${ort}`);
  const items = page.getByTestId("note-browser-item");
  await expect(page.getByTestId("inbox-filter-new")).toHaveText("Neu (2)");
  await expect(items.getByTestId("inbox-new-badge")).toHaveCount(2);

  // Öffnen und unter „Mehr“ gesichtet: Etikett weg, „Neu“ zeigt nur noch die andere. Die Notiz bleibt offen.
  await items.filter({ hasText: "Spalten eins" }).click();
  await page.getByTestId("content-more").locator("summary").click();
  await page.getByRole("button", { name: "Als gesichtet markieren" }).click();
  await expect(items.getByTestId("inbox-new-badge")).toHaveCount(1);
  await page.getByTestId("inbox-filter-new").click();
  await expect(page).toHaveURL(/eingang=neu/);
  await expect(items).toHaveCount(1);
  await expect(items).toContainText("Spalten zwei");
  await expect(page.getByTestId("note-title")).toHaveText("Spalten eins");

  // Alle Orte: Etikett ja, Umschalter nein.
  await page.goto("/notizen");
  await expect(items.filter({ hasText: "Spalten zwei" }).getByTestId("inbox-new-badge")).toBeVisible();
  await expect(page.getByTestId("inbox-filter")).toHaveCount(0);
});

test("Notizen-Ansicht: Auswahlmodus — gesichtet, verschieben mit Vorschau, archivieren; alle Orte ohne Auswahl", async ({ page }) => {
  acceptDialogs(page);
  await newUser(page, "durchsehen-a");
  const project = `Durchsehen A ${uid()}`;
  const topicUrl = await setupInbox(page, project);
  const ort = topicUrl.split("/projekte/")[1].replace("/topics/", "/");
  for (const t of ["Wahl eins", "Wahl zwei", "Wahl drei"]) await capture(page, t);

  await page.goto(`/notizen?ort=${ort}`);
  const items = page.getByTestId("note-browser-item");
  await items.filter({ hasText: "Wahl eins" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Wahl eins");

  // Ein Klick wählt aus, statt zu öffnen; die Leiste steht ganz im Fenster.
  await page.getByTestId("select-mode").click();
  await expect(page.getByRole("navigation", { name: "Sortierung" })).toBeHidden();
  await items.filter({ hasText: "Wahl zwei" }).click();
  await expect(page.getByTestId("bulk-count")).toHaveText("1 ausgewählt");
  await expect(page.getByTestId("note-title")).toHaveText("Wahl eins");
  await expect(page.getByTestId("bulk-move")).toBeInViewport({ ratio: 1 });
  await page.getByTestId("bulk-reviewed").click();
  await expect(page.getByTestId("inbox-filter-new")).toHaveText("Neu (2)");

  await page.getByTestId("select-mode").click();
  await items.filter({ hasText: "Wahl zwei" }).click();
  await page.getByTestId("bulk-move").click();
  await page.getByTestId("move-many-target-panel").getByRole("combobox").fill("Ablage");
  await page.locator(`[data-testid="picker-place"][data-label=${JSON.stringify(`${project} › Ablage`)}]`).first().click();
  await expect(page.getByTestId("move-many-summary")).toContainText("1 lässt sich verschieben");
  await page.getByTestId("move-many-run").click();
  await expect(items).toHaveCount(2);

  await page.getByTestId("select-mode").click();
  await items.filter({ hasText: "Wahl drei" }).click();
  await page.getByTestId("bulk-archive").click();
  await expect(items).toHaveCount(1);
  await expect(page.getByTestId("notes-list-archive")).toHaveText("Archiv (1)");

  await page.goto("/notizen");
  await expect(items.first()).toBeVisible();
  await expect(page.getByTestId("select-mode")).toHaveCount(0);
});

test("Grafik im Eingang: neu, unter „Mehr“ gesichtet, wieder neu, per Auswahl gesichtet, verschoben", async ({ page }) => {
  acceptDialogs(page);
  await newUser(page, "durchsehen-g");
  const project = `Durchsehen G ${uid()}`;
  const topicUrl = await setupInbox(page, project);
  await page.goto(`${topicUrl}/grafiken`);
  // Noch keine Grafik: Das Formular ist schon offen.
  await page.getByLabel("Titel").fill("Skizze");
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText("Skizze");

  await page.getByTestId("content-more").locator("summary").click();
  await page.getByRole("button", { name: "Als gesichtet markieren" }).click();
  await expectMoreMenuDone(page, "Als gesichtet markiert.");
  await expect(page.getByTestId("inbox-state")).toContainText("schon gesichtet");
  await openMoreMenu(page);
  await page.getByRole("button", { name: "Wieder als neu" }).click();
  await expectMoreMenuDone(page, "Wieder als neu markiert.");
  await expect(page.getByTestId("inbox-state")).toContainText("neu im Eingang");

  await page.goto("/einstellungen/eingang");
  await page.getByTestId("inbox-review-count").getByRole("link", { name: "1 Grafik" }).click();
  await expect(page).toHaveURL(/grafiken\?eingang=neu/);
  const cards = page.getByTestId("diagram-card");
  await expect(cards.getByTestId("inbox-new-badge")).toHaveCount(1);
  await page.getByTestId("select-mode").click();
  await cards.first().getByTestId("select-box").check();
  await page.getByTestId("bulk-reviewed").click();
  await expect(page.getByTestId("diagram-empty")).toContainText("Nichts Neues im Eingang");

  await page.getByTestId("inbox-filter-all").click();
  await page.getByTestId("select-mode").click();
  await cards.first().getByTestId("select-box").check();
  await page.getByTestId("bulk-move").click();
  await page.getByTestId("move-many-target-panel").getByRole("combobox").fill("Ablage");
  await page.locator(`[data-testid="picker-place"][data-label=${JSON.stringify(`${project} › Ablage`)}]`).first().click();
  await page.getByTestId("move-many-run").click();
  await expect(cards).toHaveCount(0);
  await page.goto(topicUrl.replace(/braindump$/, "ablage") + "/grafiken");
  await expect(cards).toHaveCount(1);
  await expect(page.getByTestId("inbox-new-badge")).toHaveCount(0);
});
