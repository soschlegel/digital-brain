/**
 * Export als ZIP (docs/komponenten/export.md): Projekt mit Notiz (Verweis
 * auf Datei und eingebettetes Bild), Datei, Link, Grafik, Aufgabe und zwei
 * Topics anlegen → Übersicht → herunterladen → ZIP im Prozess entpacken
 * und prüfen (Dateien da, Verweise relativ, Ziele vorhanden). Zweiter
 * Nutzer mit Leserecht nur an einem Topic bekommt weniger. Mobilprofil ohne
 * waagerechtes Scrollen.
 */
import { readFile } from "node:fs/promises";

import { devices, expect, test, type Page } from "@playwright/test";

import { unzip } from "../tests/support/unzip";

import { fillNote } from "./support/editor";
import { createProject, createTopic, expand, inviteUser, loggedInPage, loginAsAdmin, openSettings, uid } from "./support/helpers";

// Kleinstes gültiges PNG (1×1).
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");

/** Übersicht öffnen, herunterladen, entpacken. */
async function downloadExport(page: Page) {
  await page.getByTestId("export-summary-button").click();
  await expect(page.getByTestId("export-summary")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByTestId("export-download").click();
  const file = await download;
  const zip = await unzip(await readFile((await file.path())!));
  return { zip, fileName: file.suggestedFilename(), text: (p: string) => zip.get(p)?.data.toString("utf8") };
}

/** Relative Markdown-Ziele einer Datei im ZIP, aufgelöst gegen ihren Ordner. */
function relativeTargets(fromPath: string, markdown: string): string[] {
  const out: string[] = [];
  for (const m of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(m[1]) || m[1].startsWith("/")) continue;
    const parts = fromPath.split("/").slice(0, -1);
    for (const seg of m[1].split("/").map(decodeURIComponent)) {
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    out.push(parts.join("/"));
  }
  return out;
}

async function uploadFile(page: Page, placeUrl: string, name: string, buffer: Buffer, mimeType: string): Promise<string> {
  await page.goto(`${placeUrl}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name, mimeType, buffer });
  await page.getByTestId(`file-row-${name}`).getByRole("link").click();
  await expect(page).toHaveURL(/\/dateien\/[^/?]+$/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

test("Projekt exportieren: Inhalte, relative Verweise, Rechte des zweiten Nutzers", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const tag = uid();
  const email = `export-${tag}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, `E2E Export ${tag}`);
  const projectUrl = page.url();
  const projectSlug = projectUrl.split("/").pop()!;
  await createTopic(page, "Offen");
  await createTopic(page, "Geheim");

  // Inhalte am Projekt: Bild, PDF, Link, Grafik.
  const imageId = await uploadFile(page, projectUrl, "foto.png", PNG, "image/png");
  const pdfId = await uploadFile(page, projectUrl, "Plan Ä.pdf", Buffer.from("%PDF-1.4\n%%EOF\n"), "application/pdf");

  await page.goto(`${projectUrl}/links`);
  await expand(page, "new-bookmark");
  await page.locator("#bookmark-url").fill(`https://example.org/${tag}`);
  await page.getByText("Titel und Beschreibung").click();
  await page.locator("#bookmark-title").fill(`Quelle ${tag}`);
  await page.getByRole("button", { name: "Link speichern" }).click();
  await expect(page.getByTestId("bookmark-item").filter({ hasText: `Quelle ${tag}` })).toBeVisible();

  await page.goto(`${projectUrl}/grafiken`);
  await expand(page, "new-diagram");
  await page.locator("#new-diagram-title").fill("Ablauf");
  await page.locator("#new-diagram-kind").selectOption("MERMAID");
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText("Ablauf");

  // Notiz mit Verweisen und Aufgaben.
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Plan: Garten/Haus");
  await fillNote(page, `# Plan\n\n![Foto](/api/files/${imageId}/content)\n\n[Plan als PDF](/verweis/datei/${pdfId})\n\n- [ ] Beete umgraben\n- [x] Saatgut kaufen\n`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Plan: Garten/Haus");

  // Je eine Notiz in den Topics.
  for (const [slug, title] of [
    ["offen", "Offene Notiz"],
    ["geheim", "Geheime Notiz"],
  ]) {
    await page.goto(`${projectUrl}/topics/${slug}/notizen/neu`);
    await page.getByLabel("Titel").fill(title);
    await fillNote(page, `Inhalt von ${title}`);
    await page.getByRole("button", { name: "Anlegen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText(title);
  }

  // Zweiter Nutzer: nur Leserecht am Topic „Offen“.
  await page.goto(`${projectUrl}/topics/offen/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();

  // Export des ganzen Projekts (Einstellungen → Export und Sicherung).
  await page.goto(`${projectUrl}/sicherung`);
  await page.getByTestId("export-summary-button").click();
  await expect(page.getByTestId("export-count-notes")).toHaveText("3 Notizen");
  await expect(page.getByTestId("export-count-files")).toHaveText("2 Dateien");
  await expect(page.getByTestId("export-count-topics")).toHaveText("2 Topics");
  await page.getByRole("button", { name: "Abbrechen" }).click();
  const { zip, fileName, text } = await downloadExport(page);
  expect(fileName).toMatch(new RegExp(`^digital-brain-${projectSlug}-\\d{4}-\\d{2}-\\d{2}\\.zip$`));
  const names = [...zip.keys()];
  expect(names).toEqual(
    expect.arrayContaining([
      "README.md",
      "notizen/Plan_ Garten_Haus.md",
      "dateien/foto.png",
      "dateien/Plan Ä.pdf",
      "links.md",
      "links.json",
      "grafiken/Ablauf.mmd",
      "aufgaben.md",
      "topics/offen/notizen/Offene Notiz.md",
      "topics/geheim/notizen/Geheime Notiz.md",
    ]),
  );
  expect(zip.get("dateien/foto.png")!.data.equals(PNG)).toBe(true);
  const note = text("notizen/Plan_ Garten_Haus.md")!;
  expect(note).toMatch(/^---\ntitle: "Plan: Garten\/Haus"\n/);
  expect(note).toContain("![Foto](../dateien/foto.png)");
  expect(note).toContain("[Plan als PDF](../dateien/Plan%20%C3%84.pdf)");
  const targets = relativeTargets("notizen/Plan_ Garten_Haus.md", note);
  expect(targets).toHaveLength(2);
  for (const t of targets) expect(zip.has(t), t).toBe(true);
  expect(text("aufgaben.md")).toContain("- [ ] Beete umgraben");
  expect(text("links.md")).toContain(`https://example.org/${tag}`);
  expect(text("README.md")).toContain("- Notizen: 3");

  // Zweiter Nutzer: nur das Topic „Offen“, keine Projekt-Wurzel.
  const user = await loggedInPage(browser, email);
  await user.goto(`${projectUrl}/sicherung`);
  const limited = await downloadExport(user);
  expect([...limited.zip.keys()].sort()).toEqual(["README.md", "topics/offen/notizen/Offene Notiz.md"]);
  expect(limited.text("README.md")).toContain("Inhalte direkt am Projekt");
  // Unbekanntes Topic: 404; von fremder Seite ausgelöst: abgelehnt.
  const projectId = new URL((await user.getByTestId("export-download").getAttribute("href"))!, projectUrl).searchParams.get("projectId")!;
  expect((await user.request.get(`/api/export/vorschau?projectId=${projectId}&topicId=unbekannt`)).status()).toBe(404);
  expect((await user.request.get(`/api/export?projectId=${projectId}`, { headers: { "Sec-Fetch-Site": "cross-site" } })).status()).toBe(403);
  await user.context().close();

  // Topic-Export: Inhalte des Topics in der Wurzel.
  await page.goto(`${projectUrl}/topics/geheim/sicherung`);
  const topicExport = await downloadExport(page);
  expect(topicExport.fileName).toMatch(new RegExp(`^digital-brain-${projectSlug}-geheim-`));
  expect([...topicExport.zip.keys()].sort()).toEqual(["README.md", "notizen/Geheime Notiz.md"]);
});

test.describe("Mobil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Übersicht und Download bedienbar, kein waagerechtes Scrollen", async ({ page }) => {
    await loginAsAdmin(page);
    await createProject(page, `E2E Export mobil mit sehr langer Bezeichnung ${uid()}`);
    await openSettings(page, "Export und Sicherung");
    await page.getByTestId("export-summary-button").tap();
    await expect(page.getByTestId("export-summary")).toBeVisible();
    const button = page.getByTestId("export-download");
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw, `scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
    await page.screenshot({ path: test.info().outputPath("export-mobil.png"), fullPage: true });
    const download = page.waitForEvent("download");
    await button.tap();
    const zip = await unzip(await readFile((await (await download).path())!));
    expect(zip.has("README.md")).toBe(true);
  });
});
