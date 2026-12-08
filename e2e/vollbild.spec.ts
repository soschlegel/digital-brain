/**
 * Vollbild der Editoren (components/fullscreen.tsx): Mermaid, Excalidraw und
 * Notizen füllen das Fenster, der Inhalt bleibt beim Umschalten erhalten
 * (kein Neuaufbau), Esc bzw. der Knopf beenden es, Speichern geht im Vollbild.
 * Esc gehört zuerst dem Editor (Excalidraw-Werkzeug, Tastatur-Ausweg im
 * Notiz-Textfeld).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectNoteText, fillNote, noteSource } from "./support/editor";
import { acceptDialogs, createProject, loginAsAdmin, uid, expand } from "./support/helpers";

async function createDiagram(page: Page, title: string, kind: "MERMAID" | "EXCALIDRAW"): Promise<string> {
  await page.getByRole("link", { name: "Grafiken", exact: true }).click();
  await expand(page, "new-diagram");
  await page.locator("#new-diagram-title").fill(title);
  await page.locator("#new-diagram-kind").selectOption(kind);
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText(title);
  return page.url();
}

/** Das Element deckt das ganze Fenster ab (Überlagerung). */
async function expectCoversViewport(page: Page, el: Locator) {
  const box = (await el.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x).toBeLessThanOrEqual(1);
  expect(box.y).toBeLessThanOrEqual(1);
  expect(box.width).toBeGreaterThanOrEqual(vp.width - 1);
  expect(box.height).toBeGreaterThanOrEqual(vp.height - 1);
  // Oben links und unten liegt die Überlagerung, nicht Kopfzeile oder Navigation.
  for (const [x, y] of [
    [5, 5],
    [vp.width / 2, vp.height - 3],
  ]) {
    expect(await el.evaluate((node, [px, py]) => node.contains(document.elementFromPoint(px, py)), [x, y])).toBe(true);
  }
}

test("Mermaid: Vollbild ein, Inhalt bleibt, Speichern im Vollbild, Esc und Knopf beenden", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Vollbild ${uid()}`);
  const url = await createDiagram(page, "Großer Ablauf", "MERMAID");
  const editor = page.getByTestId("mermaid-editor");
  const source = page.getByTestId("mermaid-source");
  const status = page.getByTestId("save-status");
  await expect(editor).toHaveAttribute("data-fullscreen", "0");

  await source.fill("flowchart LR\n  Alpha --> Beta");
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await expect(page.getByRole("button", { name: "Vollbild beenden" })).toHaveAttribute("aria-pressed", "true");
  await expectCoversViewport(page, editor);
  // Text und Vorschau nutzen die Höhe (nebeneinander, fast ganz hoch).
  const srcBox = (await source.boundingBox())!;
  expect(srcBox.height).toBeGreaterThan(page.viewportSize()!.height * 0.7);
  await expect(source).toHaveValue("flowchart LR\n  Alpha --> Beta");
  await expect(status).toHaveText("Ungespeicherte Änderungen");

  // Weiter tippen im Vollbild, dann Esc im Textfeld: beendet, Text bleibt.
  await source.press("End");
  await source.pressSequentially("\n  Beta --> Gamma");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expect(source).toHaveValue("flowchart LR\n  Alpha --> Beta\n  Beta --> Gamma");
  await expect(status).toHaveText("Ungespeicherte Änderungen");

  // Speichern im Vollbild, dann über den Knopf zurück.
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await editor.getByRole("button", { name: "Speichern" }).click();
  await expect(status).toHaveText("Gespeichert (Version 2)");
  await page.getByRole("button", { name: "Vollbild beenden" }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expect(page.getByRole("button", { name: "Vollbild", exact: true })).toHaveAttribute("aria-pressed", "false");

  await page.goto(url);
  await expect(source).toHaveValue("flowchart LR\n  Alpha --> Beta\n  Beta --> Gamma");
});

test("Mermaid am Handy: Vollbild deckt Kopfzeile und Navigation ab", async ({ page }) => {
  acceptDialogs(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAsAdmin(page);
  await createProject(page, `E2E Vollbild mobil ${uid()}`);
  await createDiagram(page, "Handy-Ablauf", "MERMAID");
  const editor = page.getByTestId("mermaid-editor");
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await expectCoversViewport(page, editor);
  // Untereinander: Quelltext und Vorschau passen beide ins Fenster.
  const pane = (await page.getByTestId("mermaid-preview-pane").boundingBox())!;
  expect(pane.y + pane.height).toBeLessThanOrEqual(844);
  await expect(page.getByTestId("mermaid-source")).toBeInViewport();
  await page.getByRole("button", { name: "Vollbild beenden" }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
});

test("Excalidraw: Zeichnung bleibt, Esc bricht erst ab und beendet dann, Speichern im Vollbild", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Vollbild Zeichnung ${uid()}`);
  await createDiagram(page, "Große Skizze", "EXCALIDRAW");
  const editor = page.getByTestId("excalidraw-editor");
  const container = page.getByTestId("excalidraw-container");
  const status = page.getByTestId("save-status");
  await expect(container.locator("canvas.interactive")).toBeVisible({ timeout: 30_000 });
  const before = (await container.boundingBox())!;

  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await expectCoversViewport(page, editor);
  const box = (await container.boundingBox())!;
  expect(box.height).toBeGreaterThan(before.height);
  expect(box.height).toBeGreaterThan(page.viewportSize()!.height * 0.8);

  // Im Vollbild zeichnen
  await container.getByTestId("toolbar-rectangle").click({ force: true });
  const canvas = (await container.locator("canvas.interactive").boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width / 2 - 80, canvas.y + canvas.height / 2 - 50);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width / 2 + 80, canvas.y + canvas.height / 2 + 50, { steps: 8 });
  await page.mouse.up();
  await expect(container).toHaveAttribute("data-element-count", "1");

  // Esc gehört zuerst der Zeichnung: Text fertig schreiben, Werkzeug zurücksetzen.
  await page.mouse.dblclick(canvas.x + canvas.width / 2 + 300, canvas.y + canvas.height / 2);
  await expect(container.locator("textarea")).toBeVisible();
  await page.keyboard.type("Im Vollbild");
  await page.keyboard.press("Escape");
  await expect(container).toHaveAttribute("data-element-count", "2");
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await container.getByTestId("toolbar-ellipse").click({ force: true });
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  // Nichts mehr abzubrechen: Esc beendet das Vollbild, die Zeichnung bleibt.
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expect(container).toHaveAttribute("data-element-count", "2");

  // Wieder hinein, im Vollbild speichern, per Knopf zurück.
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await expect(container).toHaveAttribute("data-element-count", "2");
  await editor.getByRole("button", { name: "Speichern" }).click();
  await expect(status).toContainText(/Gespeichert \(Version [2-9]\)/);
  await page.getByRole("button", { name: "Vollbild beenden" }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expect(container).toHaveAttribute("data-element-count", "2");
});

test("Notiz: Vollbild mit voller Höhe, Esc-Regeln, Anlegen und Speichern im Vollbild", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Vollbild Notiz ${uid()}`);
  await page.goto(`${page.url()}/notizen/neu`);
  const editor = page.getByTestId("note-editor");
  const source = page.getByTestId("note-editor-source");
  await page.getByLabel("Titel").fill("Fokus-Notiz");
  await fillNote(page, "# Weite\n\nViel Platz.");
  const normal = (await source.boundingBox())!;

  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await expectCoversViewport(page, editor);
  const full = (await source.boundingBox())!;
  expect(full.height).toBeGreaterThan(normal.height);
  expect(full.height).toBeGreaterThan(page.viewportSize()!.height * 0.6);
  // Titel und Knöpfe liegen im Vollbild.
  await expect(page.getByLabel("Titel")).toBeInViewport();
  await expect(editor.getByRole("button", { name: "Anlegen" })).toBeInViewport();

  // Ein Esc im Textfeld ist der Tastatur-Ausweg (Esc, dann Tab) — kein Ende.
  const cm = await noteSource(page);
  await cm.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Mehr.");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await page.keyboard.press("Tab");
  expect(await source.evaluate((el) => el.contains(document.activeElement))).toBe(false);
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  // Außerhalb des Textfelds beendet Esc das Vollbild.
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expectNoteText(page, "# Weite\n\nViel Platz. Mehr.");

  // Zweimal Esc im Textfeld beendet es ebenfalls.
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await cm.click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expectNoteText(page, "# Weite\n\nViel Platz. Mehr.");

  // Anlegen im Vollbild
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await editor.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Fokus-Notiz");
  await expect(page.getByTestId("markdown")).toContainText("Viel Platz. Mehr.");

  // Bearbeiten: Speichern im Vollbild legt eine Version an, Inhalt bleibt.
  await page.getByRole("link", { name: "Bearbeiten", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "1");
  await (await noteSource(page)).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nNeu im Vollbild.");
  await editor.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("note-save-status")).toHaveAttribute("data-state", "saved");
  await page.getByRole("button", { name: "Vollbild beenden" }).click();
  await expect(editor).toHaveAttribute("data-fullscreen", "0");
  await expectNoteText(page, "# Weite\n\nViel Platz. Mehr.\nNeu im Vollbild.");
});
