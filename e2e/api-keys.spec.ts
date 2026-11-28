import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, formAlert, loginAsAdmin, uid } from "./support/helpers";

test("API-Key mit Scope anlegen, einmal anzeigen, widerrufen", async ({ page }) => {
  acceptDialogs(page);
  const project = `E2E Keys ${uid()}`;
  const keyName = `Key ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, project);
  await createTopic(page, "Nur dieses");

  await page.goto("/einstellungen/api-keys");
  // Ohne Scope geht es nicht
  await page.getByLabel("Name").fill(keyName);
  await page.getByRole("button", { name: "Key anlegen" }).click();
  await expect(formAlert(page)).toContainText("Mindestens ein Projekt oder Topic");

  await page.getByLabel("Name").fill(keyName);
  await page.getByLabel("Gültig").selectOption("30");
  await page.getByLabel("Zugriff auf Topic Nur dieses").selectOption("WRITE");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const secret = page.getByTestId("new-api-key");
  await expect(secret).toHaveText(/^dbk_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/);
  const plain = (await secret.textContent()) ?? "";

  const row = page.getByTestId(`api-key-${keyName}`);
  await expect(row).toContainText(`Topic ${project} / Nur dieses: Schreiben`);
  await expect(row).toContainText("Zuletzt genutzt —");

  // Klartext erscheint nach dem Neuladen nicht mehr
  await page.reload();
  await expect(page.getByTestId("new-api-key")).toHaveCount(0);
  expect(await page.content()).not.toContain(plain);

  await row.getByRole("button", { name: "Widerrufen" }).click();
  await expect(page.getByTestId(`api-key-${keyName}`)).toContainText("widerrufen");
  await expect(page.getByTestId(`api-key-${keyName}`).getByRole("button", { name: "Widerrufen" })).toHaveCount(0);
});
