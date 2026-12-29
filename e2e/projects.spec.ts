import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, expand, formAlert, loginAsAdmin, openAccountMenu, openSettings, sections, uid } from "./support/helpers";

test("Projekt und Topic anlegen, bearbeiten, löschen", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  const name = `E2E Projekt ${uid()}`;
  await createProject(page, name);

  // Projekt bearbeiten (Einstellungen → Profil, inkl. Kurzname → neue Adresse)
  const slug = `e2e-${uid()}`;
  await openSettings(page, "Profil");
  await page.locator("#edit-project-name").fill(`${name} neu`);
  await page.locator("#edit-project-slug").fill(slug);
  await page.locator("#edit-project-description").fill("Beschreibung aus dem Test");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page).toHaveURL(new RegExp(`/projekte/${slug}/profil$`));
  await expect(page.getByTestId("project-title")).toHaveText(`${name} neu`);
  await sections(page).getByRole("link", { name: "Übersicht" }).click();
  await expect(page.locator("p", { hasText: "Beschreibung aus dem Test" })).toBeVisible();

  // Topic anlegen und bearbeiten
  await createTopic(page, "Erstes Topic");
  await page.getByTestId("topic-list").getByRole("link", { name: "Erstes Topic" }).click();
  await expect(page.getByTestId("topic-title")).toHaveText("Erstes Topic");
  await openSettings(page, "Profil");
  await page.locator("#edit-topic-name").fill("Umbenanntes Topic");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("topic-title")).toHaveText("Umbenanntes Topic");

  // Inhaltsreiter laufen nicht in Fehler
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await expect(page.getByTestId("notes-empty")).toBeVisible();
  await page.getByRole("link", { name: "Dateien", exact: true }).click();
  await expect(page.getByTestId("files-empty")).toBeVisible();
  await page.getByRole("link", { name: "Repos", exact: true }).click();
  await expect(page.getByText("Noch keine Repos in diesem Topic.")).toBeVisible();
  await page.getByRole("link", { name: "Grafiken", exact: true }).click();
  await expect(page.getByTestId("diagram-empty")).toHaveText("Noch keine Grafiken in diesem Topic.");

  // Topic löschen (Profil des Topics, Gefahrenbereich)
  await openSettings(page, "Profil");
  await page.getByRole("button", { name: "Topic löschen" }).click();
  await expect(page).toHaveURL(new RegExp(`/projekte/${slug}$`));
  await expect(page.getByText("Keine Topics.")).toBeVisible();

  // Projekt löschen
  await openSettings(page, "Profil");
  await page.getByRole("button", { name: "Projekt löschen" }).click();
  await expect(page).toHaveURL(/\/projekte$/);
  await expect(page.getByRole("link", { name: `${name} neu` })).toHaveCount(0);
});

test("doppelter Kurzname wird gemeldet", async ({ page }) => {
  await loginAsAdmin(page);
  const slug = `dup-${uid()}`;
  for (let i = 0; i < 2; i++) {
    await page.goto("/projekte");
    await expand(page, "new-project");
    await page.locator("#new-project-name").fill(`Dup ${i}`);
    await expand(page, "new-project-advanced");
    await page.locator("#new-project-slug").fill(slug);
    await page.getByRole("button", { name: "Projekt anlegen" }).click();
    // Erst wenn das erste Projekt da ist: Das Laden der Seite in der zweiten Runde bräche das Anlegen sonst ab.
    if (i === 0) await expect(page.getByTestId("project-title")).toHaveText("Dup 0");
  }
  await expect(formAlert(page)).toContainText("schon vergeben");
});

test("Suche, Transfer und Einstellungen sind erreichbar", async ({ page }) => {
  await loginAsAdmin(page);
  // Nur die Hauptnavigation — die Übersicht zeigt auch Projektnamen anderer Specs.
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await nav.getByRole("link", { name: "Suche" }).click();
  await expect(page.getByRole("searchbox", { name: "Suchanfrage" })).toBeVisible();
  await nav.getByRole("link", { name: "Transfer" }).click();
  await expect(page.getByTestId("transfer-dropzone")).toBeVisible();
  // Einstellungen stehen im Konto-Menü.
  await openAccountMenu(page);
  await page.getByTestId("account-menu").getByRole("link", { name: "Einstellungen" }).click();
  await expect(page).toHaveURL(/\/einstellungen$/);
  await expect(page.getByRole("heading", { name: "Profil", level: 1 })).toBeVisible();
  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: "ok", db: "ok" });
});

test("Kurzname ändern: Hinweis mit Zahl der Repos und Rückfrage", async ({ page }) => {
  await loginAsAdmin(page);
  const name = `Kurzname ${uid()}`;
  await createProject(page, name);
  const projectUrl = new URL(page.url()).pathname;
  const oldSlug = projectUrl.split("/").pop()!;
  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Werkbank");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Werkbank");
  await page.goto(`${projectUrl}/profil`);

  // Nur der Name ändert sich: kein Hinweis, keine Rückfrage
  const notice = page.getByTestId("slug-change-notice");
  await page.locator("#edit-project-name").fill(`${name} neu`);
  await expect(notice).toHaveCount(0);

  const slug = `neu-${uid()}`;
  await page.locator("#edit-project-slug").fill(slug);
  await expect(notice).toContainText("Clone-Adressen von 1 Repo");
  // Zurück auf den alten Kurznamen: Hinweis verschwindet
  await page.locator("#edit-project-slug").fill(oldSlug);
  await expect(notice).toHaveCount(0);
  await page.locator("#edit-project-slug").fill(slug);

  // Rückfrage ablehnen: nichts gespeichert
  const questions: string[] = [];
  page.once("dialog", (d) => {
    questions.push(d.message());
    void d.dismiss();
  });
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect.poll(() => questions.length).toBe(1);
  expect(questions[0]).toContain(`„${oldSlug}“ auf „${slug}“`);
  await expect(page).toHaveURL(new RegExp(`${projectUrl}/profil$`));
  await expect(page.locator("#edit-project-slug")).toHaveValue(slug);

  // Rückfrage annehmen: neue Adresse
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page).toHaveURL(new RegExp(`/projekte/${slug}/profil$`));
  await expect(page.getByTestId("project-title")).toHaveText(`${name} neu`);
});
