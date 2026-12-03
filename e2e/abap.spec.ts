/**
 * ZIP-Import und ABAP-Ansicht: erfundenes abapGit-Projekt als ZIP
 * importieren → Repo entsteht → „ABAP-Objekte“ zeigt die Klasse mit
 * Beschreibung → Objektseite mit Abschnitten → erneuter Import einer
 * geänderten Fassung ergibt einen zweiten Commit. Dazu: ein ZIP mit
 * Ausbruchspfad wird mit klarer Meldung abgelehnt.
 */
import { expect, test } from "@playwright/test";

import { demoAbapProject, zipFiles } from "../tests/support/abap";
import { makeZip } from "../tests/support/fixtures";

import { createProject, formAlert, loginAsAdmin, uid } from "./support/helpers";

test("abapGit-ZIP importieren, Objekte lesen, neuen Stand importieren", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E ABAP ${uid()}`);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/repos`);
  const form = page.getByTestId("zip-import");
  await form.locator("summary").click();
  await form.getByLabel("ZIP-Datei").setInputFiles({ name: "demo-rechner.zip", mimeType: "application/zip", buffer: await zipFiles(demoAbapProject(), { rootFolder: "demo-rechner-main" }) });
  await expect(form.getByLabel("Name des Repos")).toHaveValue("demo-rechner");
  await expect(form.getByLabel("Commit-Nachricht")).toHaveValue("ZIP-Import demo-rechner.zip");
  await form.getByRole("button", { name: "ZIP importieren" }).click();

  await expect(page).toHaveURL(/\/repos\/demo-rechner$/);
  await expect(page.getByTestId("repo-title")).toHaveText("demo-rechner");
  // Gemeinsamer Wurzelordner entfernt.
  await expect(page.getByTestId("tree-entry").filter({ hasText: ".abapgit.xml" })).toBeVisible();
  await expect(page.getByTestId("last-commit")).toContainText("ZIP-Import demo-rechner.zip");

  // Objektliste
  await page.getByRole("navigation", { name: "Repo-Ansichten" }).getByRole("link", { name: "ABAP-Objekte" }).click();
  await expect(page).toHaveURL(/\/repos\/demo-rechner\/abap$/);
  const cls = page.getByTestId("abap-object").filter({ hasText: "ZCL_DEMO_RECHNER" });
  await expect(cls).toContainText("Einfacher Demo-Rechner");
  await expect(page.getByTestId("abap-package").first()).toContainText("Demo-Rechner");
  await expect(page.getByTestId("abap-object")).toHaveCount(5);
  await page.getByTestId("list-filter").fill("zdemo_rech");
  await expect(page.getByTestId("abap-object").filter({ visible: true })).toHaveCount(1);
  await expect(page.getByTestId("abap-object").filter({ visible: true })).toContainText("ZDEMO_RECHNUNG");
  await page.getByTestId("list-filter").fill("");

  // Objektseite der Klasse
  await cls.getByRole("link", { name: "ZCL_DEMO_RECHNER" }).click();
  await expect(page.getByTestId("abap-object-name")).toHaveText("ZCL_DEMO_RECHNER");
  await expect(page.getByTestId("abap-object-description")).toHaveText("Einfacher Demo-Rechner");
  await expect(page.getByTestId("abap-section-title")).toHaveText(["Hauptteil", "Testklassen"]);
  const main = page.getByTestId("abap-section").first();
  await expect(main.getByTestId("code-view")).toHaveAttribute("data-highlighted", "1");
  await expect(main).toContainText("rv_summe = iv_a + iv_b.");
  const xml = page.getByTestId("abap-xml");
  await expect(xml).toHaveCount(1);
  await expect(xml.getByTestId("code-view")).toBeHidden();
  await xml.locator("summary").click();
  await expect(xml.getByTestId("code-view")).toContainText("VSEOCLASS");
  // Link zur Rohdatei in der Dateiansicht
  await main.getByRole("link", { name: "zcl_demo_rechner.clas.abap" }).click();
  await expect(page).toHaveURL(/\/datei\/src\/zcl_demo_rechner\.clas\.abap$/);
  await expect(page.getByTestId("code-view")).toHaveAttribute("data-highlighted", "1");

  // Tabelle: Felder als kleine Tabelle
  await page.goto(`${projectUrl}/repos/demo-rechner/abap/src/ddic/zdemo_rechnung.tabl`);
  await expect(page.getByTestId("abap-table").first()).toContainText("BETRAG");
  await expect(page.getByTestId("abap-table").first()).toContainText("CURR(15,2)");

  // Zweiter Import in das vorhandene Repo
  await page.goto(`${projectUrl}/repos`);
  await form.locator("summary").click();
  await form.getByLabel("Neuer Stand in vorhandenem Repo").check();
  await form.getByLabel("ZIP-Datei").setInputFiles({ name: "demo-rechner-2.zip", mimeType: "application/zip", buffer: await zipFiles(demoAbapProject({ zweiteFassung: true })) });
  await form.getByRole("button", { name: "ZIP importieren" }).click();
  await expect(page).toHaveURL(/\/repos\/demo-rechner$/);
  await expect(page.getByTestId("last-commit")).toContainText("ZIP-Import demo-rechner-2.zip");
  await page.getByRole("navigation", { name: "Repo-Ansichten" }).getByRole("link", { name: "Verlauf" }).click();
  await expect(page.getByTestId("commit-row")).toHaveCount(2);
  await page.getByTestId("commit-row").first().getByRole("link").click();
  await expect(page.getByTestId("commit-files")).toContainText("src/zif_demo_rechner.intf.abap");
  await expect(page.getByTestId("commit-files")).toContainText("gelöscht");
  await expect(page.getByTestId("commit-files")).toContainText("zweite Fassung");
});

test("ZIP mit Ausbruchspfad wird abgelehnt", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E ABAP boese ${uid()}`);
  const projectUrl = page.url();
  await page.goto(`${projectUrl}/repos`);
  const form = page.getByTestId("zip-import");
  await form.locator("summary").click();
  await form.getByLabel("ZIP-Datei").setInputFiles({ name: "boese.zip", mimeType: "application/zip", buffer: makeZip({ "../../ausbruch.txt": "x" }) });
  await form.getByRole("button", { name: "ZIP importieren" }).click();
  await expect(formAlert(page)).toContainText("„..“");
  await page.reload();
  await expect(page.getByTestId("repos-empty")).toBeVisible();
});
