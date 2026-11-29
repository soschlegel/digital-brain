/**
 * Benutzerverwaltung (docs/komponenten/benutzerverwaltung.md): Rechte je
 * Nutzer auf der Detailseite, Vererbung der Projekt-Rolle auf neue Topics,
 * Topic-Abweichung und „Topic-Abweichungen entfernen“, kein Zugang für
 * Nicht-Admins, Darstellung am Handy.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, HOME_URL, inviteUser, loggedInPage, loginAsAdmin, uid, USERS_URL } from "./support/helpers";

/** Seite für diese Person unsichtbar (Next zeigt „Nicht gefunden“). */
async function expectHidden(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
}

/** Topic-Seite sichtbar. */
async function expectTopic(page: Page, url: string, name: string) {
  await page.goto(url);
  await expect(page.getByTestId("topic-title")).toHaveText(name);
}

/** Öffnet die Detailseite eines Nutzers über die Liste. */
async function openUser(page: Page, email: string) {
  await page.goto(USERS_URL);
  await page.getByTestId(`user-${email}`).getByTestId("user-detail-link").click();
  await expect(page).toHaveURL(/\/verwaltung\/benutzer\/[^/]+$/);
  await expect(page.getByTestId("user-detail-title")).toHaveText(email);
}

/** Klappt ein Projekt in den Zuordnungen auf (Suche nach dem Namen). */
async function openProject(page: Page, name: string, slug: string) {
  await page.getByLabel("Projekt oder Topic suchen").fill(name);
  const item = page.getByTestId(`assignment-project-${slug}`);
  await item.locator("summary").click();
  await expect(item.getByTestId("assignment-project-role")).toBeVisible();
  return item;
}

test("Admin vergibt die Projekt-Rolle auf der Detailseite; gilt für neue Topics; Abweichung und Entfernen", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `zuordnung-${uid()}@example.test`;
  const name = `E2E Zuordnung ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, name);
  const projectUrl = page.url();
  const slug = new URL(projectUrl).pathname.split("/").pop()!;

  // Ohne Rolle sieht die Person das Projekt nicht.
  const user = await loggedInPage(browser, email);
  await expectHidden(user, projectUrl);

  // Detailseite: Projekt-Rolle „Bearbeiten“ vergeben.
  await openUser(page, email);
  let item = await openProject(page, name, slug);
  await expect(item.getByTestId("assignment-summary")).toHaveText("Kein Zugriff");
  const projectForm = item.getByTestId("assignment-project-role");
  await expect(projectForm.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await projectForm.getByLabel(`Rolle im Projekt ${name}`).selectOption("EDITOR");
  await projectForm.getByRole("button", { name: "Speichern" }).click();
  await expect(projectForm.getByRole("status")).toHaveText("Gespeichert.");
  await expect(projectForm.getByLabel(`Rolle im Projekt ${name}`)).toHaveValue("EDITOR");
  await expect(item.getByTestId("assignment-summary")).toHaveText("Bearbeiten");

  // Erst danach ein Topic anlegen: Es übernimmt die Projekt-Rolle von selbst.
  await page.goto(projectUrl);
  await createTopic(page, "Später");
  await user.goto(projectUrl);
  await expect(user.getByTestId("project-title")).toHaveText(name);
  await expect(user.getByTestId("topic-list").getByRole("link", { name: "Später", exact: true })).toBeVisible();
  await expectTopic(user, `${projectUrl}/topics/spaeter`, "Später");

  // Die Detailseite zeigt das als geerbt.
  await openUser(page, email);
  item = await openProject(page, name, slug);
  const topicRow = item.getByTestId("assignment-topic-spaeter");
  await expect(topicRow.getByTestId("topic-effective")).toHaveText("Wirksam: Bearbeiten – vom Projekt geerbt");
  await expect(topicRow.getByLabel("Rolle im Topic Später")).toHaveValue("INHERIT");

  // Topic auf „Kein Zugriff“: für die Person unsichtbar.
  await topicRow.getByLabel("Rolle im Topic Später").selectOption("NONE");
  await topicRow.getByRole("button", { name: "Speichern" }).click();
  await expect(topicRow.getByTestId("topic-effective")).toHaveText("Wirksam: Kein Zugriff – eigene Topic-Rolle");
  // Die Auswahl zeigt den gespeicherten Wert (kein Zurückspringen nach dem Speichern).
  await expect(topicRow.getByLabel("Rolle im Topic Später")).toHaveValue("NONE");
  await expect(projectForm.getByLabel(`Rolle im Projekt ${name}`)).toHaveValue("EDITOR");
  await expect(item.getByTestId("assignment-summary")).toHaveText("Bearbeiten · 1 Topic weicht ab");
  await expectHidden(user, `${projectUrl}/topics/spaeter`);
  await user.goto(projectUrl);
  await expect(user.getByTestId("project-title")).toHaveText(name);
  await expect(user.getByRole("link", { name: "Später", exact: true })).toHaveCount(0);

  // Abweichungen entfernen: Vererbung wieder hergestellt.
  await item.getByRole("button", { name: "Topic-Abweichungen entfernen" }).click();
  await expect(item.getByRole("status").filter({ hasText: "Abweichung" })).toHaveText("1 Abweichung entfernt.");
  await expect(topicRow.getByTestId("topic-effective")).toHaveText("Wirksam: Bearbeiten – vom Projekt geerbt");
  await expect(topicRow.getByLabel("Rolle im Topic Später")).toHaveValue("INHERIT");
  await expect(item.getByRole("button", { name: "Topic-Abweichungen entfernen" })).toBeDisabled();
  await expectTopic(user, `${projectUrl}/topics/spaeter`, "Später");

  // Von der Mitglieder-Seite des Projekts führt ein Link (nur für Admins) zurück zur Detailseite.
  await page.goto(`${projectUrl}/mitglieder`);
  await page.getByTestId(`member-${email}`).getByRole("link", { name: email }).click();
  await expect(page).toHaveURL(/\/verwaltung\/benutzer\/[^/]+$/);
  await expect(page.getByTestId("user-detail-title")).toHaveText(email);
  await user.context().close();
});

test("Nicht-Admins erreichen weder Administration noch Benutzerverwaltung", async ({ page, browser }) => {
  const email = `kein-admin-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  // Irgendeine echte Detailseite aus der Liste.
  const href = await page.getByTestId("user-list").getByTestId("user-detail-link").first().getAttribute("href");
  expect(href).toMatch(/^\/verwaltung\/benutzer\/.+/);

  const user = await loggedInPage(browser, email);
  await expect(user.getByRole("link", { name: "Verwaltung", exact: true })).toHaveCount(0);
  // Auch im Menü „Mehr“ der Handy-Leiste nicht (dort sonst direkt verlinkt)
  await expect(user.getByTestId("bottom-nav-more").locator('a[href^="/verwaltung"]')).toHaveCount(0);
  for (const path of ["/verwaltung", USERS_URL, href!]) {
    await user.goto(path);
    await expect(user).toHaveURL(HOME_URL);
  }
  await user.context().close();
});

test("Nutzerliste: Suche nach Name/E-Mail und Filter nach Status", async ({ page }) => {
  const id = uid();
  const invited = `filter-eingeladen-${id}@example.test`;
  const blocked = `filter-gesperrt-${id}@example.test`;
  acceptDialogs(page);
  await loginAsAdmin(page);
  await inviteUser(page, invited);
  await page.getByLabel("E-Mail").fill(blocked);
  await page.getByLabel("Name (optional)").fill(`Gesperrt ${id}`);
  await page.getByRole("button", { name: "Einladen" }).click();
  await expect(page.getByText(`${blocked} eingeladen.`)).toBeVisible();
  await page.getByTestId(`user-${blocked}`).getByRole("button", { name: "Sperren" }).click();
  await expect(page.getByTestId(`user-${blocked}`)).toContainText("Gesperrt ·");

  const search = page.getByLabel("Nutzer suchen");
  const status = page.getByLabel("Status", { exact: true });
  const rows = page.getByTestId("user-list").locator("li");

  // Nach Teil der E-Mail: beide; nach Name: nur der Gesperrte
  await search.fill(id);
  await expect(rows).toHaveCount(2);
  await search.fill(`gesperrt ${id}`);
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId(`user-${blocked}`)).toBeVisible();

  // Status „Eingeladen“ zusammen mit der Suche: nur der Eingeladene
  await search.fill(id);
  await status.selectOption("INVITED");
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId(`user-${invited}`)).toBeVisible();
  await expect(page.getByTestId("user-filter-count")).toContainText("1 von");

  await search.fill(`gibt-es-nicht-${id}`);
  await expect(page.getByTestId("user-filter-empty")).toBeVisible();
  await search.fill("");
  await status.selectOption("");
  await expect(page.getByTestId(`user-${blocked}`)).toBeVisible();
});

test.describe("am Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  async function noHorizontalOverflow(page: Page, label: string) {
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw, `${label}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
  }

  test("über „Mehr“ erreichbar, Reiter, Detailseite ohne waagerechtes Scrollen", async ({ page }) => {
    const email = `mobil-zuordnung-${uid()}@example.test`;
    const name = `E2E Handy Zuordnung mit langer Bezeichnung ${uid()}`;
    await loginAsAdmin(page);
    await inviteUser(page, email);
    await createProject(page, name);
    const slug = new URL(page.url()).pathname.split("/").pop()!;
    await createTopic(page, "Ein Topic mit einer ziemlich langen Bezeichnung");

    await page.goto("/");
    await page.getByTestId("bottom-nav").getByText("Mehr").click();
    await page.getByTestId("bottom-nav-more").getByRole("link", { name: "Verwaltung", exact: true }).click();
    await expect(page).toHaveURL(/\/verwaltung$/);
    await expect(page.getByRole("heading", { name: "Administration", level: 1 })).toBeVisible();
    await noHorizontalOverflow(page, "Administration");

    await page.getByRole("navigation", { name: "Bereiche" }).getByRole("link", { name: "Benutzerverwaltung" }).click();
    await expect(page).toHaveURL(/\/verwaltung\/benutzer$/);
    await expect(page.getByRole("heading", { name: "Benutzerverwaltung", level: 1 })).toBeVisible();
    await noHorizontalOverflow(page, "Benutzerverwaltung");

    // Direkt über „Mehr“, ohne Umweg über die Administration
    await page.goto("/");
    await page.getByTestId("bottom-nav").getByText("Mehr").click();
    await page.getByTestId("bottom-nav-more").getByRole("link", { name: "Benutzerverwaltung" }).click();
    await expect(page).toHaveURL(/\/verwaltung\/benutzer$/);
    await page.getByTestId("bottom-nav").getByText("Mehr").click();
    await expect(page.getByTestId("bottom-nav-more").getByRole("link", { name: "Benutzerverwaltung" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("bottom-nav-more").getByRole("link", { name: "Verwaltung", exact: true })).not.toHaveAttribute("aria-current", "page");
    await page.getByTestId("bottom-nav").getByText("Mehr").click();
    await page.getByLabel("Nutzer suchen").fill(email);
    await noHorizontalOverflow(page, "Benutzerverwaltung mit Filter");

    await page.getByTestId(`user-${email}`).getByTestId("user-detail-link").click();
    await expect(page.getByTestId("user-detail-title")).toHaveText(email);
    const item = await openProject(page, name, slug);
    await expect(item.getByTestId("assignment-topic-role")).toBeVisible();
    await noHorizontalOverflow(page, "Detailseite");
  });
});
