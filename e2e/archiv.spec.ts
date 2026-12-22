/**
 * Projekte ausblenden (nur für mich) und archivieren (für alle
 * schreibgeschützt, lib/access Regel 7): Seitenleiste, Projektliste,
 * Einstellungen → Navigation, Knöpfe weg und Hinweis, direkter
 * Schreibversuch scheitert, zweite Person sieht „Archiviert“, Wiederherstellen.
 */
import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, openSettings, sections, uid } from "./support/helpers";

function sidebarProject(page: Page, name: string) {
  return page.getByTestId("sidebar").getByTestId("sidebar-projects").getByRole("link", { name, exact: false });
}

async function addMember(page: Page, url: string, email: string, role: string) {
  await page.goto(`${url}/mitglieder`);
  const select = page.getByLabel("Nutzer");
  if ((await select.count()) > 0) await select.selectOption({ label: email });
  else await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByLabel("Rolle", { exact: true }).selectOption(role);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
}

test("Ausblenden: nur für mich, Projektliste „Ausgeblendet“, Einblenden in Einstellungen → Navigation", async ({ page, browser }) => {
  const email = `ausblenden-${uid()}@example.test`;
  const name = `E2E Ausblenden ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, name);
  const url = page.url();
  await addMember(page, url, email, "EDITOR");
  await page.goto(url);
  await expect(sidebarProject(page, name)).toBeVisible();

  await page.getByTestId("project-hide").click();
  await expect(page.getByTestId("project-hide")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("toast")).toContainText(`„${name}“ ausgeblendet`);
  // Solange man darin steht: dezent mit Etikett.
  await expect(page.getByTestId("sidebar").getByTestId("hidden-badge")).toBeVisible();

  await page.goto("/projekte");
  await expect(sidebarProject(page, name)).toHaveCount(0);
  await expect(page.getByTestId("project-list").getByRole("link", { name, exact: true })).toHaveCount(0);
  const hidden = page.getByTestId("project-hidden-section");
  await expect(hidden.locator("summary")).toContainText(/Ausgeblendet \(\d+\)/);
  await hidden.locator("summary").click();
  await expect(hidden.getByRole("link", { name, exact: true })).toBeVisible();

  // Die andere Person sieht es unverändert.
  const other = await loggedInPage(browser, email);
  await other.goto("/projekte");
  await expect(other.getByTestId("project-list").getByRole("link", { name, exact: true })).toBeVisible();
  await expect(other.getByTestId("sidebar").getByRole("link", { name, exact: false })).toBeVisible();
  await other.context().close();

  // Schnellwechsler: erreichbar, gekennzeichnet.
  await page.keyboard.press("Control+k");
  await page.getByTestId("quick-switcher-input").fill(name);
  await expect(page.getByTestId("quick-switcher-option").filter({ hasText: name }).first()).toContainText("ausgeblendet");
  await page.keyboard.press("Escape");

  // Einstellungen → Navigation: einblenden.
  await page.goto("/einstellungen/navigation");
  const list = page.getByTestId("nav-hidden");
  await expect(list).toContainText(name);
  await list.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: "Einblenden" }).click();
  await expect(page.getByTestId("nav-hidden").filter({ hasText: name })).toHaveCount(0);
  await expect(sidebarProject(page, name)).toBeVisible();
});

test("Archivieren: Knöpfe weg mit Hinweis, Schreibversuch scheitert, zweite Person sieht „Archiviert“, Wiederherstellen", async ({ page, browser }) => {
  test.setTimeout(150_000);
  acceptDialogs(page);
  const email = `archiv-${uid()}@example.test`;
  const name = `E2E Archiv ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, name);
  const url = page.url();
  const projectId = (await page.getByTestId("project-title").getAttribute("data-project-id"))!;
  await createTopic(page, "Ablage");
  await addMember(page, url, email, "EDITOR");

  await page.goto(url);
  await openSettings(page, "Profil");
  const row = page.getByTestId("project-archive");
  await row.getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByTestId("archived-badge").first()).toBeVisible();
  await expect(page.getByTestId("archived-notice")).toContainText("archiviert und für alle schreibgeschützt");
  // Profil: Bearbeiten ersetzt durch Hinweis.
  await expect(page.getByTestId("archived-form-notice")).toBeVisible();
  await expect(page.locator("#edit-project-name")).toHaveCount(0);

  // Inhalte: keine Anlege-Knöpfe, „+ Topic“ fehlt.
  await page.goto(url);
  await expect(page.getByTestId("new-topic")).toHaveCount(0);
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await expect(page.getByRole("link", { name: "Neue Notiz" })).toHaveCount(0);
  await expect(page.getByTestId("archived-notice")).toBeVisible();

  // Direkter Schreibversuch über die Schnittstelle scheitert mit klarer Meldung.
  const origin = new URL(page.url()).origin;
  const res = await page.request.put(`/api/files?projectId=${projectId}&name=versuch.txt`, { data: "x", headers: { Origin: origin, "Content-Type": "text/plain" } });
  expect(res.status()).toBe(403);
  expect((await res.json()).error).toBe("Dieses Projekt ist archiviert und schreibgeschützt.");

  // Projektliste: eigener, eingeklappter Bereich „Archiv“; Seitenleiste ohne das Projekt.
  await page.goto("/projekte");
  await expect(page.getByTestId("project-list").getByRole("link", { name, exact: true })).toHaveCount(0);
  const archive = page.getByTestId("project-archive-section");
  await expect(archive).not.toHaveAttribute("open", "");
  await archive.locator("summary").click();
  await expect(archive.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(sidebarProject(page, name)).toHaveCount(0);

  // Zweite Person (Bearbeiten): sieht „Archiviert“, kann nichts anlegen.
  const other = await loggedInPage(browser, email);
  await other.goto(url);
  await expect(other.getByTestId("archived-badge").first()).toBeVisible();
  await expect(other.getByTestId("project-role")).toBeVisible();
  await sections(other).getByRole("link", { name: "Notizen", exact: true }).click();
  await expect(other.getByRole("link", { name: "Neue Notiz" })).toHaveCount(0);
  // Archiviertes Ziel ist in der Ortswahl nicht wählbar.
  // (Die zweite Person hat sonst keinen Ort mit Schreibrecht: dann gibt es gar keine Schnellnotiz.)
  await other.goto("/");
  await expect(other.locator("#inhalt")).toBeVisible();
  if ((await other.getByTestId("quick-note-target-button").count()) > 0) {
    await other.getByTestId("quick-note-target-button").click();
    await other.getByTestId("quick-note-target-search").fill(name);
    await expect(other.getByTestId("quick-note-target-tree").getByTestId("picker-place")).toHaveCount(0);
    await other.keyboard.press("Escape");
  }

  // Wiederherstellen: alles wieder da.
  await page.goto(`${url}/profil`);
  await page.getByTestId("project-archive").getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(page.getByTestId("archived-notice")).toHaveCount(0);
  await page.goto(`${url}/notizen`);
  await expect(page.getByRole("link", { name: "Neue Notiz" })).toBeVisible();
  await other.goto(url);
  await expect(other.getByTestId("archived-badge")).toHaveCount(0);
  await other.context().close();
});
