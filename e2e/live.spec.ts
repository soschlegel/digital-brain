/**
 * Live-Aktualisierung (Echtzeitkanal): Änderungen in Browser A erscheinen in
 * Browser B ohne Neuladen — Notizliste, Detailseite, Übersicht; im Editor
 * nur ein Hinweis, der Inhalt bleibt.
 */
import { expect, test, type Page } from "@playwright/test";

import { createProject, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

async function addMember(page: Page, projectUrl: string, email: string, role: "VIEWER" | "EDITOR") {
  await page.goto(`${projectUrl}/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption(role);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
}

async function createNoteIn(page: Page, projectUrl: string, title: string, content: string): Promise<string> {
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await page.getByLabel("Inhalt (Markdown)").fill(content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  return page.url();
}

/** Wartet, bis die Seite mit dem Echtzeitkanal verbunden ist (sonst gingen Ereignisse verloren). */
async function waitForLive(page: Page) {
  await expect(page.getByTestId("realtime-status").first()).toHaveAttribute("data-status", "open", { timeout: 10_000 });
}

test("Notiz in A anlegen → erscheint in der Liste von B ohne Neuladen; Editor zeigt nur Hinweis", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const project = `E2E Live ${uid()}`;
  const editor = `live-${uid()}@example.test`;

  await loginAsAdmin(page);
  await inviteUser(page, editor);
  await createProject(page, project);
  const projectUrl = page.url();
  await addMember(page, projectUrl, editor, "EDITOR");

  const b = await loggedInPage(browser, editor);
  await b.goto(`${projectUrl}/notizen`);
  await expect(b.getByTestId("notes-empty")).toBeVisible();
  await waitForLive(b);
  // Kennzeichen am Fenster: verschwindet bei einem echten Neuladen.
  await b.evaluate(() => ((window as unknown as { __ohneNeuladen: boolean }).__ohneNeuladen = true));

  // A legt an → B sieht es in der Liste
  const title = `Live-Notiz ${uid()}`;
  const noteUrl = await createNoteIn(page, projectUrl, title, "Erste Fassung");
  await expect(b.getByTestId("note-list").getByRole("link", { name: title })).toBeVisible({ timeout: 10_000 });
  expect(await b.evaluate(() => (window as unknown as { __ohneNeuladen?: boolean }).__ohneNeuladen)).toBe(true);

  // Übersicht von B aktualisiert sich ebenfalls
  await b.goto("/");
  await waitForLive(b);
  const title2 = `Live-Zweite ${uid()}`;
  await createNoteIn(page, projectUrl, title2, "x");
  await expect(b.getByTestId("recent-list")).toContainText(title2, { timeout: 10_000 });

  // B bearbeitet, A ändert gleichzeitig → Hinweis, Eingaben von B bleiben
  await b.goto(`${noteUrl}/bearbeiten`);
  await waitForLive(b);
  await b.getByLabel("Inhalt (Markdown)").fill("Meine ungespeicherte Fassung");
  await page.goto(`${noteUrl}/bearbeiten`);
  await page.getByLabel("Inhalt (Markdown)").fill("Fassung von A");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("note-meta")).toContainText("Version 2");
  const notice = b.getByTestId("note-changed-remote");
  await expect(notice).toContainText("inzwischen geändert (Version 2)", { timeout: 10_000 });
  await expect(b.getByLabel("Inhalt (Markdown)")).toHaveValue("Meine ungespeicherte Fassung");
  // Speichern meldet den Konflikt (baseVersion), statt A zu überschreiben
  await b.getByRole("button", { name: "Speichern" }).click();
  await expect(b.locator("[role=alert]:not(#__next-route-announcer__)")).toContainText("inzwischen geändert");
  // Neu laden holt den aktuellen Stand
  await b.getByRole("button", { name: /Neu laden/ }).click();
  await expect(b.getByLabel("Inhalt (Markdown)")).toHaveValue("Fassung von A");

  // Detailseite von B aktualisiert sich bei Änderung durch A
  await b.goto(noteUrl);
  await waitForLive(b);
  await page.goto(`${noteUrl}/bearbeiten`);
  await page.getByLabel("Inhalt (Markdown)").fill("Dritte Fassung");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(b.getByTestId("note-meta")).toContainText("Version 3", { timeout: 10_000 });
  await expect(b.locator(".card").filter({ hasText: "Dritte Fassung" })).toBeVisible();

  await b.context().close();
});
