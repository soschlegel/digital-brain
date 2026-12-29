/**
 * ZIP-Import und ABAP-Ansicht: erfundenes abapGit-Projekt als ZIP
 * importieren → Repo entsteht → „ABAP-Objekte“ zeigt die Klasse mit
 * Beschreibung → Objektseite mit Abschnitten → erneuter Import einer
 * geänderten Fassung ergibt einen zweiten Commit. Dazu: ein ZIP mit
 * Ausbruchspfad wird mit klarer Meldung abgelehnt.
 */
import { expect, test } from "@playwright/test";

import { deepAbapProject, demoAbapProject, zipFiles } from "../tests/support/abap";
import { makeZip } from "../tests/support/fixtures";

import { createProject, formAlert, loginAsAdmin, uid } from "./support/helpers";

// Der Import legt ein Repo an und committet per git; direkt nach dem Serverstart und unter Last
// reichte die übliche Grenze von 10 s nicht (#142).
const IMPORT_TIMEOUT = 30_000;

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

  await expect(page).toHaveURL(/\/repos\/demo-rechner\?importiert=[0-9a-f]{40}$/, { timeout: IMPORT_TIMEOUT });
  await expect(page.getByTestId("repo-title")).toHaveText("demo-rechner");
  await expect(page.getByTestId("import-summary")).toContainText("14 Dateien in 2 Ordnern übernommen");
  await expect(page.getByTestId("import-summary")).toContainText("abapGit: 2 Pakete, 5 Objekte");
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
  await expect(page).toHaveURL(/\/repos\/demo-rechner\?importiert=/, { timeout: IMPORT_TIMEOUT });
  await expect(page.getByTestId("import-summary")).toContainText("12 Dateien in 2 Ordnern");
  await expect(page.getByTestId("last-commit")).toContainText("ZIP-Import demo-rechner-2.zip");
  await page.getByRole("navigation", { name: "Repo-Ansichten" }).getByRole("link", { name: "Verlauf" }).click();
  await expect(page.getByTestId("commit-row")).toHaveCount(2);
  await page.getByTestId("commit-row").first().getByRole("link").click();
  await expect(page.getByTestId("commit-files")).toContainText("src/zif_demo_rechner.intf.abap");
  await expect(page.getByTestId("commit-files")).toContainText("gelöscht");
  await expect(page.getByTestId("commit-files")).toContainText("zweite Fassung");
});

test("tiefe Paketstruktur: Import-Zusammenfassung, Paketbaum, Filter bis Ebene 5, Objektseite mit Übersetzung und Basisinfo", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E ABAP tief ${uid()}`);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/repos`);
  const form = page.getByTestId("zip-import");
  await form.locator("summary").click();
  await form.getByLabel("ZIP-Datei").setInputFiles({ name: "tief.zip", mimeType: "application/zip", buffer: await zipFiles(deepAbapProject("PREFIX")) });
  await form.getByRole("button", { name: "ZIP importieren" }).click();
  await expect(page).toHaveURL(/\/repos\/tief\?importiert=/, { timeout: IMPORT_TIMEOUT });
  const summary = page.getByTestId("import-summary");
  await expect(summary).toContainText("20 Dateien in 6 Ordnern übernommen (bis 6 Ebenen tief)");
  await expect(summary).toContainText("abapGit: 6 Pakete, 6 Objekte");

  // Paketbaum
  await summary.getByRole("link", { name: "Zum Paketbaum" }).click();
  await expect(page).toHaveURL(/\/repos\/tief\/abap$/);
  await expect(page.getByTestId("abap-setting-start")).toHaveText("/src/");
  await expect(page.getByTestId("abap-setting-logic")).toHaveText("PREFIX");
  await expect(page.getByTestId("abap-setting-language")).toHaveText("E");
  await expect(page.getByTestId("abap-root-hint")).toBeVisible();
  const pkgs = page.getByTestId("abap-package");
  await expect(pkgs).toHaveCount(6);
  const pkg = (folder: string) => page.locator(`[data-testid=abap-package][data-folder="${folder}"]`);
  const root = pkg("src");
  await expect(root.getByTestId("abap-package-name").first()).toHaveText("(Wurzelpaket)");
  await expect(root.getByTestId("abap-package-count").first()).toHaveText("1 direkt · 6 gesamt");
  // Unterpakete zu: nur die Wurzel offen, die tiefen Pakete unsichtbar.
  const core = pkg("src/core");
  await expect(core.getByTestId("abap-package-name").first()).toHaveText("…_CORE");
  await expect(core.getByTestId("abap-package-count").first()).toHaveText("2 direkt · 5 gesamt");
  await expect(pkg("src/core/model").getByTestId("abap-package-name").first()).toBeHidden();
  // Aufklappen und wieder zuklappen (ohne JavaScript-Logik: <details>).
  await core.locator(":scope > summary").click();
  await expect(pkg("src/core/model").getByTestId("abap-package-name").first()).toHaveText("…_CORE_MODEL");
  await expect(pkg("src/core/model/db").getByTestId("abap-package-count").first()).toHaveText("0 direkt · 2 gesamt");
  await core.locator(":scope > summary").click();
  await expect(pkg("src/core/model").getByTestId("abap-package-name").first()).toBeHidden();

  // Filter findet das Objekt in Ebene 5 und klappt den Weg dorthin auf.
  const filter = page.getByTestId("list-filter");
  await filter.fill("zdemo_tief");
  const hit = page.getByTestId("abap-object").filter({ visible: true });
  await expect(hit).toHaveCount(1);
  await expect(hit).toContainText("ZCL_ZDEMO_TIEF");
  await expect(hit).toContainText("Ganz unten in Ebene fünf");
  await expect(pkg("src/core/model/db/tab/alt").getByTestId("abap-package-name").first()).toHaveText("…_CORE_MODEL_DB_TAB_ALT");
  await expect(page.getByTestId("abap-object").filter({ hasText: "ZDEMO_START" })).toBeHidden();
  // Paketname als Treffer zeigt dessen Inhalt.
  await filter.fill("…_core_model_db_tab");
  await expect(page.getByTestId("abap-object").filter({ visible: true })).toHaveCount(2);
  await filter.fill("gibt es nicht");
  await expect(page.getByText("Kein Paket und kein Objekt passt zum Filter.")).toBeVisible();
  await filter.fill("");
  await expect(pkg("src/core/model").getByTestId("abap-package-name").first()).toBeHidden();
  await expect(page.getByTestId("abap-object").filter({ hasText: "ZDEMO_START" })).toBeVisible();
  await filter.fill("zdemo_tief");
  await hit.getByRole("link", { name: "ZCL_ZDEMO_TIEF" }).click();

  // Objektseite: Brotkrume mit dem Paketpfad, „im Paket“ springt in den Baum.
  await expect(page.getByTestId("abap-object-name")).toHaveText("ZCL_ZDEMO_TIEF");
  await expect(page.getByTestId("abap-crumb")).toHaveText(["(Wurzelpaket)", "…_CORE", "…_CORE_MODEL", "…_CORE_MODEL_DB", "…_CORE_MODEL_DB_TAB", "…_CORE_MODEL_DB_TAB_ALT"]);
  await page.getByTestId("abap-in-package").click();
  await expect(page).toHaveURL(/\/abap\?paket=src%2Fcore%2Fmodel%2Fdb%2Ftab%2Falt#paket-/);
  await expect(pkg("src/core/model/db/tab/alt").getByTestId("abap-object")).toBeVisible();
  await expect(pkg("src/core/model/db/tab/alt").getByTestId("abap-object")).toBeInViewport();

  // Übersetzungen: je Sprache aufklappbar.
  await page.goto(`${projectUrl}/repos/tief/abap/src/core/zcl_zdemo_kern.clas`);
  await expect(page.getByTestId("abap-crumb")).toHaveText(["(Wurzelpaket)", "…_CORE"]);
  const tr = page.getByTestId("abap-translation");
  await expect(tr).toHaveAttribute("data-language", "DE");
  await expect(tr.getByTestId("abap-translation-table")).toBeHidden();
  await tr.locator("summary").click();
  await expect(tr.getByTestId("abap-translation-table")).toContainText("Hallo");
  await expect(tr.getByTestId("abap-translation-table")).toContainText('Zwei "Zeilen"');
  await expect(tr.getByTestId("abap-translation-table")).toContainText("I/001, maxlen=20");

  // Basisinfo der CDS-View
  await page.goto(`${projectUrl}/repos/tief/abap/src/core/model/zi_zdemo_auftrag.ddls`);
  const bi = page.getByTestId("abap-baseinfo");
  await expect(bi).toContainText("Datenquellen (FROM)");
  await expect(bi).toContainText("ZDEMO_AUFTRAG");
  await expect(bi).toContainText("ZI_ZDEMO_KUNDE");

  // Handy: alles aufgeklappt, trotzdem keine horizontale Überbreite.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${projectUrl}/repos/tief/abap`);
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await expect(pkg("src/core/model/db/tab/alt").getByTestId("abap-object")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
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
