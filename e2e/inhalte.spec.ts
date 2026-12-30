import { expect, test, type Page } from "@playwright/test";

import { makePdf } from "../tests/support/fixtures";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, createTopic, expand, expectMoreMenuDone, loginAsAdmin, openMoreMenu, pickPlace, sections, uid } from "./support/helpers";

/** Wartet, bis das (erste) Indexstatus-Abzeichen den Zustand erreicht (Seite lädt sich selbst neu). */
async function expectIndexState(page: Page, state: string) {
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", state, { timeout: 90_000 });
}

test("Notiz anlegen, ändern, Version wiederherstellen, verschieben, löschen", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  const project = `E2E Notizen ${uid()}`;
  await createProject(page, project);
  await createTopic(page, "Ablage");

  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await expect(page.getByTestId("notes-empty")).toBeVisible();
  await expect(page.getByTestId("topic-contents")).toHaveCount(0); // nur auf Projekt-Ebene
  await page.getByRole("link", { name: "+ Notiz" }).click();
  await page.getByLabel("Titel").fill("Meine erste Notiz");
  await fillNote(page, "# Überschrift\n\nErster Stand mit **fett**.\n\n| A | B |\n|---|---|\n| 1 | 2 |");
  // Live-Vorschau
  await expect(page.getByTestId("note-preview").getByRole("heading", { name: "Überschrift" })).toBeVisible();
  await expect(page.getByTestId("note-preview").locator("strong")).toHaveText("fett");
  await page.getByRole("button", { name: "Anlegen" }).click();

  await expect(page.getByTestId("note-title")).toHaveText("Meine erste Notiz");
  await expect(page.getByTestId("note-meta")).toContainText("Version 1");
  await expect(page.getByTestId("markdown").locator("table")).toBeVisible();
  const noteUrl = page.url();
  await expectIndexState(page, "INDEXED");

  // Ändern → Version 2
  await page.getByRole("link", { name: "Bearbeiten", exact: true }).click();
  await fillNote(page, "Zweiter Stand.");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByTestId("note-save-status")).toHaveText("Gespeichert · Version 2");
  await page.getByRole("button", { name: "Schließen" }).click();
  await expect(page).toHaveURL(noteUrl);
  await expect(page.getByTestId("note-meta")).toContainText("Version 2");
  await expect(page.getByTestId("markdown")).toHaveText("Zweiter Stand.");

  // Version 1 ansehen und wiederherstellen → Version 3 mit altem Inhalt
  await page.getByRole("link", { name: "Versionen" }).click();
  await page.getByTestId("version-list").getByRole("link", { name: /Version 1/ }).click();
  await expect(page.getByTestId("version-title")).toHaveText("Version 1: Meine erste Notiz");
  await page.getByRole("button", { name: "Diese Version wiederherstellen" }).click();
  await expect(page).toHaveURL(noteUrl);
  await expect(page.getByTestId("note-meta")).toContainText("Version 3");
  await expect(page.getByTestId("markdown")).toContainText("Erster Stand mit fett.");

  // Verschieben und Löschen stehen im Menü „Mehr“ (zu bis zum Klick, Escape schließt).
  await expect(page.getByRole("button", { name: "Notiz löschen" })).toBeHidden();
  await openMoreMenu(page);
  await expect(page.getByTestId("content-more").getByRole("button", { name: "Neu indexieren" })).toBeVisible();
  // Das Menü bleibt ganz im Fenster und scrollt in sich.
  await expect
    .poll(() => page.getByTestId("content-more").locator(":scope > div").evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom))
    .toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Notiz löschen" })).toBeHidden();

  // In das Topic verschieben → neue Adresse unter dem Topic
  await openMoreMenu(page);
  await pickPlace(page, "Ziel", project, "Ablage");
  await page.getByRole("button", { name: "Verschieben" }).click();
  await expect(page).toHaveURL(/\/topics\/ablage\/notizen\//);
  await expect(page.getByTestId("note-title")).toHaveText("Meine erste Notiz");

  // Löschen
  await openMoreMenu(page);
  await page.getByRole("button", { name: "Notiz löschen" }).click();
  await expect(page).toHaveURL(/\/topics\/ablage\/notizen$/);
  await expect(page.getByTestId("notes-empty")).toBeVisible();
});

test("Datei hochladen (Auswahl und Drag & Drop), ersetzen, herunterladen, umbenennen, löschen", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Dateien ${uid()}`);
  await page.getByRole("link", { name: "Dateien", exact: true }).click();

  // Ordner „Berichte“ öffnen (entsteht mit der ersten Datei)
  await page.getByLabel("Name des neuen Ordners").fill("Berichte");
  await page.getByRole("button", { name: "Ordner anlegen" }).click();
  await expect(page.getByTestId("folder-breadcrumbs")).toContainText("Berichte");

  // Mehrere Dateien per Auswahl
  // Die Auswahl greift erst nach der Hydration der Ablagefläche; unter Last
  // kann der erste Versuch davor liegen und verpuffen — dann wiederholen.
  await expect(async () => {
    await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles([
      { name: "bericht.txt", mimeType: "text/plain", buffer: Buffer.from("Erste Fassung des Berichts.") },
      { name: "seite.html", mimeType: "text/html", buffer: Buffer.from("<script>alert(1)</script>") },
    ]);
    await expect(page.getByTestId("upload-list")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(page.getByTestId("upload-list").locator("li[data-state=done]")).toHaveCount(2);
  await expect(page.getByTestId("file-row-bericht.txt")).toBeVisible();
  await expect(page.getByTestId("file-row-seite.html")).toBeVisible();

  // Drag & Drop
  const dataTransfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["per Drag & Drop"], "gezogen.md", { type: "text/markdown" }));
    return dt;
  });
  await page.getByTestId("file-dropzone").dispatchEvent("drop", { dataTransfer });
  await expect(page.getByTestId("file-row-gezogen.md")).toBeVisible();

  // HTML wird nie als HTML ausgeliefert
  const htmlHref = await page.getByTestId("file-row-seite.html").getByRole("link").getAttribute("href");
  const htmlId = htmlHref!.split("/").pop()!;
  const res = await page.request.get(`/api/files/${htmlId}/content`);
  expect(res.headers()["content-type"]).toBe("text/plain; charset=utf-8");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");

  // Detailseite mit Vorschau
  await page.getByTestId("file-row-bericht.txt").getByRole("link").click();
  await expect(page.getByTestId("file-title")).toHaveText("bericht.txt");
  await expect(page.getByTestId("file-preview-text")).toContainText("Erste Fassung des Berichts.");
  await expectIndexState(page, "INDEXED");
  const fileUrl = page.url();
  const fileId = fileUrl.split("/").pop()!;

  // Herunterladen
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Herunterladen" }).first().click()]);
  expect(download.suggestedFilename()).toBe("bericht.txt");

  // Seite beginnt mit der Vorschau: Umbenennen/Verschieben/Löschen nur im Menü „Mehr“
  await expect(page.getByRole("button", { name: "Datei löschen" })).toBeHidden();

  // Ersetzen über „Neue Version“ → Version 2, alte Fassung bleibt abrufbar
  await expand(page, "file-replace-menu");
  await page.getByTestId("file-replace").locator("input[type=file]").setInputFiles({
    name: "bericht-neu.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Zweite Fassung des Berichts."),
  });
  await expect(page.getByTestId("file-meta")).toContainText("Version 2");
  await expect(page.getByTestId("file-title")).toHaveText("bericht.txt");
  await expect(page.getByTestId("file-preview-text")).toContainText("Zweite Fassung");
  await expect(page.getByTestId("file-versions").locator("li")).toHaveCount(2);
  const v1 = await page.request.get(`/api/files/${fileId}/content?version=1&download=1`);
  expect(await v1.text()).toBe("Erste Fassung des Berichts.");
  expect(v1.headers()["content-disposition"]).toContain("attachment");

  // Umbenennen (Menü „Mehr“)
  await openMoreMenu(page);
  await page.getByLabel("Name", { exact: true }).fill("abschluss.txt");
  await page.getByRole("button", { name: "Umbenennen" }).click();
  await expectMoreMenuDone(page, "Umbenannt.");
  await expect(page.getByTestId("file-title")).toHaveText("abschluss.txt");

  // Löschen über „Mehr“ → zurück in den Ordner, Inhalt weg
  await openMoreMenu(page);
  await page.getByTestId("content-more").getByRole("button", { name: "Datei löschen" }).click();
  await expect(page).toHaveURL(/\/dateien\?ordner=Berichte$/);
  await expect(page.getByTestId("file-row-seite.html")).toBeVisible();
  await expect(page.getByTestId("file-row-abschluss.txt")).toHaveCount(0);
  expect((await page.request.get(`/api/files/${fileId}/content`)).status()).toBe(404);
});

test("PDF-Vorschau im eigenen Betrachter, Binärdateien nur als Download", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Vorschau ${uid()}`);
  await page.getByRole("link", { name: "Dateien", exact: true }).click();
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles([
    { name: "handbuch.pdf", mimeType: "application/pdf", buffer: makePdf([["Ein kurzes Handbuch."]]) },
    { name: "archiv.zip", mimeType: "application/zip", buffer: Buffer.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0]) },
  ]);
  await expect(page.getByTestId("file-row-archiv.zip")).toBeVisible();

  const zipId = (await page.getByTestId("file-row-archiv.zip").getByRole("link").getAttribute("href"))!.split("/").pop()!;
  const zip = await page.request.get(`/api/files/${zipId}/content`);
  expect(zip.headers()["content-type"]).toBe("application/octet-stream");
  expect(zip.headers()["content-disposition"]).toMatch(/^attachment;/);

  await page.getByTestId("file-row-handbuch.pdf").getByRole("link").click();
  // Betrachter der App (pdf.js) statt <iframe> — Einzelheiten in e2e/pdf.spec.ts.
  await expect(page.getByTestId("file-preview-pdf")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(page.getByTestId("file-preview-pdf").getByTestId("pdf-page-indicator")).toHaveText("1 / 1");
  // Kopfzeilen für „Im Browser öffnen“: inline als PDF, nicht einbettbar (globales
  // X-Frame-Options: DENY; ein frame-ancestors hätte Vorrang davor).
  const pdfId = page.url().split("/").pop()!;
  const pdf = await page.request.get(`/api/files/${pdfId}/content`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["content-disposition"]).toMatch(/^inline;/);
  const drop = await page.request.put("/api/drops?name=handbuch.pdf", { headers: { origin: new URL(page.url()).origin }, data: makePdf([["Transfer."]]) });
  const dropped = await page.request.get(`/api/drops/${(await drop.json()).drop.id}/content`);
  for (const res of [pdf, dropped]) {
    expect(res.headers()["content-type"]).toBe("application/pdf");
    expect(res.headers()["x-frame-options"]).toBe("DENY");
    expect(res.headers()["content-security-policy"]).toBeUndefined();
  }
  await expect(page.getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
});

test("Code-Vorschau mit Syntaxhervorhebung", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Code ${uid()}`);
  await page.getByRole("link", { name: "Dateien", exact: true }).click();
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({
    name: "rechner.ts",
    mimeType: "text/plain",
    buffer: Buffer.from("export function summe(a: number, b: number): number {\n  return a + b;\n}\n"),
  });
  await page.getByTestId("file-row-rechner.ts").getByRole("link").click();
  const code = page.getByTestId("file-preview-text").getByTestId("code-view");
  await expect(code).toHaveAttribute("data-highlighted", "1");
  await expect(code).toContainText("return a + b;");
  await expect(code.locator("tr")).toHaveCount(3);
});

test("Markdown-Datei: Mermaid und Syntaxhervorhebung in der Vorschau, HTML bleibt wirkungslos", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Markdown-Datei ${uid()}`);
  await page.getByRole("link", { name: "Dateien", exact: true }).click();
  const text = [
    "# Plan",
    "",
    "```mermaid",
    "sequenceDiagram",
    "  Alice->>Bob: Hallo",
    "```",
    "",
    "```python",
    "def f(x):",
    "    return x * 2",
    "```",
    "",
    "<img src=x onerror=alert(1)>",
  ].join("\n");
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "plan.md", mimeType: "text/markdown", buffer: Buffer.from(text) });
  await page.getByTestId("file-row-plan.md").getByRole("link").click();
  const md = page.getByTestId("markdown");
  await expect(md.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok", { timeout: 20_000 });
  await expect(md.getByTestId("markdown-mermaid").locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml/);
  await expect(md.getByTestId("markdown-code")).toHaveAttribute("data-highlighted", "1");
  await expect(md.getByTestId("markdown-code")).toHaveAttribute("data-lang", "python");
  await expect(md.locator("img[src='x']")).toHaveCount(0);
});
