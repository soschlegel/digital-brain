/**
 * Neue Oberfläche (docs/komponenten/oberflaeche.md): Seitenleiste nur mit
 * Erlaubtem, Einklappen bleibt nach dem Neuladen, Projektfarbe, Anheften,
 * Punkt „Neues seit deinem letzten Besuch“, Schublade am Handy, Sprungmarke.
 * CSP-Verstöße meldet der Server; scripts/e2e.mjs lässt den Lauf dann scheitern.
 */
import { expect, test, type Page } from "@playwright/test";

import { createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, openSettings, pickPlace, uid, untilLive } from "./support/helpers";

/** Mitglied per E-Mail an Projekt (Pfad ohne Topic) oder Topic eintragen. */
async function addMember(page: Page, url: string, email: string, role: string) {
  await page.goto(`${url}/mitglieder`);
  // Admins bekommen eine Auswahlliste, Manager ein E-Mail-Feld.
  const select = page.getByLabel("Nutzer");
  if ((await select.count()) > 0) await select.selectOption({ label: email });
  else await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByLabel("Rolle", { exact: true }).selectOption(role);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
}

/** Eintrag eines Projekts im Baum der Seitenleiste (Desktop). */
function sidebarProject(page: Page, slug: string) {
  return page.getByTestId("sidebar").getByTestId("sidebar-project").and(page.locator(`[data-slug="${slug}"]`));
}

test("Seitenleiste zeigt nur erlaubte Projekte und Topics", async ({ page, browser }) => {
  const email = `leiste-${uid()}@example.test`;
  const shared = `Leiste Geteilt ${uid()}`;
  const secret = `Leiste Fremd ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);

  await createProject(page, shared);
  const sharedUrl = page.url();
  await createTopic(page, "Offen");
  await createTopic(page, "Gesperrt");
  await addMember(page, sharedUrl, email, "VIEWER");
  await addMember(page, `${sharedUrl}/topics/gesperrt`, email, "NONE");

  // Projekt ohne Mitgliedschaft der Person: erscheint nicht.
  await createProject(page, secret);

  const o = await loggedInPage(browser, email);
  const sidebar = o.getByTestId("sidebar");
  await expect(sidebar.getByRole("link", { name: shared })).toBeVisible();
  await expect(sidebar.getByText(secret)).toHaveCount(0);
  // Topics: aufklappen per Knopf (aria-expanded), gesperrtes Topic fehlt.
  const entry = sidebar.getByTestId("sidebar-project").filter({ hasText: shared });
  const toggle = entry.getByTestId("sidebar-expand");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(entry.getByRole("link", { name: "Offen" })).toBeVisible();
  await expect(entry.getByText("Gesperrt")).toHaveCount(0);
  // Aktueller Ort hervorgehoben
  await entry.getByRole("link", { name: "Offen" }).click();
  await expect(o.getByTestId("topic-title")).toHaveText("Offen");
  await expect(entry.getByRole("link", { name: "Offen" })).toHaveAttribute("aria-current", "page");
  await o.context().close();
});

test("Einklappen bleibt nach dem Neuladen; Sprungmarke „Zum Inhalt“", async ({ page }) => {
  await loginAsAdmin(page);
  const sidebar = page.getByTestId("sidebar");
  const toggle = page.getByTestId("sidebar-toggle");
  await expect(sidebar).toHaveAttribute("data-collapsed", "0");
  await toggle.click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "1");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const narrow = (await sidebar.boundingBox())!;
  expect(narrow.width).toBeLessThan(90);
  await untilLive(page, () => page.reload());
  // Schon im HTML des Servers eingeklappt (kein Springen nach dem Laden).
  const html = await (await page.request.get("/")).text();
  expect(html).toContain('data-collapsed="1"');
  await expect(sidebar).toHaveAttribute("data-collapsed", "1");
  // Hauptpunkte bleiben als Symbole erreichbar
  await sidebar.getByRole("link", { name: "Transfer" }).click();
  await expect(page).toHaveURL(/\/transfer$/);
  await toggle.click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "0");
  await page.reload();
  await expect(sidebar).toHaveAttribute("data-collapsed", "0");

  // Erste Tabulator-Station: „Zum Inhalt“ springt in den Hauptbereich.
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Zum Inhalt" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#inhalt")).toBeFocused();
});

test("Projektfarbe wählen erscheint in Leiste und Kopf; Anheften", async ({ page }) => {
  const name = `Farbe ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, name);
  const slug = new URL(page.url()).pathname.split("/")[2];

  // Radio-Gruppe mit Namen (Einstellungen → Profil)
  await openSettings(page, "Profil");
  const field = page.getByTestId("project-color-field");
  await expect(field.getByRole("radio")).toHaveCount(10);
  await field.getByRole("radio", { name: "Türkis" }).check({ force: true });
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("project-title")).toHaveText(name);
  await expect(page.getByTestId("project-color-field").getByRole("radio", { name: "Türkis" })).toBeChecked();
  await expect(page.locator("h1").locator("..").getByTestId("project-color")).toHaveAttribute("data-color", "tuerkis");
  await expect(sidebarProject(page, slug).getByTestId("project-color")).toHaveAttribute("data-color", "tuerkis");

  // Anheften im Kopf → Gruppe „Angeheftet“; dort wieder lösen
  await page.getByTestId("project-pin").click();
  await expect(page.getByTestId("project-pin")).toHaveAttribute("aria-pressed", "true");
  const pinned = page.getByTestId("sidebar").getByTestId("sidebar-pinned");
  await expect(pinned.getByRole("link", { name })).toBeVisible();
  const pinBtn = pinned.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: "Lösen" });
  await expect(pinBtn).toHaveAccessibleDescription(name);
  // Erst beim Überfahren sichtbar (ohne Breite, damit Namen nicht gekürzt werden).
  await pinned.getByRole("listitem").filter({ hasText: name }).hover();
  await pinBtn.click();
  await expect(page.getByTestId("sidebar").getByTestId("sidebar-pinned").getByRole("link", { name })).toHaveCount(0);
  await expect(page.getByTestId("project-pin")).toHaveAttribute("aria-pressed", "false");
});

test("Punkt „Neues“ nach Änderung durch andere Person, weg nach dem Besuch", async ({ page, browser }) => {
  const email = `neues-${uid()}@example.test`;
  const name = `Neues ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, name);
  const url = page.url();
  const slug = new URL(url).pathname.split("/")[2];
  await addMember(page, url, email, "EDITOR");
  // Eigener Besuch liegt vor der Änderung.
  await page.goto(url);
  await expect(sidebarProject(page, slug).getByTestId("new-dot")).toHaveCount(0);

  const o = await loggedInPage(browser, email);
  await o.locator("#quick-note-content").fill("Von der anderen Person");
  await pickPlace(o, "Ablegen in", name);
  await o.getByRole("button", { name: "Notiz anlegen" }).click();
  await expect(o.getByTestId("quick-note-done")).toBeVisible();
  // Eigene Änderung: kein Punkt bei der anderen Person
  await o.reload();
  await expect(sidebarProject(o, slug).getByTestId("new-dot")).toHaveCount(0);
  await o.context().close();

  await page.goto("/");
  const dot = sidebarProject(page, slug).getByTestId("new-dot");
  await expect(dot).toBeVisible();
  await expect(dot).toContainText("Neues seit deinem letzten Besuch");
  // Der Besuch wird über /api/besuch gespeichert — auf die Antwort warten, bevor neu geladen wird.
  const visit = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/besuch"));
  await sidebarProject(page, slug).getByRole("link", { name: new RegExp(name) }).click();
  await expect(page.getByTestId("project-title")).toHaveText(name);
  expect((await (await visit).response())?.status()).toBe(204);
  // Beim Öffnen sofort weg, nach dem Neuladen (Besuch gespeichert) ebenso.
  await expect(dot).toHaveCount(0);
  await page.goto("/");
  await expect(sidebarProject(page, slug).getByTestId("new-dot")).toHaveCount(0);
});

test.describe("Handy", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("Schublade: öffnen, Escape, Tippen daneben, Navigation", async ({ page }) => {
    const name = `Schublade ${uid()}`;
    await loginAsAdmin(page);
    await createProject(page, name);
    await createTopic(page, "Unterwegs");
    await untilLive(page, () => page.goto("/"));
    await expect(page.getByTestId("sidebar")).toBeHidden();

    const open = page.getByTestId("drawer-open");
    const drawer = page.getByTestId("drawer");
    await open.tap();
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute("aria-modal", "true");
    // Oben dieselben Bereiche wie in der Seitenleiste am Desktop, darunter die Projekte.
    await expect(drawer.getByTestId("drawer-nav").getByRole("link", { name: /Heute/ })).toBeVisible();
    await expect(drawer.getByTestId("drawer-nav").getByRole("link", { name: /Übersicht/ })).toBeVisible();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    // Fokus liegt in der Schublade (modal); Escape schließt und gibt ihn zurück.
    expect(await page.evaluate(() => document.querySelector("[data-testid=drawer]")?.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(open).toBeFocused();

    // Tippen auf den abgedunkelten Rand schließt
    await open.tap();
    await expect(drawer).toBeVisible();
    await page.mouse.click(380, 400);
    await expect(drawer).toBeHidden();

    // Navigation: Projekt aufklappen, Topic antippen
    await open.tap();
    const entry = drawer.getByTestId("sidebar-project").filter({ hasText: name });
    // Kein Auge und keine Nadel am Eintrag (ein Fehltipp blendete aus); beides steht im Projektkopf.
    await expect(entry.getByTestId("hide-toggle")).toHaveCount(0);
    await expect(entry.getByTestId("pin-toggle")).toHaveCount(0);
    await entry.getByTestId("sidebar-expand").tap();
    await entry.getByRole("link", { name: "Unterwegs" }).tap();
    await expect(page.getByTestId("topic-title")).toHaveText("Unterwegs");
    await expect(drawer).toBeHidden();

    // Untere Leiste: „Neu“ führt zur Schnellnotiz mit Fokus
    await page.getByTestId("bottom-nav-new").tap();
    await expect(page).toHaveURL(/\/\?schnellnotiz=1$/);
    await expect(page.locator("#quick-note-content")).toBeFocused();
  });

  test("Ausblenden im Projektkopf: Meldung mit „Rückgängig“", async ({ page }) => {
    const name = `Ausblenden ${uid()}`;
    await loginAsAdmin(page);
    await createProject(page, name);
    // Am Handy stehen „Anheften“ und „Ausblenden“ hinter „…“.
    await expect(page.getByTestId("project-hide")).toBeHidden();
    await expect(page.getByTestId("project-pin")).toBeHidden();
    await page.getByTestId("project-head-more").tap();
    await page.getByTestId("project-hide").tap();
    const toast = page.getByTestId("toast");
    await expect(toast).toContainText(`„${name}“ ausgeblendet`);
    await expect(page.getByTestId("toast-region")).toHaveAttribute("aria-live", "polite");
    await expect(page.getByTestId("project-hide")).toHaveAttribute("aria-pressed", "true");
    await toast.getByTestId("toast-action").tap();
    await expect(toast).toContainText("wieder eingeblendet");
    await expect(page.getByTestId("project-hide")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("drawer-open").tap();
    await expect(page.getByTestId("drawer").getByTestId("sidebar-project").filter({ hasText: name })).toBeVisible();
  });
});
