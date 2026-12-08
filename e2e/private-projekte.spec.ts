import { expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, inviteUser, loggedInPage, loginAsAdmin, uid, expand } from "./support/helpers";

test("Privates Projekt: Admin sieht nur Name und Eigentümer und löscht nach Namensbestätigung", async ({ page, browser }) => {
  test.setTimeout(180_000);
  acceptDialogs(page);
  const email = `privat-${uid()}@example.test`;
  const project = `E2E Privat ${uid()}`;
  const word = `zitronenfalter${uid().replace(/[^a-z0-9]/gi, "")}`;
  const noteTitle = `Tagebuch ${uid()}`;

  await loginAsAdmin(page);
  await inviteUser(page, email);

  // Nutzer legt ein privates Projekt mit einer Notiz an.
  const user = await loggedInPage(browser, email);
  acceptDialogs(user);
  await user.goto("/projekte");
  await expand(user, "new-project");
  await user.locator("#new-project-name").fill(project);
  await user.getByTestId("new-project-private").check();
  await user.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(user.getByTestId("project-title")).toHaveText(project);
  await expect(user.getByTestId("private-badge")).toBeVisible();
  const projectUrl = new URL(user.url()).pathname;
  await user.goto(`${projectUrl}/profil`);
  await expect(user.getByTestId("project-privacy")).toContainText("Dieses Projekt ist privat");

  await user.goto(`${projectUrl}/notizen/neu`);
  await user.getByLabel("Titel").fill(noteTitle);
  await fillNote(user, `Heute habe ich einen ${word} im Garten gesehen.`);
  await user.getByRole("button", { name: "Anlegen" }).click();
  await expect(user.getByTestId("note-title")).toHaveText(noteTitle);
  const noteUrl = new URL(user.url()).pathname;
  await user.goto(`${projectUrl}/notizen`);
  await expect(user.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
  // Gegenprobe: Der Eigentümer findet die Notiz.
  const ownerHits = (await (await user.request.get(`/api/search?q=${encodeURIComponent(word)}`)).json()) as { hits: Array<{ title: string }> };
  expect(ownerHits.hits.some((h) => h.title === noteTitle)).toBe(true);

  // Admin: weder Projektliste noch Übersicht noch Suche, direkte Adressen → 404.
  await page.goto("/projekte");
  await expect(page.getByRole("link", { name: project })).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByText(noteTitle)).toHaveCount(0);
  const adminHits = (await (await page.request.get(`/api/search?q=${encodeURIComponent(word)}`)).json()) as { hits: Array<{ title: string }> };
  expect(adminHits.hits.some((h) => h.title === noteTitle)).toBe(false);
  for (const url of [projectUrl, `${projectUrl}/notizen`, noteUrl, `${projectUrl}/mitglieder`]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  }

  // Verwaltung: nur Name, Eigentümer, Anlagedatum — kein Link, kein Inhalt.
  await page.goto("/verwaltung/private-projekte");
  const item = page.locator(`[data-testid="private-project"][data-name="${project}"]`);
  await expect(item).toBeVisible();
  await expect(item).toContainText(email);
  await expect(item.getByRole("link")).toHaveCount(0);
  await expect(page.getByText(noteTitle)).toHaveCount(0);

  // Falscher Name scheitert, richtiger löscht.
  await item.getByText("Löschen …").click();
  await item.getByLabel(/Projektnamen eintippen/).fill("falsch");
  await item.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(item.getByRole("alert")).toHaveText("Der eingegebene Name stimmt nicht mit dem Projektnamen überein.");
  await item.getByLabel(/Projektnamen eintippen/).fill(project);
  await item.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(item).toHaveCount(0);

  await user.goto("/projekte");
  await expect(user.getByRole("link", { name: project })).toHaveCount(0);
  await user.context().close();
});

test("Privat schalten: nur der Eigentümer; danach verschwindet das Projekt für den Admin", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `eigner-${uid()}@example.test`;
  const project = `E2E Umschalten ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);

  const user = await loggedInPage(browser, email);
  acceptDialogs(user);
  await user.goto("/projekte");
  await expand(user, "new-project");
  await user.locator("#new-project-name").fill(project);
  await user.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(user.getByTestId("project-title")).toHaveText(project);
  await expect(user.getByTestId("private-badge")).toHaveCount(0);
  const projectUrl = new URL(user.url()).pathname;

  // Nicht privat: Admin sieht und verwaltet es, hat aber keinen Privat-Schalter.
  await page.goto(`${projectUrl}/profil`);
  await expect(page.getByTestId("project-title")).toHaveText(project);
  await expect(page.getByRole("button", { name: "Projekt löschen" })).toBeVisible();
  await expect(page.getByTestId("project-privacy")).toHaveCount(0);

  // Der Schalter steht unter Einstellungen → Profil.
  await user.goto(`${projectUrl}/profil`);
  await user.getByRole("button", { name: "Privat schalten" }).click();
  await expect(user.getByRole("button", { name: "Nicht mehr privat" })).toBeVisible();
  await expect(user.getByTestId("private-badge")).toBeVisible();

  await page.goto(projectUrl);
  await expect(page.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await page.goto("/verwaltung/private-projekte");
  await expect(page.locator(`[data-testid="private-project"][data-name="${project}"]`)).toBeVisible();

  await user.getByRole("button", { name: "Nicht mehr privat" }).click();
  await expect(user.getByRole("button", { name: "Privat schalten" })).toBeVisible();
  await page.goto(projectUrl);
  await expect(page.getByTestId("project-title")).toHaveText(project);
  await user.context().close();
});
