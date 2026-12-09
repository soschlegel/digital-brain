/**
 * Kleine Korrekturen:
 *  - Hinweis „Öffentlich teilen ist ausgeschaltet“ im Menü „Mehr“, nur für
 *    Admins, solange der Instanz-Schalter aus ist (lib/shares/settings.ts).
 *  - Etikett „Verwalten (archiviert)“ für Verwalter archivierter Projekte
 *    (Rolle ist dort auf Lesen gedeckelt, nur Anzeige).
 */
import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, inviteUser, loggedInPage, loginAsAdmin, openMoreMenu, uid } from "./support/helpers";

// Instanzweiter Schalter → läuft allein am Ende (@pflicht), wie die Teilen-Spec.
test("Teilen-Links aus: Hinweis im Menü „Mehr“ nur für Admins @pflicht", async ({ page, browser }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  const email = `kein-hinweis-${uid()}@example.test`;
  await loginAsAdmin(page);

  // Ausgangslage: Funktion aus (Standard).
  await page.goto("/verwaltung");
  const box = page.getByTestId("public-share-settings");
  const status = box.getByTestId("public-share-settings-status");
  if ((await status.textContent())?.includes("Eingeschaltet")) await box.getByRole("button", { name: "Ausschalten" }).click();
  await expect(status).toContainText("Ausgeschaltet");

  await inviteUser(page, email);
  await createProject(page, `E2E Hinweis ${uid()}`);
  const url = page.url();
  const projectId = (await page.getByTestId("project-title").getAttribute("data-project-id"))!;
  const origin = new URL(url).origin;
  const created = await page.request.post("/api/notizen", { data: { projectId, title: "Hinweis-Notiz", content: "Text" }, headers: { Origin: origin } });
  const noteUrl = `${url}/notizen/${(await created.json()).id as string}`;

  // Admin: dezenter Hinweis mit Link zur Einstellung; kein Teilen-Knopf.
  await page.goto(noteUrl);
  await openMoreMenu(page);
  const hint = page.getByTestId("public-share-off-hint");
  await expect(hint).toContainText("Öffentlich teilen ist ausgeschaltet");
  await expect(page.getByTestId("public-share-open")).toHaveCount(0);
  await hint.getByRole("link", { name: "Einstellung in der Administration" }).click();
  await expect(page).toHaveURL(/\/verwaltung#oeffentliche-links$/);
  await expect(page.getByTestId("public-share-settings")).toBeVisible();

  // Nicht-Admin (Bearbeiten): sieht weiterhin nichts davon.
  await page.goto(`${url}/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
  const other = await loggedInPage(browser, email);
  await other.goto(noteUrl);
  await openMoreMenu(other);
  await expect(other.getByTestId("content-more")).toContainText("Suchindex");
  await expect(other.getByTestId("public-share-off-hint")).toHaveCount(0);
  await expect(other.getByTestId("content-more")).not.toContainText("Öffentlich teilen");
  await other.context().close();
});

test("Archiviertes Projekt: Verwalter sieht „Verwalten (archiviert)“, Bearbeiter „Lesen“", async ({ page, browser }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  const email = `archiv-etikett-${uid()}@example.test`;
  const name = `E2E Etikett ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, name);
  const url = page.url();
  await page.goto(`${url}/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();

  // Aktiv: normales Etikett.
  await page.goto(url);
  await expect(page.getByTestId("project-role")).toContainText("Verwalten");
  await expect(page.getByTestId("project-role")).not.toContainText("archiviert");

  await page.goto(`${url}/profil`);
  await page.getByTestId("project-archive").getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByTestId("archived-badge").first()).toBeVisible();

  // Verwalter: Projektkopf und Projektliste.
  await page.goto(url);
  await expect(page.getByTestId("project-role")).toContainText("Verwalten (archiviert)");
  await page.goto("/projekte");
  const archive = page.getByTestId("project-archive-section");
  await archive.locator("summary").click();
  const card = archive.getByRole("link", { name, exact: true }).locator("xpath=ancestor::*[.//*[@data-testid='project-card-role']][1]");
  await expect(card.getByTestId("project-card-role")).toContainText("Verwalten (archiviert)");

  // Bearbeiter: wirksame Rolle Lesen, kein Zusatz.
  const other = await loggedInPage(browser, email);
  await other.goto(url);
  await expect(other.getByTestId("project-role")).toContainText("Lesen");
  await expect(other.getByTestId("project-role")).not.toContainText("archiviert");
  await other.context().close();

  // Aufräumen: wiederherstellen, Etikett wieder normal.
  await page.goto(`${url}/profil`);
  await page.getByTestId("project-archive").getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(page.getByTestId("archived-notice")).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByTestId("project-role")).not.toContainText("archiviert");
});
