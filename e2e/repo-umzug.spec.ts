/**
 * Repos zwischen Topics verschieben: Bedienung in den Einstellungen, die
 * Clone-URL bleibt gleich, der alte Ort ist danach leer.
 */
import { expect, test } from "@playwright/test";

import { createProject, createTopic, loginAsAdmin, pickPlace, uid } from "./support/helpers";

test("Repo in ein anderes Topic verschieben — Clone-URL bleibt gleich", async ({ page }) => {
  await loginAsAdmin(page);
  const project = `E2E Repo-Umzug ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, "Alt");
  await createTopic(page, "Neu");

  await page.goto(`${projectUrl}/topics/alt/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Umzugsgut");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Umzugsgut");
  const cloneUrl = await page.getByTestId("clone-url").inputValue();
  expect(cloneUrl).toMatch(/\/git\/[^/]+\/umzugsgut\.git$/);

  await page.getByRole("navigation", { name: "Repo-Ansichten" }).getByRole("link", { name: "Einstellungen" }).click();
  const move = page.getByTestId("repo-move");
  await expect(move).toContainText(cloneUrl);
  await pickPlace(move, "Ziel", project, "Neu");
  await move.getByRole("button", { name: "Verschieben" }).click();
  await expect(page).toHaveURL(/\/topics\/neu\/repos\/umzugsgut\/einstellungen\?verschoben=1$/);
  await expect(page.getByTestId("repo-moved")).toContainText("Die Clone-URL bleibt gleich");

  await page.goto(`${projectUrl}/topics/neu/repos/umzugsgut`);
  await expect(page.getByTestId("clone-url")).toHaveValue(cloneUrl);
  await page.goto(`${projectUrl}/topics/alt/repos`);
  await expect(page.getByTestId("repos-empty")).toBeVisible();
  await page.goto(`${projectUrl}/topics/alt/repos/umzugsgut`);
  await expect(page.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
});
