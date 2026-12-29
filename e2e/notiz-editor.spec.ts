/**
 * Notiz-Editor (CodeMirror): Werkzeugleiste, Tastenkürzel, Listen, Ansichten,
 * synchrones Scrollen, Vollbild, Tastatur-Ausweg — ohne fremde Hosts (CSP-
 * Verstöße wertet scripts/e2e.mjs für den ganzen Lauf aus).
 */
import { expect, test, type Page } from "@playwright/test";

import { expectNoteText, fillNote, noteSource, typeInNote } from "./support/editor";
import { acceptDialogs, createProject, loggedInPage, loginAsAdmin, uid, ADMIN_EMAIL, untilSaved } from "./support/helpers";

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
  // Warnung beim Verlassen (ungespeicherte Eingaben) bestätigen.
  acceptDialogs(page);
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

/** Legt über die Oberfläche eine Notiz an und öffnet ihren Editor; liefert die Adresse der Notiz. */
async function createAndEdit(page: Page, title: string, content: string): Promise<string> {
  await newNotePage(page);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  const noteUrl = page.url();
  await page.getByRole("link", { name: "Bearbeiten", exact: true }).click();
  await expect(page.getByTestId("note-save-status")).toHaveText("Gespeichert · Version 1");
  return noteUrl;
}

/** Cursor ans Ende und weitertippen. */
async function appendText(page: Page, text: string) {
  const src = await noteSource(page);
  await src.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}

test("Automatisch speichern: Status, neu laden, nur eine zusammengefasste Version; Strg+S macht sie fest", async ({ page }) => {
  const noteUrl = await createAndEdit(page, `Auto ${uid()}`, "Start");
  const status = page.getByTestId("note-save-status");

  await appendText(page, " eins");
  await expect(status).toHaveAttribute("data-state", "dirty");
  await expect(status).toHaveText("Gespeichert · Version 2", { timeout: 10_000 });
  await appendText(page, " zwei");
  await expect(status).toHaveText("Gespeichert · Version 3", { timeout: 10_000 });
  // Titel wird ebenso automatisch gespeichert
  await page.getByLabel("Titel").fill("Automatisch gespeichert");
  await expect(status).toHaveText("Gespeichert · Version 4", { timeout: 10_000 });

  await page.reload();
  await expectNoteText(page, "Start eins zwei");
  await expect(page.getByLabel("Titel")).toHaveValue("Automatisch gespeichert");

  // Versionen: 1 (angelegt) und EINE automatische (4); 2 und 3 wurden ersetzt
  await page.goto(`${noteUrl}/versionen`);
  const list = page.getByTestId("version-list");
  await expect(list.getByRole("link")).toHaveCount(2);
  await expect(list.getByRole("link", { name: /Version 4/ }).getByTestId("version-autosave")).toBeVisible();

  // Strg+S ohne Änderung macht die automatische Version fest
  await page.goto(`${noteUrl}/bearbeiten`);
  await (await noteSource(page)).click();
  // „Version 4“ steht schon vorher da: auf die Antwort dieses Speicherns warten.
  await untilSaved(page, () => page.keyboard.press("ControlOrMeta+s"), { method: "PUT", path: /^\/api\/notizen\/[^/]+$/ });
  await expect(status).toHaveText("Gespeichert · Version 4");
  await page.goto(`${noteUrl}/versionen`);
  await expect(list.getByTestId("version-autosave")).toHaveCount(0);

  // Danach beginnt eine neue automatische Version
  await page.goto(`${noteUrl}/bearbeiten`);
  await appendText(page, " drei");
  await expect(status).toHaveText("Gespeichert · Version 5", { timeout: 10_000 });
  await page.getByRole("button", { name: "Schließen" }).click();
  await expect(page).toHaveURL(noteUrl);
  await expect(page.getByTestId("markdown")).toHaveText("Start eins zwei drei");
});

test("Konflikt mit zweitem Kontext: nichts wird überschrieben, eigener Stand als Kopie", async ({ page, browser }) => {
  const title = `Konflikt ${uid()}`;
  const noteUrl = await createAndEdit(page, title, "Basis");
  const b = await loggedInPage(browser, ADMIN_EMAIL);
  await b.goto(`${noteUrl}/bearbeiten`);
  await expect(b.getByTestId("note-save-status")).toHaveText("Gespeichert · Version 1");

  // A speichert (automatisch) → Version 2
  await appendText(page, " von A");
  await expect(page.getByTestId("note-save-status")).toHaveText("Gespeichert · Version 2", { timeout: 10_000 });

  // B kennt noch Version 1 → Konflikt, B's Text bleibt im Editor
  await appendText(b, " von B");
  await expect(b.getByTestId("note-save-status")).toHaveAttribute("data-state", "conflict", { timeout: 10_000 });
  await expectNoteText(b, "Basis von B");
  await b.getByRole("button", { name: "Meinen Stand als Kopie sichern" }).click();
  await b.getByTestId("note-copy-link").click();
  await expect(b.getByTestId("note-title")).toHaveText(`${title} (Kopie)`);
  await expect(b.getByTestId("markdown")).toHaveText("Basis von B");

  // Das Original hat A's Stand
  await b.goto(noteUrl);
  await expect(b.getByTestId("markdown")).toHaveText("Basis von A");
  await expect(b.getByTestId("note-meta")).toContainText("Version 2");
  await b.context().close();
});

test("Offline: Status zeigt es, Speichern wird nachgeholt; Verlassen warnt und speichert", async ({ page, context }) => {
  const noteUrl = await createAndEdit(page, `Offline ${uid()}`, "Anfang");
  const status = page.getByTestId("note-save-status");

  await context.setOffline(true);
  await appendText(page, " ohne Netz");
  await expect(status).toHaveAttribute("data-state", "offline", { timeout: 10_000 });
  await context.setOffline(false);
  await expect(status).toHaveText("Gespeichert · Version 2", { timeout: 10_000 });

  // Verlassen direkt nach dem Tippen: Warnung (beforeunload) — und der Stand
  // wird beim Verlassen noch gespeichert (keepalive)
  page.removeAllListeners("dialog");
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.type());
    void d.accept();
  });
  await appendText(page, " zuletzt");
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => dialogs).toContain("beforeunload");
  const check = await context.newPage();
  await expect(async () => {
    await check.goto(noteUrl);
    await expect(check.getByTestId("markdown")).toHaveText("Anfang ohne Netz zuletzt", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/** Bild ist wirklich geladen (über die Auslieferungsroute der Datei). */
async function expectImageLoaded(img: ReturnType<Page["locator"]>) {
  await expect(img).toHaveAttribute("src", /^\/api\/files\/[^/]+\/content$/);
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test("Bild einfügen (Zwischenablage und Ziehen) erscheint in Vorschau und gerenderter Notiz; Dateien als Link", async ({ page }) => {
  const foreign = trackForeign(page);
  const projectUrl = await newNotePage(page);
  await page.getByLabel("Titel").fill("Mit Bildern");
  await fillNote(page, "Vorher\n");
  const src = await noteSource(page);
  await src.click();
  await page.keyboard.press("ControlOrMeta+End");

  // Einfügen aus der Zwischenablage (Browser nennt das Bild „image.png“)
  await src.evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG_1X1);
  const uploads = page.getByTestId("note-uploads");
  await expect(uploads.locator("li[data-state=done]")).toHaveCount(1);
  await expect.poll(() => src.textContent()).toMatch(/!\[Bild-\d{4}-\d\d-\d\d-\d{6}\.png\]\(\/api\/files\/[^/]+\/content\)/);
  const preview = page.getByTestId("note-preview");
  await expectImageLoaded(preview.locator("img").first());

  // Ziehen: ein Bild und ein PDF auf den Text
  await src.evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "gezogen.png", { type: "image/png" }));
    dt.items.add(new File(["%PDF-1.4\n%%EOF\n"], "bericht.pdf", { type: "application/pdf" }));
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.bottom - 5 }));
  }, PNG_1X1);
  await expect(uploads.locator("li[data-state=done]")).toHaveCount(3);
  await expect(preview.getByRole("img", { name: "gezogen.png" })).toBeVisible();
  await expect(preview.getByRole("link", { name: "bericht.pdf" })).toHaveAttribute("href", /^\/api\/files\/[^/]+\/content$/);
  await expect.poll(() => src.textContent()).not.toContain("Wird hochgeladen");

  // Gerenderte Notiz zeigt die Bilder aus der eigenen Ablage
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Mit Bildern");
  const rendered = page.getByTestId("markdown");
  await expect(rendered.locator("img")).toHaveCount(2);
  await expectImageLoaded(rendered.getByRole("img", { name: "gezogen.png" }));
  await expect(rendered.getByRole("link", { name: "bericht.pdf" })).toBeVisible();

  // Die Anhänge sind normale Dateien im Ordner „Notizen-Anhänge“ desselben Orts
  await page.goto(`${projectUrl}/dateien?ordner=${encodeURIComponent("Notizen-Anhänge")}`);
  await expect(page.getByTestId("file-row-gezogen.png")).toBeVisible();
  await expect(page.getByTestId("file-row-bericht.pdf")).toBeVisible();
  expect(foreign).toEqual([]);
});

test("Notiz-Link über die Titelsuche einfügen", async ({ page }) => {
  const projectUrl = await newNotePage(page);
  const target = `Zielnotiz ${uid()}`;
  await page.getByLabel("Titel").fill(target);
  await fillNote(page, "Ich bin das Ziel.");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(target);
  const targetUrl = new URL(page.url()).pathname;

  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Mit Link");
  await fillNote(page, "Siehe ");
  await page.keyboard.press("ControlOrMeta+End");
  await page.getByRole("button", { name: "Verweis einfügen" }).click();
  const picker = page.getByTestId("reference-picker");
  await picker.getByLabel("Notiz, Datei, Link oder Grafik suchen").fill(target.slice(0, 14));
  await picker.getByRole("button", { name: "Notizen", exact: true }).click();
  await picker.getByTestId("reference-hit").filter({ hasText: target }).click();
  await expect(picker).toHaveCount(0);
  // Stabile Adresse (/verweis/notiz/<id>) — überlebt Umbenennen und Verschieben.
  const stable = `/verweis/notiz/${targetUrl.split("/").pop()}`;
  await expectNoteText(page, `Siehe [${target}](${stable})`);
  await expect(page.getByTestId("note-preview").getByRole("link", { name: target })).toHaveAttribute("href", stable);

  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Mit Link");
  await page.getByTestId("markdown").getByRole("link", { name: target }).click();
  await expect(page.getByTestId("note-title")).toHaveText(target);
});

test("Mermaid-Blöcke als Diagramm (Fehler mit Meldung) und Codeblöcke hervorgehoben — Vorschau und gerenderte Notiz", async ({ page }) => {
  const foreign = trackForeign(page);
  const dialogs: string[] = [];
  await newNotePage(page);
  page.on("dialog", (d) => dialogs.push(d.message()));
  await page.getByLabel("Titel").fill("Diagramme und Code");
  await fillNote(
    page,
    [
      "# Ablauf",
      "",
      "```mermaid",
      "flowchart TD",
      '  A["<img src=x onerror=alert(1)>Start"] --> B[Ende]',
      "```",
      "",
      "```ts",
      "export const antwort: number = 42;",
      "```",
      "",
      "```mermaid",
      "flowchart TD",
      "  A[Start -->",
      "```",
    ].join("\n"),
  );

  const check = async (root: ReturnType<Page["getByTestId"]>) => {
    const diagrams = root.getByTestId("markdown-mermaid");
    await expect(diagrams).toHaveCount(2);
    await expect(diagrams.nth(0)).toHaveAttribute("data-state", "ok", { timeout: 15_000 });
    await expect(diagrams.nth(0).locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml/);
    await expect(diagrams.nth(1)).toHaveAttribute("data-state", "error", { timeout: 15_000 });
    await expect(diagrams.nth(1).getByTestId("markdown-mermaid-error")).toBeVisible();
    const code = root.getByTestId("markdown-code");
    await expect(code).toHaveAttribute("data-lang", "ts");
    await expect(code).toHaveAttribute("data-highlighted", "1", { timeout: 10_000 });
    await expect(code).toContainText("export const antwort: number = 42;");
    expect(await code.locator("span[style]").count()).toBeGreaterThan(2);
  };

  // Live-Vorschau (Hervorhebung über die kleine Route, Diagramm im Browser)
  await check(page.getByTestId("note-preview"));
  // Gerenderte Notiz (Hervorhebung serverseitig)
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Diagramme und Code");
  await check(page.getByTestId("markdown"));
  // Eingeschleustes HTML im Diagramm wird nie ausgeführt
  await expect(page.getByTestId("markdown").locator("img[src=x]")).toHaveCount(0);
  expect(dialogs).toEqual([]);
  expect(foreign).toEqual([]);
});

test("Hervorhebungs-Route: nur angemeldet und gleiche Herkunft", async ({ page, playwright }) => {
  const anon = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const res = await anon.post("/api/notizen/hervorheben", {
    data: { blocks: [{ code: "x", lang: "ts" }] },
    headers: { Origin: test.info().project.use.baseURL! },
  });
  expect(res.status()).toBe(401);
  await loginAsAdmin(page);
  const foreignOrigin = await page.request.post("/api/notizen/hervorheben", {
    data: { blocks: [{ code: "x", lang: "ts" }] },
    headers: { Origin: "https://evil.example" },
  });
  expect(foreignOrigin.status()).toBe(403);
  await anon.dispose();
});

test("verwaister Upload-Platzhalter wird beim Öffnen entfernt und gemeldet", async ({ page }) => {
  // Stand wie nach einem abgebrochenen Upload (Seite währenddessen verlassen)
  const placeholder = "![Wird hochgeladen: urlaub.png](upload:k3y9)";
  await newNotePage(page);
  await page.getByLabel("Titel").fill("Mit Platzhalter");
  await fillNote(page, `Vorher
${placeholder}
Nachher`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Mit Platzhalter");
  const noteUrl = page.url();
  await page.goto(`${noteUrl}/bearbeiten`);
  await expect(page.getByTestId("note-orphan-uploads")).toContainText("urlaub.png");
  await expectNoteText(page, "Vorher\nNachher");
  // Das automatische Speichern schreibt den bereinigten Stand
  await expect(page.getByTestId("note-save-status")).toHaveText("Gespeichert · Version 2", { timeout: 15_000 });
  await page.goto(noteUrl);
  await expect(page.locator(".card").filter({ hasText: "Vorher" })).not.toContainText("Wird hochgeladen");
});
