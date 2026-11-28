/**
 * Mitglied hinzufügen ohne Nutzerliste: Projekt-Manager (kein Admin) geben
 * die E-Mail-Adresse ein; nur Admins bekommen eine Auswahlliste.
 */
import { expect, test } from "@playwright/test";

import { createProject, createTopic, formAlert, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

test("Manager fügt per E-Mail hinzu, sieht keine Nutzerliste; unbekannte Adresse → einheitliche Meldung", async ({ page, browser }) => {
  const owner = `eigner-${uid()}@example.test`;
  const member = `mitglied-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, owner);
  await inviteUser(page, member);

  const o = await loggedInPage(browser, owner);
  await createProject(o, `E2E Mitglieder ${uid()}`);
  const projectUrl = o.url();
  await o.goto(`${projectUrl}/mitglieder`);
  // Keine Auswahlliste mit fremden Adressen
  await expect(o.locator("#add-member-user")).toHaveCount(0);
  await expect(o.getByText(member)).toHaveCount(0);

  await o.getByLabel("E-Mail-Adresse").fill(`niemand-${uid()}@example.test`);
  await o.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(formAlert(o)).toContainText("Kein eingeladener Nutzer mit dieser E-Mail-Adresse.");

  await o.getByLabel("E-Mail-Adresse").fill(member.toUpperCase());
  await o.getByLabel("Rolle", { exact: true }).selectOption("EDITOR");
  await o.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(o.getByTestId(`member-${member}`)).toBeVisible();
  await expect(o.getByLabel(`Rolle von ${member}`)).toHaveValue("EDITOR");

  // Topic-Mitglieder ebenso
  await o.goto(projectUrl);
  await createTopic(o, "Intern");
  await o.goto(`${projectUrl}/topics/intern/mitglieder`);
  await expect(o.locator("#add-member-user")).toHaveCount(0);
  await o.getByLabel("E-Mail-Adresse").fill(member);
  await o.getByLabel("Rolle", { exact: true }).selectOption("NONE");
  await o.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(o.getByTestId(`member-${member}`)).toBeVisible();
  await o.context().close();

  // Admin behält die Auswahlliste
  await page.goto(`${projectUrl}/mitglieder`);
  await expect(page.getByLabel("Nutzer")).toBeVisible();
});
