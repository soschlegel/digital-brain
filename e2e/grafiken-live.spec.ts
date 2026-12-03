/**
 * Grafiken live: Änderungen in Browser A erscheinen in B ohne Neuladen —
 * Grafik-Liste, Übersicht, Nur-Lese-Ansicht; im Editor nur ein Hinweis, der
 * Inhalt bleibt, und Speichern meldet den Konflikt statt zu überschreiben.
 */
import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, inviteUser, loggedInPage, loginAsAdmin, uid, expand } from "./support/helpers";

async function addMember(page: Page, projectUrl: string, email: string, role: "VIEWER" | "EDITOR") {
  await page.goto(`${projectUrl}/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption(role);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
}

/** Wartet, bis die Seite mit dem Echtzeitkanal verbunden ist (sonst gingen Ereignisse verloren). */
async function waitForLive(page: Page) {
  await expect(page.getByTestId("realtime-status").first()).toHaveAttribute("data-status", "open", { timeout: 10_000 });
}

async function markNoReload(page: Page) {
  await page.evaluate(() => ((window as unknown as { __ohneNeuladen: boolean }).__ohneNeuladen = true));
}

async function expectNoReload(page: Page) {
  expect(await page.evaluate(() => (window as unknown as { __ohneNeuladen?: boolean }).__ohneNeuladen)).toBe(true);
}

test("Grafiken live: Liste, Übersicht, Nur-Lese-Ansicht und Hinweis im Editor", async ({ page, browser }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  const editor = `grafik-live-ed-${uid()}@example.test`;
  const viewer = `grafik-live-le-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, editor);
  await inviteUser(page, viewer);
  await createProject(page, `E2E Grafik live ${uid()}`);
  const projectUrl = page.url();
  await addMember(page, projectUrl, editor, "EDITOR");
  await addMember(page, projectUrl, viewer, "VIEWER");

  // B (Bearbeiter) hat die Liste offen, A legt eine Grafik an → erscheint ohne Neuladen.
  const b = await loggedInPage(browser, editor);
  await b.goto(`${projectUrl}/grafiken`);
  await expect(b.getByTestId("diagram-empty")).toBeVisible();
  await waitForLive(b);
  await markNoReload(b);

  const title = `Live-Grafik ${uid()}`;
  await page.goto(`${projectUrl}/grafiken`);
  await expand(page, "new-diagram");
  await page.locator("#new-diagram-title").fill(title);
  await page.locator("#new-diagram-kind").selectOption("MERMAID");
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText(title);
  const diagramUrl = page.url();
  await expect(b.getByTestId("diagram-list").getByTestId("diagram-title")).toHaveText(title, { timeout: 10_000 });
  await expectNoReload(b);

  // Umbenennen in A → Übersicht von B aktualisiert sich.
  await b.goto("/");
  await waitForLive(b);
  const renamed = `${title} neu`;
  await page.goto(`${projectUrl}/grafiken`);
  const card = page.getByTestId("diagram-card").filter({ hasText: title });
  await card.getByText("Bearbeiten", { exact: true }).click();
  await card.getByLabel("Neuer Titel").fill(renamed);
  await card.getByRole("button", { name: "Umbenennen" }).click();
  await expect(b.getByTestId("recent-list")).toContainText(renamed, { timeout: 10_000 });

  // C (nur lesen) hat die Grafik offen; B den Editor.
  const c = await loggedInPage(browser, viewer);
  await c.goto(diagramUrl);
  await expect(c.getByTestId("save-status")).toHaveText("Nur lesen");
  await waitForLive(c);
  await markNoReload(c);
  await b.goto(diagramUrl);
  await expect(b.getByTestId("save-status")).toHaveText("Gespeichert (Version 1)");
  await waitForLive(b);

  // A speichert Version 2.
  await page.goto(diagramUrl);
  await page.getByTestId("mermaid-source").fill("flowchart LR\n  Von_A --> Zwei");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Gespeichert (Version 2)");

  // C sieht den neuen Stand ohne Neuladen.
  await expect(c.getByTestId("mermaid-source")).toHaveValue(/Von_A/, { timeout: 10_000 });
  await expect(c.getByTestId("version-2")).toBeVisible();
  await expectNoReload(c);

  // B bekommt nur einen Hinweis; seine Eingaben bleiben, Speichern meldet den Konflikt.
  const notice = b.getByTestId("diagram-changed-remote");
  await expect(notice).toContainText("inzwischen anderswo geändert (Version 2)", { timeout: 10_000 });
  const mine = "flowchart LR\n  Von_B --> Mein";
  await b.getByTestId("mermaid-source").fill(mine);
  await b.getByRole("button", { name: "Speichern" }).click();
  await expect(b.getByTestId("save-status")).toContainText("inzwischen geändert");
  await expect(b.getByTestId("mermaid-source")).toHaveValue(mine);
  // A's Stand ist unverändert.
  await page.reload();
  await expect(page.getByTestId("mermaid-source")).toHaveValue(/Von_A/);

  // Eigene Speicherungen lösen keinen Hinweis aus.
  await page.getByTestId("mermaid-source").fill("flowchart LR\n  Von_A --> Drei");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Gespeichert (Version 3)");
  await expect(c.getByTestId("mermaid-source")).toHaveValue(/Drei/, { timeout: 10_000 });
  await expect(page.getByTestId("diagram-changed-remote")).toHaveCount(0);

  // Löschen in A → Hinweis bei B, Liste von C leer.
  await c.goto(`${projectUrl}/grafiken`);
  await waitForLive(c);
  await page.goto(`${projectUrl}/grafiken`);
  const card2 = page.getByTestId("diagram-card").filter({ hasText: renamed });
  await card2.getByText("Bearbeiten", { exact: true }).click();
  await card2.getByRole("button", { name: "Löschen" }).click();
  await expect(notice).toContainText("inzwischen gelöscht", { timeout: 10_000 });
  await expect(c.getByTestId("diagram-empty")).toBeVisible({ timeout: 10_000 });

  await b.context().close();
  await c.context().close();
});
