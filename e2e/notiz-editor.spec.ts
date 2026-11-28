/**
 * Notiz-Editor (CodeMirror): Werkzeugleiste, Tastenkürzel, Listen, Ansichten,
 * synchrones Scrollen, Vollbild, Tastatur-Ausweg — ohne fremde Hosts (CSP-
 * Verstöße wertet scripts/e2e.mjs für den ganzen Lauf aus).
 */
import { expect, test, type Page } from "@playwright/test";

import { expectNoteText, fillNote, noteSource, typeInNote } from "./support/editor";
import { createProject, loginAsAdmin, uid } from "./support/helpers";

/** Sammelt Anfragen an fremde Hosts und Skriptfehler der Seite. */
function trackForeign(page: Page): string[] {
  const foreign: string[] = [];
  page.on("pageerror", (err) => foreign.push(`Seitenfehler: ${err.message}`));
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return;
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") foreign.push(req.url());
  });
  return foreign;
}

async function newNotePage(page: Page): Promise<string> {
  await loginAsAdmin(page);
  await createProject(page, `E2E Editor ${uid()}`);
  const projectUrl = page.url();
  await page.goto(`${projectUrl}/notizen/neu`);
  return projectUrl;
}

/** Ganzen Inhalt markieren und einen Knopf der Werkzeugleiste drücken. */
async function selectAllAnd(page: Page, label: string) {
  const src = await noteSource(page);
  await src.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByTestId("editor-toolbar").getByRole("button", { name: label, exact: true }).click();
}

test("Werkzeugleiste, Tastenkürzel, Listen und Tastatur-Ausweg", async ({ page }) => {
  const foreign = trackForeign(page);
  await newNotePage(page);
  await page.getByLabel("Titel").fill("Editor-Test");

  // Werkzeugleiste auf markiertem Text
  await fillNote(page, "Wort");
  await selectAllAnd(page, "Fett");
  await expectNoteText(page, "**Wort**");
  await selectAllAnd(page, "Fett");
  await expectNoteText(page, "Wort");
  await selectAllAnd(page, "Überschrift 2");
  await expectNoteText(page, "## Wort");
  await fillNote(page, "a\nb");
  await selectAllAnd(page, "Nummerierte Liste");
  await expectNoteText(page, "1. a\n2. b");
  await fillNote(page, "erledigen");
  await selectAllAnd(page, "Aufgabenliste");
  await expectNoteText(page, "- [ ] erledigen");
  await fillNote(page, "klug");
  await selectAllAnd(page, "Zitat");
  await expectNoteText(page, "> klug");
  await fillNote(page, "x");
  await selectAllAnd(page, "Inline-Code");
  await expectNoteText(page, "`x`");
  await fillNote(page, "");
  await page.getByTestId("editor-toolbar").getByRole("button", { name: "Tabelle" }).click();
  await expect(page.getByTestId("note-preview").locator("table th")).toHaveText(["Spalte 1", "Spalte 2"]);
  await fillNote(page, "Ende");
  await page.keyboard.press("ControlOrMeta+End");
  await page.getByTestId("editor-toolbar").getByRole("button", { name: "Trennlinie" }).click();
  await expectNoteText(page, "Ende\n\n---\n");
  await fillNote(page, "");
  await page.getByTestId("editor-toolbar").getByRole("button", { name: "Codeblock" }).click();
  await expectNoteText(page, "```\n\n```\n");

  // Tastenkürzel
  await fillNote(page, "Seite");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+k");
  await expectNoteText(page, "[Seite](https://)");
  await page.keyboard.type("example.org"); // ersetzt das markierte https://
  await expectNoteText(page, "[Seite](example.org)");
  await fillNote(page, "betont");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+i");
  await expectNoteText(page, "*betont*");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expectNoteText(page, "***betont***");

  // Listen: Enter setzt fort, Tab/Umschalt+Tab rücken ein und aus
  await fillNote(page, "");
  await typeInNote(page, "- eins");
  await page.keyboard.press("Enter");
  await typeInNote(page, "zwei");
  await expectNoteText(page, "- eins\n- zwei");
  await page.keyboard.press("Tab");
  await expectNoteText(page, "- eins\n  - zwei");
  await page.keyboard.press("Shift+Tab");
  await expectNoteText(page, "- eins\n- zwei");
  await page.keyboard.press("Enter");
  await typeInNote(page, "[ ] Aufgabe");
  await expect(page.getByTestId("note-preview").locator("input[type=checkbox]")).toHaveCount(1);

  // Wort- und Zeichenzahl
  await fillNote(page, "Drei kleine Wörter");
  await expect(page.getByTestId("note-counts")).toContainText("3 Wörter · 18 Zeichen");

  // Tastatur-Ausweg: Esc, dann Tab verlässt den Editor (keine Tab-Falle)
  const src = await noteSource(page);
  await src.click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  expect(await src.evaluate((el) => el.contains(document.activeElement))).toBe(false);
  await expectNoteText(page, "Drei kleine Wörter");

  // Strg+S legt an
  await src.click();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByTestId("note-title")).toHaveText("Editor-Test");
  await expect(page.getByTestId("markdown")).toHaveText("Drei kleine Wörter");
  expect(foreign).toEqual([]);
});

test("Ansichten Text / geteilt / Vorschau werden gemerkt; Vollbild; mobil umschaltbar", async ({ page }) => {
  await newNotePage(page);
  const editor = page.getByTestId("note-editor");
  const preview = page.getByTestId("note-preview");
  const source = page.getByTestId("note-editor-source");
  await fillNote(page, "# Hallo");

  await expect(editor).toHaveAttribute("data-view", "split");
  await expect(source).toBeVisible();
  await expect(preview).toBeVisible();

  await page.getByRole("button", { name: "Vorschau", exact: true }).click();
  await expect(editor).toHaveAttribute("data-view", "preview");
  await expect(source).toBeHidden();
  await expect(preview.getByRole("heading", { name: "Hallo" })).toBeVisible();

  await page.reload();
  await expect(editor).toHaveAttribute("data-view", "preview");
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await fillNote(page, "# Hallo");
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(editor).toHaveAttribute("data-view", "text");
  await expect(preview).toBeHidden();
  await expect(source).toBeVisible();

  // Vollbild
  await page.getByRole("button", { name: "Vollbild" }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  const box = await editor.boundingBox();
  expect(box!.height).toBeGreaterThan((page.viewportSize()!.height ?? 0) - 10);
  await page.getByRole("button", { name: "Vollbild beenden" }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "0");

  // Schmal: kein „Geteilt“, gemerktes „geteilt“ wird zu „Text“ mit Umschalter
  await page.getByRole("button", { name: "Geteilt", exact: true }).click();
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.getByRole("button", { name: "Geteilt", exact: true })).toHaveCount(0);
  await expect(editor).toHaveAttribute("data-view", "text");
  await page.getByRole("button", { name: "Vorschau", exact: true }).click();
  await expect(preview.getByRole("heading", { name: "Hallo" })).toBeVisible();
});

test("Text und Vorschau scrollen synchron", async ({ page }) => {
  await newNotePage(page);
  const parts: string[] = [];
  for (let i = 1; i <= 40; i++) parts.push(`## Abschnitt ${i}\n\nZeile A\nZeile B\nZeile C\n`);
  await fillNote(page, parts.join("\n"));
  const preview = page.getByTestId("note-preview");
  await expect(preview.getByRole("heading", { name: "Abschnitt 40" })).toBeAttached();

  // Editor in die Mitte scrollen → Vorschau folgt etwa an dieselbe Stelle
  const scroller = page.getByTestId("note-editor-source").locator(".cm-scroller");
  await scroller.evaluate((el) => (el.scrollTop = (el.scrollHeight - el.clientHeight) / 2));
  await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
  const visibleHeading = async () =>
    preview.evaluate((el) => {
      const top = el.getBoundingClientRect().top;
      const h = Array.from(el.querySelectorAll("h2")).find((x) => x.getBoundingClientRect().bottom > top + 4);
      return Number(h?.textContent?.replace(/\D/g, "") ?? 0);
    });
  await expect.poll(visibleHeading).toBeGreaterThan(14);
  expect(await visibleHeading()).toBeLessThan(27);

  // Vorschau ans Ende → Editor folgt
  await preview.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop / (el.scrollHeight - el.clientHeight))).toBeGreaterThan(0.95);
});
