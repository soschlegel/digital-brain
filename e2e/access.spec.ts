import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, sections, uid } from "./support/helpers";

test("Topic-Mitglied sieht nur sein Topic; VIEWER kann nicht ändern", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `leser-${uid()}@example.test`;
  const project = `E2E Rechte ${uid()}`;

  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, "Freigegeben");
  await createTopic(page, "Geheim");

  // Als VIEWER nur am Topic „Freigegeben“ berechtigen
  await page.getByTestId("topic-list").getByRole("link", { name: "Freigegeben" }).click();
  await expect(page.getByTestId("topic-title")).toHaveText("Freigegeben");
  const topicUrl = page.url();
  await page.getByRole("link", { name: "Mitglieder" }).click();
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();

  const geheimUrl = `${projectUrl}/topics/geheim`;

  // Zweiter Nutzer
  const user = await loggedInPage(browser, email);
  await expect(user.getByRole("link", { name: project })).toBeVisible();
  await user.getByRole("link", { name: project }).click();
  await expect(user.getByTestId("project-role")).toHaveText("Deine Rolle: nur einzelne Topics");
  // Auf der Topic-Karte steht die eigene Rolle, weil sie von der Projektrolle abweicht.
  await expect(user.getByTestId("topic-list").getByTestId("topic-card-role")).toHaveText("Deine Rolle: Lesen");
  await expect(user.getByTestId("topic-list").getByRole("link")).toHaveText(["Freigegeben"]);
  // Keine Inhalte am Projekt, keine Verwaltung
  await expect(sections(user).getByRole("link", { name: "Notizen" })).toHaveCount(0);
  await expect(user.getByRole("button", { name: "Projekt löschen" })).toHaveCount(0);
  await user.goto(`${projectUrl}/notizen`);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await user.goto(`${projectUrl}/mitglieder`);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();

  // Freigegebenes Topic: lesen ja, ändern nein
  await user.goto(topicUrl);
  await expect(user.getByTestId("topic-title")).toHaveText("Freigegeben");
  await expect(user.getByTestId("topic-role")).toHaveText("Deine Rolle: Lesen");
  await expect(user.getByRole("button", { name: "Speichern" })).toHaveCount(0);
  await expect(user.getByRole("link", { name: "Mitglieder" })).toHaveCount(0);
  await sections(user).getByRole("link", { name: "Notizen" }).click();
  await expect(user.getByTestId("notes-empty")).toBeVisible();
  await expect(user.getByRole("link", { name: "Neue Notiz" })).toHaveCount(0);

  // Anderes Topic ist unsichtbar
  await user.goto(geheimUrl);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();

  // Rolle auf NONE → auch das freigegebene Topic verschwindet
  await page.goto(`${topicUrl}/mitglieder`);
  await page.getByLabel(`Rolle von ${email}`).selectOption("NONE");
  await page.getByTestId(`member-${email}`).getByRole("button", { name: "Ändern" }).click();
  await expect(page.getByTestId(`member-${email}`).getByRole("status")).toHaveText("Gespeichert.");
  await user.goto("/projekte");
  await expect(user.getByRole("link", { name: project })).toHaveCount(0);
  await user.context().close();
});

test("Projekt-Mitglied mit Topic-Sperre (NONE)", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `editor-${uid()}@example.test`;
  const project = `E2E Sperre ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, "Offen");
  await createTopic(page, "Gesperrt");

  await page.getByRole("link", { name: "Mitglieder" }).click();
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();

  await page.goto(`${projectUrl}/topics/gesperrt/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("NONE");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();

  const user = await loggedInPage(browser, email);
  await user.goto(projectUrl);
  await expect(user.getByTestId("project-role")).toHaveText("Deine Rolle: Bearbeiten");
  // Gleiche Rolle wie im Projekt → auf der Karte kein eigenes Etikett.
  await expect(user.getByTestId("topic-list").getByTestId("topic-card-role")).toHaveCount(0);
  await expect(user.getByTestId("topic-list").getByRole("link")).toHaveText(["Offen"]);
  await expect(sections(user).getByRole("link", { name: "Notizen" })).toBeVisible();
  await user.goto(`${projectUrl}/topics/gesperrt`);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await user.context().close();
});
