/**
 * Benutzerverwaltung (docs/komponenten/benutzerverwaltung.md): Rechte je
 * Nutzer auf der Detailseite, Vererbung der Projekt-Rolle auf neue Topics,
 * Topic-Abweichung und „Topic-Abweichungen entfernen“, kein Zugang für
 * Nicht-Admins, Darstellung am Handy; Rolle ändern mit Rückmeldung,
 * Löschen ohne Spuren, gesperrte Nutzer in eigener Sektion.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { acceptDialogs, ADMIN_EMAIL, createProject, createTopic, devLogin, expand, HOME_URL, inviteUser, loggedInPage, loginAsAdmin, settingsNav, uid, USERS_URL } from "./support/helpers";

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
  // Gesperrte wandern in die eingeklappte Sektion unter der Liste.
  const blockedSection = page.getByTestId("blocked-users");
  await expect(blockedSection).toBeVisible();
  await expect(blockedSection).not.toHaveAttribute("open", "");
  await expect(page.getByTestId("user-list").getByTestId(`user-${blocked}`)).toHaveCount(0);
  await expand(page, "blocked-users");
  await expect(blockedSection.getByTestId(`user-${blocked}`)).toContainText("Gesperrt ·");

  const search = page.getByLabel("Nutzer suchen");
  const status = page.getByLabel("Status", { exact: true });
  const rows = page.getByTestId("user-list").locator("li");
  const blockedRows = page.getByTestId("blocked-user-list").locator("li");

  // Nach Teil der E-Mail: oben der Eingeladene, unten der Gesperrte; nach Name: nur der Gesperrte
  await search.fill(id);
  await expect(rows).toHaveCount(1);
  await expect(blockedRows).toHaveCount(1);
  await search.fill(`gesperrt ${id}`);
  await expect(page.getByTestId("user-filter-empty")).toBeVisible();
  await expect(blockedRows).toHaveCount(1);
  await expect(blockedSection.locator("summary")).toHaveText(/Gesperrte Nutzer \(1( von \d+)?\)/);

  // Status „Eingeladen“ zusammen mit der Suche: nur der Eingeladene
  await search.fill(id);
  await status.selectOption("INVITED");
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId(`user-${invited}`)).toBeVisible();
  await expect(page.getByTestId("user-filter-count")).toContainText("1 von");
  // „Gesperrt“ steht nicht mehr im Statusfilter (eigene Sektion).
  await expect(status.locator("option")).toHaveText(["Alle", "Eingeladen", "Aktiv"]);

  await search.fill(`gibt-es-nicht-${id}`);
  await expect(page.getByTestId("user-filter-empty")).toBeVisible();
  await search.fill("");
  await status.selectOption("");

  // Entsperren aus der Sektion: wieder in der Hauptliste.
  await blockedSection.getByTestId(`user-${blocked}`).getByRole("button", { name: "Entsperren" }).click();
  await expect(page.getByTestId("user-list").getByTestId(`user-${blocked}`)).toBeVisible();
});

test("Rolle ändern: Knopf erst nach Änderung sichtbar, sichtbare Rückmeldung", async ({ page }) => {
  const email = `rolle-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  const row = page.getByTestId(`user-${email}`);
  const button = row.getByRole("button", { name: "Ändern" });
  await expect(button).toBeHidden();
  await row.getByLabel(`Rolle von ${email}`).selectOption("ADMIN");
  await expect(button).toBeVisible();
  await button.click();
  await expect(row.getByRole("status")).toHaveText("Rolle gespeichert.", { timeout: 20_000 });
  await expect(row).toContainText("Admin · Eingeladen", { timeout: 20_000 });
  await expect(button).toBeHidden();
  // Nach einer neuen Auswahl verschwindet die alte Meldung.
  await row.getByLabel(`Rolle von ${email}`).selectOption("USER");
  await expect(row.getByRole("status")).toHaveCount(0);
  await button.click();
  await expect(row.getByRole("status")).toHaveText("Rolle gespeichert.", { timeout: 20_000 });
  await page.reload();
  await expect(page.getByTestId(`user-${email}`)).toContainText("Nutzer · Eingeladen");

  // Auf der Detailseite genauso.
  await page.getByTestId(`user-${email}`).getByTestId("user-detail-link").click();
  await expect(page.getByTestId("user-detail-title")).toHaveText(email);
  const sec = page.getByTestId(`user-${email}`);
  await sec.getByLabel(`Rolle von ${email}`).selectOption("ADMIN");
  await sec.getByRole("button", { name: "Ändern" }).click();
  await expect(sec.getByRole("status")).toHaveText("Rolle gespeichert.", { timeout: 20_000 });
  await expect(sec.getByTestId("user-role")).toHaveText("Admin");
  await sec.getByLabel(`Rolle von ${email}`).selectOption("USER");
  await sec.getByRole("button", { name: "Ändern" }).click();
  await expect(sec.getByTestId("user-role")).toHaveText("Nutzer");
});

test("Löschen: eingeladener Nutzer ja, Nutzer mit Spuren und man selbst nicht", async ({ page, browser }) => {
  const id = uid();
  const fresh = `loeschen-${id}@example.test`;
  const fresh2 = `loeschen-detail-${id}@example.test`;
  const used = `benutzt-${id}@example.test`;
  acceptDialogs(page);
  await loginAsAdmin(page);
  await inviteUser(page, fresh);
  await inviteUser(page, fresh2);
  await inviteUser(page, used);

  // „used“ meldet sich an und legt ein Projekt an — damit hat er Spuren.
  const user = await loggedInPage(browser, used);
  await createProject(user, `Spuren ${id}`);
  await user.context().close();

  // Aus der Liste löschen (nach Rückfrage).
  await page.goto(USERS_URL);
  await page.getByTestId(`user-${fresh}`).getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByTestId(`user-${fresh}`)).toHaveCount(0);

  // Nutzer mit Inhalten: kein Knopf, auf der Detailseite die Begründung.
  await expect(page.getByTestId(`user-${used}`).getByRole("button", { name: "Löschen" })).toHaveCount(0);
  await page.getByTestId(`user-${used}`).getByTestId("user-detail-link").click();
  await expect(page.getByTestId("user-detail-title")).toHaveText(used);
  await expect(page.getByTestId("user-delete-blocked")).toContainText("nur sperren möglich");
  await expect(page.getByTestId("user-delete-blocked")).toContainText("Projekte als Eigentümer: 1");

  // Sich selbst: kein Knopf.
  await page.goto(USERS_URL);
  await expect(page.getByTestId(`user-${ADMIN_EMAIL}`).getByRole("button", { name: "Löschen" })).toHaveCount(0);

  // Von der Detailseite: danach zurück zur Liste mit Hinweis.
  await page.getByTestId(`user-${fresh2}`).getByTestId("user-detail-link").click();
  await expect(page.getByTestId("user-detail-title")).toHaveText(fresh2);
  await page.getByTestId(`user-${fresh2}`).getByRole("button", { name: "Löschen" }).click();
  await expect(page).toHaveURL(/\/verwaltung\/benutzer\?geloescht=1$/);
  await expect(page.getByTestId("user-deleted-note")).toBeVisible();
  await expect(page.getByTestId(`user-${fresh2}`)).toHaveCount(0);

  // Gelöschte Einladung: Anmeldung geht nicht mehr.
  const gone = await browser.newContext();
  const gonePage = await gone.newPage();
  await devLogin(gonePage, fresh);
  await expect(gonePage).toHaveURL(/error=AccessDenied/);
  await gone.close();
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

    // Am Handy: zurück zur gruppierten Liste der Einstellungen, dort „Benutzerverwaltung“.
    await page.getByTestId("settings-back").click();
    await expect(page).toHaveURL(/\/einstellungen$/);
    await settingsNav(page).getByRole("link", { name: "Benutzerverwaltung" }).click();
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
